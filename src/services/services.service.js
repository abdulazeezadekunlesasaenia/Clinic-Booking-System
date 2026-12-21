const { ForeignKeyConstraintError } = require('sequelize');
const { sequelize, Service, User, Booking } = require('../models');
const AppError = require('../utils/AppError');
const { serializeService } = require('../utils/serializers');
const { paginationMeta } = require('../validators/common.validators');

const providerInclude = {
  model: User,
  as: 'provider',
  attributes: ['id', 'name'],
};

function serviceNotFound() {
  return new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
}

async function listServices({ page, limit, providerId }) {
  const where = {};
  if (providerId !== undefined) where.providerId = providerId;

  const { rows, count } = await Service.findAndCountAll({
    where,
    include: [providerInclude],
    order: [
      ['id', 'ASC'],
    ],
    limit,
    offset: (page - 1) * limit,
    distinct: true,
  });

  return {
    services: rows.map(serializeService),
    pagination: paginationMeta(page, limit, count),
  };
}

async function createService(actor, input) {
  let providerId;

  if (actor.role === 'provider') {
    // A provider may only publish services under their own name. Omitting
    // providerId is fine; supplying a different one is forbidden.
    if (input.providerId !== undefined && input.providerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Providers can only create services for themselves.');
    }
    providerId = actor.id;
  } else if (actor.role === 'admin') {
    if (input.providerId === undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { path: 'providerId', message: 'providerId is required when an admin creates a service.' },
      ]);
    }
    providerId = input.providerId;
  } else {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to create services.');
  }

  const provider = await User.findByPk(providerId, { attributes: ['id', 'role'] });
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
  }
  if (provider.role !== 'provider') {
    throw new AppError(400, 'INVALID_PROVIDER', 'The specified user is not a provider.');
  }

  const created = await Service.create({
    name: input.name.trim(),
    durationMinutes: input.durationMinutes,
    price: input.price.toFixed(2),
    providerId,
  });

  return serializeService(await Service.findByPk(created.id, { include: [providerInclude] }));
}

async function updateService(actor, serviceId, input) {
  return sequelize.transaction(async (transaction) => {
    // Lock the service row so a concurrent booking insert (which takes a SHARE
    // lock) and this update cannot interleave with an inconsistent duration.
    const service = await Service.findByPk(serviceId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!service) throw serviceNotFound();
    if (actor.role === 'provider' && service.providerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Providers can only modify their own services.');
    }
    if (actor.role !== 'admin' && actor.role !== 'provider') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify services.');
    }

    const updates = {};
    if (input.name !== undefined) updates.name = input.name.trim();
    if (input.durationMinutes !== undefined) updates.durationMinutes = input.durationMinutes;
    if (input.price !== undefined) updates.price = input.price.toFixed(2);

    await service.update(updates, { transaction });

    const fullService = await Service.findByPk(serviceId, {
      include: [providerInclude],
      transaction,
    });

    return serializeService(fullService);
  });
}

async function deleteService(actor, serviceId) {
  try {
    await sequelize.transaction(async (transaction) => {
      const service = await Service.findByPk(serviceId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!service) throw serviceNotFound();
      if (actor.role === 'provider' && service.providerId !== actor.id) {
        throw new AppError(403, 'FORBIDDEN', 'Providers can only delete their own services.');
      }
      if (actor.role !== 'admin' && actor.role !== 'provider') {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to delete services.');
      }

      // Bookings are historical records, so services with bookings are kept.
      const bookingCount = await Booking.count({
        where: { serviceId },
        transaction,
      });

      if (bookingCount > 0) {
        throw new AppError(
          409,
          'SERVICE_HAS_BOOKINGS',
          'This service has bookings and cannot be deleted. It can still be updated.'
        );
      }

      await service.destroy({ transaction });
    });
  } catch (error) {
    // Safety net for a booking inserted between the count and the delete.
    if (error instanceof ForeignKeyConstraintError) {
      throw new AppError(
        409,
        'SERVICE_HAS_BOOKINGS',
        'This service has bookings and cannot be deleted. It can still be updated.'
      );
    }
    throw error;
  }
}

module.exports = {
  listServices,
  createService,
  updateService,
  deleteService,
};
