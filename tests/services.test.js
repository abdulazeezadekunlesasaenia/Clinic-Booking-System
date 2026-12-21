const {
  app,
  request,
  sequelize,
  resetDatabase,
  registerUser,
  createService,
  fullWeekAvailability,
  putAvailability,
  futureDateAt,
  bookSuccessfully,
  bearer,
} = require('./helpers');

async function makeCatalog() {
  const provider = await registerUser({ role: 'provider', name: 'Dr. Alpha' });
  const otherProvider = await registerUser({ role: 'provider', name: 'Dr. Beta' });
  const customer = await registerUser({ role: 'customer' });
  const admin = await registerUser({ role: 'admin' });
  return { provider, otherProvider, customer, admin };
}

describe('Services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('GET /services lists services with provider details, pagination and provider filter', async () => {
    const { provider, otherProvider, customer } = await makeCatalog();
    const first = await createService(provider.token, { name: 'Consultation', price: 50 });
    const second = await createService(provider.token, { name: 'Screening', durationMinutes: 90, price: 120.5 });
    const third = await createService(otherProvider.token, { name: 'Physio Session', price: 0 });

    const response = await request(app).get('/services').set('Authorization', bearer(customer.token));

    expect(response.status).toBe(200);
    expect(response.body.services).toHaveLength(3);
    expect(response.body.services.map((service) => service.id)).toEqual([first.id, second.id, third.id]);
    expect(response.body.services[0]).toMatchObject({
      name: 'Consultation',
      durationMinutes: 60,
      price: 50,
      providerId: provider.user.id,
      provider: { id: provider.user.id, name: 'Dr. Alpha' },
    });
    expect(response.body.services[2].price).toBe(0);
    expect(response.body.services[2].provider).toEqual({ id: otherProvider.user.id, name: 'Dr. Beta' });
    expect(response.body.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });

    const filtered = await request(app)
      .get('/services')
      .query({ providerId: provider.user.id, page: 1, limit: 1 })
      .set('Authorization', bearer(customer.token));

    expect(filtered.status).toBe(200);
    expect(filtered.body.services).toHaveLength(1);
    expect(filtered.body.services[0].id).toBe(first.id);
    expect(filtered.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });

    const secondPage = await request(app)
      .get('/services')
      .query({ providerId: provider.user.id, page: 2, limit: 1 })
      .set('Authorization', bearer(customer.token));

    expect(secondPage.body.services[0].id).toBe(second.id);

    const unauthenticated = await request(app).get('/services');
    expect(unauthenticated.status).toBe(401);

    const invalidQuery = await request(app)
      .get('/services')
      .query({ limit: 101 })
      .set('Authorization', bearer(customer.token));
    expect(invalidQuery.status).toBe(400);
    expect(invalidQuery.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('a provider creates a service for themselves; the providerId is derived from the token', async () => {
    const { provider, otherProvider, customer } = await makeCatalog();

    const response = await request(app)
      .post('/services')
      .set('Authorization', bearer(provider.token))
      .send({ name: '  Dental Check-up  ', durationMinutes: 45, price: 49.5 });

    expect(response.status).toBe(201);
    expect(response.body.service).toMatchObject({
      name: 'Dental Check-up',
      durationMinutes: 45,
      price: 49.5,
      providerId: provider.user.id,
      provider: { id: provider.user.id, name: 'Dr. Alpha' },
    });
    expect(response.body.service.id).toEqual(expect.any(Number));
    expect(response.body.service.createdAt).toEqual(expect.any(String));

    const forSomeoneElse = await request(app)
      .post('/services')
      .set('Authorization', bearer(provider.token))
      .send({ name: 'Not Mine', durationMinutes: 30, price: 10, providerId: otherProvider.user.id });

    expect(forSomeoneElse.status).toBe(403);
    expect(forSomeoneElse.body.error.code).toBe('FORBIDDEN');
    expect(await request(app).get('/services').set('Authorization', bearer(customer.token))).toHaveProperty(
      'body.pagination.total',
      1
    );
  });

  test('an admin creates a service for a specified provider and the providerId is validated', async () => {
    const { provider, customer, admin } = await makeCatalog();

    const created = await request(app)
      .post('/services')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Admin Created', durationMinutes: 30, price: 20, providerId: provider.user.id });

    expect(created.status).toBe(201);
    expect(created.body.service.providerId).toBe(provider.user.id);

    const missingProvider = await request(app)
      .post('/services')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'No Provider', durationMinutes: 30, price: 20 });
    expect(missingProvider.status).toBe(400);
    expect(missingProvider.body.error.code).toBe('VALIDATION_ERROR');

    const notAProvider = await request(app)
      .post('/services')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Wrong Owner', durationMinutes: 30, price: 20, providerId: customer.user.id });
    expect(notAProvider.status).toBe(400);
    expect(notAProvider.body.error.code).toBe('INVALID_PROVIDER');

    const unknownProvider = await request(app)
      .post('/services')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Ghost Owner', durationMinutes: 30, price: 20, providerId: 999999 });
    expect(unknownProvider.status).toBe(404);
    expect(unknownProvider.body.error.code).toBe('PROVIDER_NOT_FOUND');
  });

  test.each([
    ['blank name', { name: '   ', durationMinutes: 30, price: 20 }],
    ['zero duration', { name: 'Valid', durationMinutes: 0, price: 20 }],
    ['fractional duration', { name: 'Valid', durationMinutes: 30.5, price: 20 }],
    ['duration over 24 hours', { name: 'Valid', durationMinutes: 1441, price: 20 }],
    ['negative price', { name: 'Valid', durationMinutes: 30, price: -1 }],
    ['three decimal places', { name: 'Valid', durationMinutes: 30, price: 10.999 }],
    ['string price', { name: 'Valid', durationMinutes: 30, price: '50' }],
    ['unknown field', { name: 'Valid', durationMinutes: 30, price: 20, category: 'extra' }],
    ['invalid providerId', { name: 'Valid', durationMinutes: 30, price: 20, providerId: 0 }],
  ])('POST /services validates input: %s', async (label, payload) => {
    const { admin } = await makeCatalog();

    const response = await request(app)
      .post('/services')
      .set('Authorization', bearer(admin.token))
      .send(payload);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);
    expect(response.body.error.details.length).toBeGreaterThan(0);
  });

  test('PATCH /services/:id is limited to the owning provider or an admin', async () => {
    const { provider, otherProvider, customer, admin } = await makeCatalog();
    const service = await createService(provider.token, { price: 75 });

    const ownUpdate = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(provider.token))
      .send({ price: 80, durationMinutes: 45 });

    expect(ownUpdate.status).toBe(200);
    expect(ownUpdate.body.service).toMatchObject({
      id: service.id,
      price: 80,
      durationMinutes: 45,
      name: service.name,
    });

    const otherProviderUpdate = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(otherProvider.token))
      .send({ price: 1 });
    expect(otherProviderUpdate.status).toBe(403);
    expect(otherProviderUpdate.body.error.code).toBe('FORBIDDEN');

    const customerUpdate = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(customer.token))
      .send({ price: 1 });
    expect(customerUpdate.status).toBe(403);

    const adminUpdate = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Updated by Admin', price: 99.99 });
    expect(adminUpdate.status).toBe(200);
    expect(adminUpdate.body.service).toMatchObject({ name: 'Updated by Admin', price: 99.99 });

    const emptyUpdate = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(provider.token))
      .send({});
    expect(emptyUpdate.status).toBe(400);
    expect(emptyUpdate.body.error.code).toBe('VALIDATION_ERROR');

    const providerReassignment = await request(app)
      .patch(`/services/${service.id}`)
      .set('Authorization', bearer(admin.token))
      .send({ providerId: otherProvider.user.id });
    expect(providerReassignment.status).toBe(400);

    const invalidId = await request(app)
      .patch('/services/not-a-number')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Nope' });
    expect(invalidId.status).toBe(400);

    const unknownService = await request(app)
      .patch('/services/999999')
      .set('Authorization', bearer(admin.token))
      .send({ name: 'Nope' });
    expect(unknownService.status).toBe(404);
    expect(unknownService.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('DELETE /services/:id enforces ownership and protects services that have bookings', async () => {
    const { provider, otherProvider, customer, admin } = await makeCatalog();

    const otherService = await createService(otherProvider.token, { name: 'Beta Service' });
    const ownService = await createService(provider.token, { name: 'Alpha Service' });

    const providerForbidden = await request(app)
      .delete(`/services/${otherService.id}`)
      .set('Authorization', bearer(provider.token));
    expect(providerForbidden.status).toBe(403);

    const customerForbidden = await request(app)
      .delete(`/services/${ownService.id}`)
      .set('Authorization', bearer(customer.token));
    expect(customerForbidden.status).toBe(403);

    const adminDeletesOther = await request(app)
      .delete(`/services/${otherService.id}`)
      .set('Authorization', bearer(admin.token));
    expect(adminDeletesOther.status).toBe(204);
    expect(adminDeletesOther.text).toBe('');

    // Add availability and book the provider's other service.
    await putAvailability(provider.token, provider.user.id, fullWeekAvailability());
    const bookedService = await createService(provider.token, { name: 'Booked Service', durationMinutes: 30 });
    const booking = await bookSuccessfully(customer.token, bookedService.id, futureDateAt(2, 10, 0));

    const blockedByBooking = await request(app)
      .delete(`/services/${bookedService.id}`)
      .set('Authorization', bearer(provider.token));
    expect(blockedByBooking.status).toBe(409);
    expect(blockedByBooking.body.error.code).toBe('SERVICE_HAS_BOOKINGS');

    // A cancelled booking is still history, so the service remains protected.
    await request(app)
      .delete(`/bookings/${booking.id}`)
      .set('Authorization', bearer(customer.token))
      .expect(200);

    const stillBlocked = await request(app)
      .delete(`/services/${bookedService.id}`)
      .set('Authorization', bearer(provider.token));
    expect(stillBlocked.status).toBe(409);

    const ownDelete = await request(app)
      .delete(`/services/${ownService.id}`)
      .set('Authorization', bearer(provider.token));
    expect(ownDelete.status).toBe(204);

    const deletedAgain = await request(app)
      .delete(`/services/${ownService.id}`)
      .set('Authorization', bearer(provider.token));
    expect(deletedAgain.status).toBe(404);
    expect(deletedAgain.body.error.code).toBe('SERVICE_NOT_FOUND');
  });
});
