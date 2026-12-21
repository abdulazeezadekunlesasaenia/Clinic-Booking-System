const {
  app,
  request,
  sequelize,
  User,
  Availability,
  bearer,
  resetDatabase,
  registerUser,
  fullWeekAvailability,
  putAvailability,
  makeFixture,
} = require('./helpers');

const createProviderAsAdmin = (adminToken, overrides = {}) =>
  request(app)
    .post('/providers')
    .set('Authorization', bearer(adminToken))
    .send({
      name: 'Dr. Managed',
      email: 'managed.provider@example.com',
      password: 'ManagedPass123!',
      ...overrides,
    });

describe('Provider directory and admin provider management', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('GET /providers lists only provider accounts for logged-in users', async () => {
    const provider = await registerUser({ role: 'provider', name: 'Dr. Visible' });
    await registerUser({ role: 'customer', name: 'Not A Provider' });
    await registerUser({ role: 'admin' });
    const viewer = await registerUser({ role: 'customer' });

    const unauthenticated = await request(app).get('/providers');
    expect(unauthenticated.status).toBe(401);

    const response = await request(app).get('/providers').set('Authorization', bearer(viewer.token));
    expect(response.status).toBe(200);
    expect(response.body.providers).toHaveLength(1);
    expect(response.body.providers[0]).toEqual({
      id: provider.user.id,
      name: 'Dr. Visible',
      createdAt: expect.any(String),
    });
    expect(response.body.providers[0].email).toBeUndefined();
    expect(response.body.providers[0].passwordHash).toBeUndefined();
  });

  test('POST /providers lets an admin create a provider who can log in; others get 403', async () => {
    const { customer, admin } = await makeFixture();

    const created = await createProviderAsAdmin(admin.token, { email: 'New.Provider@Example.com' });
    expect(created.status).toBe(201);
    expect(created.body.provider).toMatchObject({
      name: 'Dr. Managed',
      email: 'new.provider@example.com',
      role: 'provider',
    });
    expect(created.body.provider.passwordHash).toBeUndefined();

    const login = await request(app).post('/auth/login').send({
      email: 'new.provider@example.com',
      password: 'ManagedPass123!',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('provider');

    const byCustomer = await request(app)
      .post('/providers')
      .set('Authorization', bearer(customer.token))
      .send({ name: 'Nope', email: 'nope@example.com', password: 'ManagedPass123!' });
    expect(byCustomer.status).toBe(403);

    const duplicate = await createProviderAsAdmin(admin.token, { email: 'new.provider@example.com' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');

    for (const invalidBody of [
      { name: 'Dr. X', email: 'not-an-email', password: 'ManagedPass123!' },
      { name: 'Dr. X', email: 'x@example.com', password: 'short' },
      { name: 'Dr. X', email: 'x@example.com', password: 'ManagedPass123!', role: 'admin' },
    ]) {
      const response = await request(app)
        .post('/providers')
        .set('Authorization', bearer(admin.token))
        .send(invalidBody);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('PATCH /providers/:id lets an admin update a provider and enforces uniqueness and role', async () => {
    const { admin, customer } = await makeFixture();
    const created = await createProviderAsAdmin(admin.token);
    const providerId = created.body.provider.id;
    const other = await createProviderAsAdmin(admin.token, { email: 'other.provider@example.com' });

    const updated = await request(app)
      .patch(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Dr. Renamed', email: 'renamed.provider@example.com', password: 'NewManagedPass123!' });
    expect(updated.status).toBe(200);
    expect(updated.body.provider).toMatchObject({
      id: providerId,
      name: 'Dr. Renamed',
      email: 'renamed.provider@example.com',
      role: 'provider',
    });

    const oldLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'managed.provider@example.com', password: 'ManagedPass123!' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'renamed.provider@example.com', password: 'NewManagedPass123!' });
    expect(newLogin.status).toBe(200);

    const duplicateEmail = await request(app)
      .patch(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token))
      .send({ email: 'other.provider@example.com' });
    expect(duplicateEmail.status).toBe(409);
    expect(duplicateEmail.body.error.code).toBe('EMAIL_TAKEN');

    const byNonAdmin = await request(app)
      .patch(`/providers/${providerId}`)
      .set('Authorization', bearer(customer.token))
      .send({ name: 'Not Allowed' });
    expect(byNonAdmin.status).toBe(403);

    const customerTarget = await request(app)
      .patch(`/providers/${customer.user.id}`)
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Not A Provider' });
    expect(customerTarget.status).toBe(404);

    const unknown = await request(app)
      .patch(`/providers/${other.body.provider.id + 9999}`)
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Ghost' });
    expect(unknown.status).toBe(404);

    const empty = await request(app)
      .patch(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token))
      .send({});
    expect(empty.status).toBe(400);

    const changeRole = await request(app)
      .patch(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token))
      .send({ role: 'admin' });
    expect(changeRole.status).toBe(400);

    const invalidId = await request(app)
      .patch('/providers/not-an-id')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Nope' });
    expect(invalidId.status).toBe(400);
  });

  test('DELETE /providers/:id removes an empty provider (and cascade-clears availability) but blocks providers with services', async () => {
    const { admin, customer, provider, service } = await makeFixture();

    const created = await createProviderAsAdmin(admin.token);
    const providerId = created.body.provider.id;
    const login = await request(app)
      .post('/auth/login')
      .send({ email: 'managed.provider@example.com', password: 'ManagedPass123!' });
    const providerToken = login.body.token;

    const savedAvailability = await putAvailability(providerToken, providerId, fullWeekAvailability());
    expect(savedAvailability.status).toBe(200);
    expect(await Availability.count({ where: { providerId } })).toBe(7);

    const byNonAdmin = await request(app)
      .delete(`/providers/${providerId}`)
      .set('Authorization', bearer(customer.token));
    expect(byNonAdmin.status).toBe(403);

    const deleted = await request(app)
      .delete(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token));
    expect(deleted.status).toBe(204);
    expect(await User.findByPk(providerId)).toBeNull();
    expect(await Availability.count({ where: { providerId } })).toBe(0);

    const deleteAgain = await request(app)
      .delete(`/providers/${providerId}`)
      .set('Authorization', bearer(admin.token));
    expect(deleteAgain.status).toBe(404);
    expect(deleteAgain.body.error.code).toBe('PROVIDER_NOT_FOUND');

    // The fixture provider owns a service and therefore cannot be deleted.
    expect(service.providerId).toBe(provider.user.id);
    const blocked = await request(app)
      .delete(`/providers/${provider.user.id}`)
      .set('Authorization', bearer(admin.token));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PROVIDER_HAS_DEPENDENCIES');

    // A customer id is not a provider.
    const customerTarget = await request(app)
      .delete(`/providers/${customer.user.id}`)
      .set('Authorization', bearer(admin.token));
    expect(customerTarget.status).toBe(404);
  });
});
