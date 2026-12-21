const { Op } = require('sequelize');
const { sequelize, Availability, Service, User, Booking } = require('../models');
const AppError = require('../utils/AppError');
const { serializeAvailability } = require('../utils/serializers');
const {
  SLOT_STEP_MINUTES,
  DEFAULT_SLOT_DURATION_MINUTES,
  timeToMinutes,
  normalizeTime,
  combineUtcDateTime,
  addMinutes,
  rangesOverlap,
} = require('../utils/time');

const BLOCKING_STATUSES = ['pending', 'confirmed', 'completed'];

function providerNotFound() {
  return new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
}

/**
 * Validate that no two windows for the same provider and day overlap.
 * Windows are half-open [startTime, endTime) in UTC; touching edges (e.g.
 * 09:00-12:00 and 12:00-17:00) are allowed.
 */
function assertNoOverlappingWindows(windows) {
  const sorted = [...windows].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      timeToMinutes(a.startTime) - timeToMinutes(b.startTime) ||
      timeToMinutes(a.endTime) - timeToMinutes(b.endTime)
  );

  let currentDay = null;
  let maxEnd = -1;
  let maxWindow = null;

  for (const window of sorted) {
    const start = timeToMinutes(window.startTime);
    const end = timeToMinutes(window.endTime);

    if (window.dayOfWeek !== currentDay) {
      currentDay = window.dayOfWeek;
      maxEnd = end;
      maxWindow = window;
      continue;
    }

    if (start < maxEnd) {
      throw new AppError(400, 'OVERLAPPING_AVAILABILITY', 'Availability windows cannot overlap on the same day.', {
        dayOfWeek: window.dayOfWeek,
        window: { startTime: window.startTime, endTime: window.endTime },
        overlapsWith: { startTime: maxWindow.startTime, endTime: maxWindow.endTime },
      });
    }

    if (end > maxEnd) {
      maxEnd = end;
      maxWindow = window;
    }
  }
}

/**
 * Replace a provider's entire weekly schedule atomically.
 * Admin may edit any provider; a provider may edit only their own schedule.
 */
async function replaceAvailability(actor, providerId, windows) {
  if (actor.role === 'provider' && actor.id !== providerId) {
    throw new AppError(403, 'FORBIDDEN', 'Providers can only manage their own availability.');
  }
  if (actor.role !== 'admin' && actor.role !== 'provider') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to manage availability.');
  }

  assertNoOverlappingWindows(windows);

  const sorted = [...windows].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      timeToMinutes(a.startTime) - timeToMinutes(b.startTime) ||
      timeToMinutes(a.endTime) - timeToMinutes(b.endTime)
  );

  const saved = await sequelize.transaction(async (transaction) => {
    // Serializing on the provider row prevents two concurrent PUT requests from
    // interleaving their delete + insert and producing a mixed schedule.
    const provider = await User.findByPk(providerId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      attributes: ['id', 'role'],
    });

    if (!provider || provider.role !== 'provider') {
      throw providerNotFound();
    }

    await Availability.destroy({ where: { providerId }, transaction });

    if (sorted.length > 0) {
      await Availability.bulkCreate(
        sorted.map((window) => ({
          providerId,
          dayOfWeek: window.dayOfWeek,
          startTime: window.startTime,
          endTime: window.endTime,
        })),
        { transaction }
      );
    }

    return Availability.findAll({
      where: { providerId },
      order: [
        ['dayOfWeek', 'ASC'],
        ['startTime', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction,
    });
  });

  return {
    providerId,
    availability: saved.map(serializeAvailability),
  };
}

/**
 * Return bookable start times for a provider on one UTC calendar date.
 *
 * - Candidate starts are generated every 30 minutes from the start of each
 *   availability window.
 * - The duration is the service's durationMinutes when serviceId is supplied,
 *   otherwise 30 minutes. A candidate is kept only if the whole
 *   [startAt, startAt + duration) interval fits inside a window, starts in the
 *   future, and does not overlap any non-cancelled booking for the provider.
 */
async function getAvailableSlots(providerId, { date, serviceId }) {
  const provider = await User.findByPk(providerId, { attributes: ['id', 'role'] });
  if (!provider || provider.role !== 'provider') {
    throw providerNotFound();
  }

  let durationMinutes = DEFAULT_SLOT_DURATION_MINUTES;
  let resolvedServiceId = null;

  if (serviceId !== undefined) {
    const service = await Service.findOne({
      where: { id: serviceId, providerId },
      attributes: ['id', 'durationMinutes'],
    });
    if (!service) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found for this provider.');
    }
    durationMinutes = service.durationMinutes;
    resolvedServiceId = service.id;
  }

  const dayStart = combineUtcDateTime(date, '00:00');
  const dayOfWeek = dayStart.getUTCDay();

  const windows = await Availability.findAll({
    where: { providerId, dayOfWeek },
    order: [
      ['startTime', 'ASC'],
      ['endTime', 'ASC'],
    ],
  });

  const meta = {
    providerId,
    date,
    timezone: 'UTC',
    serviceId: resolvedServiceId,
    durationMinutes,
  };

  if (windows.length === 0) {
    return { ...meta, slots: [] };
  }

  const windowRanges = windows
    .map((window) => ({
      start: combineUtcDateTime(date, normalizeTime(window.startTime)),
      end: combineUtcDateTime(date, normalizeTime(window.endTime)),
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const rangeStart = windowRanges[0].start;
  const rangeEnd = windowRanges.reduce(
    (latest, window) => (window.end.getTime() > latest.getTime() ? window.end : latest),
    windowRanges[0].end
  );

  // Cancelled bookings release their time; every other status still occupies it.
  const existingBookings = await Booking.findAll({
    where: {
      providerId,
      status: { [Op.in]: BLOCKING_STATUSES },
      startAt: { [Op.lt]: rangeEnd },
      endAt: { [Op.gt]: rangeStart },
    },
    attributes: ['startAt', 'endAt'],
  });

  const busyRanges = existingBookings.map((booking) => ({
    start: new Date(booking.startAt),
    end: new Date(booking.endAt),
  }));

  const now = new Date();
  const seen = new Set();
  const slots = [];

  for (const window of windowRanges) {
    let slotStart = new Date(window.start.getTime());

    while (addMinutes(slotStart, durationMinutes).getTime() <= window.end.getTime()) {
      const slotEnd = addMinutes(slotStart, durationMinutes);
      const key = slotStart.toISOString();

      const isFuture = slotStart.getTime() > now.getTime();
      const isBusy = busyRanges.some((range) => rangesOverlap(slotStart, slotEnd, range.start, range.end));

      if (isFuture && !isBusy && !seen.has(key)) {
        seen.add(key);
        slots.push({ startAt: key, endAt: slotEnd.toISOString() });
      }

      slotStart = addMinutes(slotStart, SLOT_STEP_MINUTES);
    }
  }

  slots.sort((a, b) => a.startAt.localeCompare(b.startAt));

  return { ...meta, slots };
}

module.exports = {
  replaceAvailability,
  getAvailableSlots,
  assertNoOverlappingWindows,
};
