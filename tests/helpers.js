const request = require('supertest');
const app = require('../src/app');
const { sequelize, User, Booking, Availability } = require('../src/models');
const { signToken } = require('../src/services/auth.service');
const { hashPassword } = require('../src/utils/password');
const { addMinutes } = require('../src/utils/time');

const DEFAULT_PASSWORD = 'Password123!';
const DAY_MS = 24 * 60 * 60 * 1000;

let emailSequence = 0;

function uniqueEmail(prefix = 'user') {
  emailSequence += 1;
  return `${prefix}.${Date.now()}.${emailSequence}@example.com`;
}

function bearer(token) {
  return `Bearer ${token}`;
}

/** Remove every row and restart ids. Only ever called against TEST_DATABASE_URL. */
async function resetDatabase() {
  await sequelize.query(
    'TRUNCATE TABLE "bookings", "availabilities", "services", "users" RESTART IDENTITY CASCADE;'
  );
}

/**
 * Register a customer or provider through the public API. Admins cannot use
 * public registration, so they are inserted directly and given a signed token.
 */
async function registerUser({ role = 'customer', name, email, password = DEFAULT_PASSWORD } = {}) {
  emailSequence += 1;
  const finalEmail = (email || `${role}.${Date.now()}.${emailSequence}@example.com`).toLowerCase();
  const finalName = name || (role === 'provider' ? 'Dr. Test Provider' : role === 'admin' ? 'Test Admin' : 'Test Customer');

  if (role === 'admin') {
    const user = await User.create({
      name: finalName,
      email: finalEmail,
      passwordHash: await hashPassword(password),
      role: 'admin',
    });
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      token: signToken(user),
      email: finalEmail,
      password,
    };
  }

  const response = await request(app).post('/auth/register').send({
    name: finalName,
    email: finalEmail,
    password,
    role,
  });

  if (response.status !== 201) {
    throw new Error(`registerUser failed (${response.status}): ${JSON.stringify(response.body)}`);
  }

  return {
    user: response.body.user,
    token: response.body.token,
    email: finalEmail,
    password,
  };
}

async function createService(providerToken, overrides = {}) {
  const response = await request(app)
    .post('/services')
    .set('Authorization', bearer(providerToken))
    .send({
      name: 'General Consultation',
      durationMinutes: 60,
      price: 75,
      ...overrides,
    });

  if (response.status !== 201) {
    throw new Error(`createService failed (${response.status}): ${JSON.stringify(response.body)}`);
  }

  return response.body.service;
}

function fullWeekAvailability() {
  return [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    startTime: '00:00',
    endTime: '24:00',
  }));
}

async function putAvailability(token, providerId, windows) {
  return request(app)
    .put(`/providers/${providerId}/availability`)
    .set('Authorization', bearer(token))
    .send({ availability: windows });
}

/** Standard fixture: a provider with a 60-minute service and 24/7 UTC availability. */
async function makeFixture({ serviceOverrides = {}, availability = fullWeekAvailability() } = {}) {
  const provider = await registerUser({ role: 'provider', name: 'Dr. Test Provider' });
  const customer = await registerUser({ role: 'customer', name: 'Test Customer' });
  const admin = await registerUser({ role: 'admin' });
  const service = await createService(provider.token, serviceOverrides);

  const availabilityResponse = await putAvailability(provider.token, provider.user.id, availability);
  if (availabilityResponse.status !== 200) {
    throw new Error(`putAvailability failed: ${JSON.stringify(availabilityResponse.body)}`);
  }

  return { provider, customer, admin, service };
}

function futureDateAt(daysAhead, hour = 10, minute = 0) {
  const date = new Date(Date.now() + daysAhead * DAY_MS);
  date.setUTCHours(hour, minute, 0, 0);
  return date;
}

function utcDateString(date) {
  return date.toISOString().slice(0, 10);
}

function isoAt(date, hour, minute = 0) {
  const value = new Date(date.getTime());
  value.setUTCHours(hour, minute, 0, 0);
  return value;
}

/**
 * Find a start time that is in the future, less than two hours away, and lets
 * a 60-minute appointment finish before UTC midnight. Robust at any time of day.
 */
function withinTwoHoursStart() {
  const now = new Date();
  for (let offset = 10; offset < 120; offset += 5) {
    const start = new Date(now.getTime() + offset * 60 * 1000);
    start.setUTCSeconds(0, 0);
    const end = addMinutes(start, 60);
    if (
      start.getTime() > now.getTime() &&
      start.getUTCHours() <= 22 &&
      end.getUTCDate() === start.getUTCDate()
    ) {
      return start;
    }
  }
  throw new Error('Could not find a suitable near-future test start time.');
}

/** POST /bookings helper. Returns the raw Supertest response. */
function book(customerToken, serviceId, startAt) {
  const startAtString = startAt instanceof Date ? startAt.toISOString() : startAt;
  return request(app)
    .post('/bookings')
    .set('Authorization', bearer(customerToken))
    .send({ serviceId, startAt: startAtString });
}

async function bookSuccessfully(customerToken, serviceId, startAt) {
  const response = await book(customerToken, serviceId, startAt);
  if (response.status !== 201) {
    throw new Error(`bookSuccessfully failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.booking;
}

module.exports = {
  app,
  request,
  sequelize,
  User,
  Booking,
  Availability,
  DEFAULT_PASSWORD,
  DAY_MS,
  bearer,
  resetDatabase,
  registerUser,
  createService,
  fullWeekAvailability,
  putAvailability,
  makeFixture,
  futureDateAt,
  utcDateString,
  isoAt,
  withinTwoHoursStart,
  book,
  bookSuccessfully,
};
