const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const {
  app,
  request,
  sequelize,
  User,
  bearer,
  resetDatabase,
  registerUser,
} = require('./helpers');

describe('Auth, health and cross-cutting errors', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('GET /health reports the API and database as available', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.database).toBe('connected');
    expect(new Date(response.body.timestamp).toISOString()).toBe(response.body.timestamp);
  });

  test('POST /auth/register creates a customer, hashes the password and returns a JWT', async () => {
    const response = await request(app).post('/auth/register').send({
      name: 'Ada Customer',
      email: 'ADA@Example.com',
      password: 'Password123!',
    });

    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({
      name: 'Ada Customer',
      email: 'ada@example.com',
      role: 'customer',
    });
    expect(response.body.user.id).toEqual(expect.any(Number));
    expect(response.body.user.passwordHash).toBeUndefined();

    const stored = await User.findByPk(response.body.user.id);
    expect(stored.passwordHash).not.toBe('Password123!');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);

    const payload = jwt.verify(response.body.token, env.JWT_SECRET, { algorithms: ['HS256'] });
    expect(payload.sub).toBe(String(stored.id));
    expect(payload.role).toBe('customer');
  });

  test('POST /auth/register can self-register a provider', async () => {
    const response = await request(app).post('/auth/register').send({
      name: 'Dr. New Provider',
      email: 'new.provider@example.com',
      password: 'Password123!',
      role: 'provider',
    });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('provider');
  });

  test('POST /auth/register rejects duplicate emails case-insensitively with 409', async () => {
    await registerUser({ role: 'customer', email: 'duplicate@example.com' });

    const response = await request(app).post('/auth/register').send({
      name: 'Second Account',
      email: 'DUPLICATE@example.com',
      password: 'Password123!',
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_TAKEN');
    expect(await User.count()).toBe(1);
  });

  test('POST /auth/register does not allow public admin registration', async () => {
    const response = await request(app).post('/auth/register').send({
      name: 'Sneaky Admin',
      email: 'sneaky@example.com',
      password: 'Password123!',
      role: 'admin',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await User.count({ where: { role: 'admin' } })).toBe(0);
  });

  test.each([
    ['invalid email', { name: 'Valid Name', email: 'not-an-email', password: 'Password123!' }],
    ['short password', { name: 'Valid Name', email: 'valid@example.com', password: 'short' }],
    ['short name', { name: 'A', email: 'valid@example.com', password: 'Password123!' }],
    ['unknown field', { name: 'Valid Name', email: 'valid@example.com', password: 'Password123!', isAdmin: true }],
  ])('POST /auth/register rejects %s with 400', async (label, payload) => {
    const response = await request(app).post('/auth/register').send(payload);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);
    expect(await User.count()).toBe(0);
  });

  test('POST /auth/login returns a token for valid credentials and rejects bad ones with 401', async () => {
    const registered = await registerUser({
      role: 'customer',
      email: 'login.user@example.com',
      password: 'CorrectPass123!',
    });

    const success = await request(app).post('/auth/login').send({
      email: 'LOGIN.USER@example.com',
      password: 'CorrectPass123!',
    });
    expect(success.status).toBe(200);
    expect(success.body.token).toEqual(expect.any(String));
    expect(success.body.user.id).toBe(registered.user.id);
    expect(success.body.user.passwordHash).toBeUndefined();

    const wrongPassword = await request(app).post('/auth/login').send({
      email: 'login.user@example.com',
      password: 'WrongPass123!',
    });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknownEmail = await request(app).post('/auth/login').send({
      email: 'nobody@example.com',
      password: 'CorrectPass123!',
    });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
  });

  test('protected endpoints require a valid, unexpired Bearer token', async () => {
    const missing = await request(app).get('/services');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const malformed = await request(app).get('/services').set('Authorization', 'Basic abc');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('UNAUTHORIZED');

    const invalid = await request(app).get('/services').set('Authorization', bearer('not-a-jwt'));
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('INVALID_TOKEN');

    const user = await registerUser({ role: 'customer' });
    const expiredToken = jwt.sign({ role: 'customer' }, env.JWT_SECRET, {
      algorithm: 'HS256',
      subject: String(user.user.id),
      expiresIn: -10,
    });
    const expired = await request(app).get('/services').set('Authorization', bearer(expiredToken));
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
  });

  test('role guards return 403 and unknown routes return the standard 404 shape', async () => {
    const customer = await registerUser({ role: 'customer' });

    const forbidden = await request(app)
      .post('/services')
      .set('Authorization', bearer(customer.token))
      .send({ name: 'Not Allowed', durationMinutes: 30, price: 10 });

    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');

    const notFound = await request(app).get('/definitely-not-a-route');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(notFound.body.error.message).toEqual(expect.any(String));
  });

  test('malformed JSON produces a consistent 400 error', async () => {
    const response = await request(app)
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });
});
