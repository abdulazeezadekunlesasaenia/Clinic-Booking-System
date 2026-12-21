const { sequelize, User, Service, Booking } = require('../models');
const AppError = require('../utils/AppError');
const { hashPassword } = require('../utils/password');
const { serializeUser, serializeProviderSummary } = require('../utils/serializers');

function providerNotFound() {
  return new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
}

/** Directory of provider accounts, available to any logged-in user. */
async function listProviders() {
  const providers = await User.findAll({
    where: { role: 'provider' },
    attributes: ['id', 'name', 'createdAt'],
    order: [
      ['name', 'ASC'],
      ['id', 'ASC'],
    ],
  });

  return { providers: providers.map(serializeProviderSummary) };
}

/** Admin-only: create a provider account directly. */
async function createProvider(input) {
  const email = input.email.trim().toLowerCase();

  const existing = await User.findOne({ where: { email }, attributes: ['id'] });
  if (existing) {
    throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
  }

  const passwordHash = await hashPassword(input.password);

  let provider;
  try {
    provider = await User.create({
      name: input.name.trim(),
      email,
      passwordHash,
      role: 'provider',
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw error;
  }

  return serializeUser(provider);
}

/** Admin-only: update a provider's name, email or password. */
async function updateProvider(providerId, input) {
  const updates = {};
  if (input.name !== undefined) updates.name = input.name.trim();
  if (input.email !== undefined) updates.email = input.email.trim().toLowerCase();
  if (input.password !== undefined) updates.passwordHash = await hashPassword(input.password);

  try {
    return await sequelize.transaction(async (transaction) => {
      const provider = await User.findByPk(providerId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!provider || provider.role !== 'provider') {
        throw providerNotFound();
      }

      await provider.update(updates, { transaction });
      return serializeUser(provider);
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw error;
  }
}

/**
 * Admin-only: delete an empty provider account. Providers with services or
 * bookings are kept so that historical bookings and ownership stay intact.
 */
async function deleteProvider(providerId) {
  await sequelize.transaction(async (transaction) => {
    const provider = await User.findByPk(providerId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!provider || provider.role !== 'provider') {
      throw providerNotFound();
    }

    const [serviceCount, bookingCount] = await Promise.all([
      Service.count({ where: { providerId }, transaction }),
      Booking.count({ where: { providerId }, transaction }),
    ]);

    if (serviceCount > 0 || bookingCount > 0) {
      throw new AppError(
        409,
        'PROVIDER_HAS_DEPENDENCIES',
        'This provider has services or bookings and cannot be deleted. Delete their services first.'
      );
    }

    // Availability rows are removed automatically by ON DELETE CASCADE.
    await provider.destroy({ transaction });
  });
}

module.exports = {
  listProviders,
  createProvider,
  updateProvider,
  deleteProvider,
};
