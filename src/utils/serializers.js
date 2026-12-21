const { normalizeTime } = require('./time');

/** Convert a Sequelize instance (or plain object) to a plain object. */
function toPlain(value) {
  if (!value) return value;
  return typeof value.get === 'function' ? value.get({ plain: true }) : value;
}

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function serializeUser(user) {
  const plain = toPlain(user);
  if (!plain) return null;
  return {
    id: plain.id,
    name: plain.name,
    email: plain.email,
    role: plain.role,
    createdAt: toIso(plain.createdAt),
  };
}

function serializeProviderSummary(provider) {
  const plain = toPlain(provider);
  if (!plain) return undefined;
  return { id: plain.id, name: plain.name, createdAt: toIso(plain.createdAt) };
}

function serializeParty(user) {
  const plain = toPlain(user);
  if (!plain) return undefined;
  return { id: plain.id, name: plain.name, email: plain.email };
}

function serializeService(service) {
  const plain = toPlain(service);
  if (!plain) return null;

  const result = {
    id: plain.id,
    name: plain.name,
    durationMinutes: plain.durationMinutes,
    // DECIMAL columns come back from pg as strings; the API returns a number.
    price: Number(Number(plain.price).toFixed(2)),
    providerId: plain.providerId,
    createdAt: toIso(plain.createdAt),
    updatedAt: toIso(plain.updatedAt),
  };

  if (plain.provider) {
    result.provider = { id: plain.provider.id, name: plain.provider.name };
  }

  return result;
}

function serializeAvailability(availability) {
  const plain = toPlain(availability);
  if (!plain) return null;
  return {
    id: plain.id,
    providerId: plain.providerId,
    dayOfWeek: plain.dayOfWeek,
    startTime: normalizeTime(plain.startTime),
    endTime: normalizeTime(plain.endTime),
    createdAt: toIso(plain.createdAt),
    updatedAt: toIso(plain.updatedAt),
  };
}

function serializeBooking(booking) {
  const plain = toPlain(booking);
  if (!plain) return null;

  const result = {
    id: plain.id,
    customerId: plain.customerId,
    providerId: plain.providerId,
    serviceId: plain.serviceId,
    startAt: toIso(plain.startAt),
    endAt: toIso(plain.endAt),
    status: plain.status,
    createdAt: toIso(plain.createdAt),
    updatedAt: toIso(plain.updatedAt),
  };

  if (plain.customer) result.customer = serializeParty(plain.customer);
  if (plain.provider) result.provider = serializeParty(plain.provider);
  if (plain.service) {
    result.service = {
      id: plain.service.id,
      name: plain.service.name,
      durationMinutes: plain.service.durationMinutes,
      price: Number(Number(plain.service.price).toFixed(2)),
      providerId: plain.service.providerId,
    };
  }

  return result;
}

module.exports = {
  toPlain,
  toIso,
  serializeUser,
  serializeProviderSummary,
  serializeService,
  serializeAvailability,
  serializeBooking,
};
