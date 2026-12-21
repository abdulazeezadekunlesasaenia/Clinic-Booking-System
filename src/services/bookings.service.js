const { Op } = require('sequelize');
const { sequelize, Booking, Service, User, Availability } = require('../models');
const AppError = require('../utils/AppError');
const { serializeBooking } = require('../utils/serializers');
const {
  CANCELLATION_WINDOW_MINUTES,
  MS_PER_MINUTE,
  addMinutes,
  combineUtcDateTime,
  normalizeTime,
  toUtcDateString,
} = require('../utils/time');
const { paginationMeta } = require('../validators/common.validators');
const { sendBookingConfirmedEmail } = require('./notifications.service');

/** Bookings in these statuses still occupy their provider's time. */
const BLOCKING_STATUSES = ['pending', 'confirmed', 'completed'];
const CANCELLABLE_STATUSES = ['pending', 'confirmed'];

/**
 * Status state machine:
 *
 *   pending ──► confirmed ──► completed
 *      │             │
 *      └──► cancelled ◄┘
 *
 * No other transition is allowed (including cancelling a completed booking or
 * re-opening a cancelled one).
 */
const ALLOWED_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const bookingInclude = [
  { model: User, as: 'customer', attributes: ['id', 'name', 'email'] },
  { model: User, as: 'provider', attributes: ['id', 'name', 'email'] },
  {
    model: Service,
    as: 'service',
    attributes: ['id', 'name', 'durationMinutes', 'price', 'providerId'],
  },
];

function bookingNotFound() {
  return new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
}

function findBookingWithDetails(bookingId, options = {}) {
  return Booking.findByPk(bookingId, { include: bookingInclude, ...options });
}

/**
 * Create a booking for the authenticated customer.
 *
 * Concurrency strategy (rule 1):
 *   All checks and the INSERT run in one transaction. The first statement
 *   after reading the service locks the provider's users row with
 *   SELECT ... FOR UPDATE. Two booking attempts for the same provider therefore
 *   execute their overlap check + INSERT one after the other. Under PostgreSQL's
 *   default READ COMMITTED isolation, the second transaction's overlap query
 *   sees the first transaction's committed row and returns 409.
 *
 * Lock order is always provider row first, then service row. Service updates
 * and deletes take only the service row, so there is no deadlock cycle.
 */
async function createBooking(actor, input) {
  // Zod has already validated the ISO string; convert it once to a UTC instant.
  const requestedStart = new Date(input.startAt);

  const serviceHint = await Service.findByPk(input.serviceId, {
    attributes: ['id', 'providerId'],
  });

  if (!serviceHint) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
  }

  const bookingId = await sequelize.transaction(async (transaction) => {
    // 1. Serialize every booking attempt for this provider.
    const provider = await User.findByPk(serviceHint.providerId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      attributes: ['id', 'role'],
    });

    if (!provider || provider.role !== 'provider') {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
    }

    // 2. Re-read the service under a SHARE lock. This keeps its duration stable
    //    for this booking and blocks a concurrent delete/update until commit.
    const service = await Service.findByPk(input.serviceId, {
      transaction,
      lock: transaction.LOCK.SHARE,
      attributes: ['id', 'providerId', 'durationMinutes'],
    });

    if (!service) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
    }

    // Rule 3: a booking cannot start in the past.
    const now = new Date();
    if (requestedStart.getTime() <= now.getTime()) {
      throw new AppError(400, 'START_TIME_IN_PAST', 'Booking start time must be in the future.');
    }

    // Rule 4: the server, not the client, calculates endAt from the service.
    const startAt = requestedStart;
    const endAt = addMinutes(startAt, service.durationMinutes);

    // Rule 2: [startAt, endAt) must fit inside one availability window for the
    // UTC day on which the booking starts.
    const dateString = toUtcDateString(startAt);
    const dayOfWeek = startAt.getUTCDay();
    const windows = await Availability.findAll({
      where: { providerId: service.providerId, dayOfWeek },
      attributes: ['startTime', 'endTime'],
      transaction,
    });

    const insideAvailability = windows.some((window) => {
      const windowStart = combineUtcDateTime(dateString, normalizeTime(window.startTime));
      const windowEnd = combineUtcDateTime(dateString, normalizeTime(window.endTime));
      return (
        startAt.getTime() >= windowStart.getTime() && endAt.getTime() <= windowEnd.getTime()
      );
    });

    if (!insideAvailability) {
      throw new AppError(
        400,
        'OUTSIDE_AVAILABILITY',
        "The requested time is outside the provider's availability for that day."
      );
    }

    // Rule 1: overlap check. Half-open intervals [start, end) mean that a
    // booking ending at 10:00 does not conflict with one starting at 10:00.
    // This condition catches every overlap shape: partial, containing and
    // contained. Cancelled bookings do not block.
    const conflict = await Booking.findOne({
      where: {
        providerId: service.providerId,
        status: { [Op.in]: BLOCKING_STATUSES },
        startAt: { [Op.lt]: endAt },
        endAt: { [Op.gt]: startAt },
      },
      attributes: ['id'],
      transaction,
    });

    if (conflict) {
      throw new AppError(
        409,
        'BOOKING_CONFLICT',
        'The requested time overlaps with an existing booking for this provider.'
      );
    }

    const booking = await Booking.create(
      {
        customerId: actor.id,
        providerId: service.providerId,
        serviceId: service.id,
        startAt,
        endAt,
        status: 'pending',
      },
      { transaction }
    );

    return booking.id;
  });

  return serializeBooking(await findBookingWithDetails(bookingId));
}

/**
 * Role-scoped listing with optional status/date filters and pagination:
 *   customer -> only their own bookings
 *   provider -> only bookings assigned to them
 *   admin    -> every booking
 */
async function listBookings(actor, { status, from, to, page, limit }) {
  const where = {};

  if (actor.role === 'customer') {
    where.customerId = actor.id;
  } else if (actor.role === 'provider') {
    where.providerId = actor.id;
  } else if (actor.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view bookings.');
  }

  if (status !== undefined) where.status = status;

  if (from !== undefined || to !== undefined) {
    where.startAt = {};
    if (from !== undefined) where.startAt[Op.gte] = new Date(from);
    if (to !== undefined) where.startAt[Op.lte] = new Date(to);
  }

  const { rows, count } = await Booking.findAndCountAll({
    where,
    include: bookingInclude,
    order: [
      ['startAt', 'ASC'],
      ['id', 'ASC'],
    ],
    limit,
    offset: (page - 1) * limit,
    distinct: true,
  });

  return {
    bookings: rows.map(serializeBooking),
    pagination: paginationMeta(page, limit, count),
  };
}

/** Admin, the customer who owns the booking, or the provider assigned to it. */
async function getBookingById(actor, bookingId) {
  const booking = await findBookingWithDetails(bookingId);
  if (!booking) throw bookingNotFound();

  const isAdmin = actor.role === 'admin';
  const isOwningCustomer = actor.role === 'customer' && booking.customerId === actor.id;
  const isAssignedProvider = actor.role === 'provider' && booking.providerId === actor.id;

  if (!isAdmin && !isOwningCustomer && !isAssignedProvider) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this booking.');
  }

  return serializeBooking(booking);
}

/**
 * Provider (assigned only) or admin: move a booking along the valid state
 * machine. The row is locked so two simultaneous transitions cannot both pass
 * the validation against the same old status.
 */
async function updateBookingStatus(actor, bookingId, newStatus) {
  const updatedId = await sequelize.transaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!booking) throw bookingNotFound();

    if (actor.role === 'provider' && booking.providerId !== actor.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Providers can only change the status of bookings assigned to them.'
      );
    }

    if (actor.role !== 'admin' && actor.role !== 'provider') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to change booking status.');
    }

    const allowed = ALLOWED_TRANSITIONS[booking.status] || [];

    // Rule 7: reject every transition that is not on the state diagram.
    if (!allowed.includes(newStatus)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot change booking status from '${booking.status}' to '${newStatus}'.`,
        { from: booking.status, to: newStatus, allowedTransitions: allowed }
      );
    }

    await booking.update({ status: newStatus }, { transaction });
    return booking.id;
  });

  const serialized = serializeBooking(await findBookingWithDetails(updatedId));

  if (newStatus === 'confirmed') {
    sendBookingConfirmedEmail(serialized);
  }

  return serialized;
}

/**
 * Cancel a booking (DELETE /bookings/:id).
 *
 * - Customers may cancel only their own bookings and only when at least
 *   CANCELLATION_WINDOW_MINUTES (2 hours) remain before startAt.
 * - Admins may cancel any pending or confirmed booking. The two-hour window is
 *   a customer-protection rule, so it does not restrict an admin override.
 * - The row is soft-cancelled: status becomes "cancelled" and the record stays
 *   for history. Only pending or confirmed bookings can be cancelled.
 */
async function cancelBooking(actor, bookingId) {
  const cancelledId = await sequelize.transaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!booking) throw bookingNotFound();

    const isAdmin = actor.role === 'admin';
    const isOwningCustomer = actor.role === 'customer' && booking.customerId === actor.id;

    if (!isAdmin && !isOwningCustomer) {
      throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own bookings.');
    }

    if (!CANCELLABLE_STATUSES.includes(booking.status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `A booking with status '${booking.status}' cannot be cancelled.`,
        { from: booking.status, to: 'cancelled', allowedTransitions: [] }
      );
    }

    if (!isAdmin) {
      const millisecondsUntilStart = new Date(booking.startAt).getTime() - Date.now();
      const cancellationWindowMs = CANCELLATION_WINDOW_MINUTES * MS_PER_MINUTE;

      // Rule 5: at least 2 hours before start.
      if (millisecondsUntilStart < cancellationWindowMs) {
        throw new AppError(
          400,
          'CANCELLATION_WINDOW_PASSED',
          'Bookings can only be cancelled at least 2 hours before the start time.'
        );
      }
    }

    await booking.update({ status: 'cancelled' }, { transaction });
    return booking.id;
  });

  return serializeBooking(await findBookingWithDetails(cancelledId));
}

module.exports = {
  BLOCKING_STATUSES,
  ALLOWED_TRANSITIONS,
  createBooking,
  listBookings,
  getBookingById,
  updateBookingStatus,
  cancelBooking,
};
