const {
  app,
  request,
  sequelize,
  Booking,
  DAY_MS,
  bearer,
  resetDatabase,
  registerUser,
  createService,
  makeFixture,
  fullWeekAvailability,
  putAvailability,
  futureDateAt,
  utcDateString,
  isoAt,
  withinTwoHoursStart,
  book,
  bookSuccessfully,
} = require('./helpers');

const patchStatus = (token, bookingId, status) =>
  request(app)
    .patch(`/bookings/${bookingId}/status`)
    .set('Authorization', bearer(token))
    .send({ status });

const cancelBooking = (token, bookingId) =>
  request(app).delete(`/bookings/${bookingId}`).set('Authorization', bearer(token));

describe('Bookings and business rules', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('POST /bookings creates a pending booking and the server calculates endAt (rule 4)', async () => {
    const { provider, customer, service } = await makeFixture();
    const start = futureDateAt(3, 10, 0);

    const response = await book(customer.token, service.id, start);

    expect(response.status).toBe(201);
    expect(response.body.booking).toMatchObject({
      customerId: customer.user.id,
      providerId: provider.user.id,
      serviceId: service.id,
      status: 'pending',
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
      customer: { id: customer.user.id, name: customer.user.name, email: customer.email },
      provider: { id: provider.user.id, name: provider.user.name, email: provider.email },
      service: {
        id: service.id,
        name: service.name,
        durationMinutes: 60,
        price: 75,
        providerId: provider.user.id,
      },
    });
    expect(response.body.booking.id).toEqual(expect.any(Number));
    expect(new Date(response.body.booking.createdAt).toISOString()).toBe(response.body.booking.createdAt);
    expect(response.body.booking.startAt.endsWith('Z')).toBe(true);
    expect(response.body.booking.endAt.endsWith('Z')).toBe(true);

    const stored = await Booking.findByPk(response.body.booking.id);
    expect(stored.status).toBe('pending');
    expect(stored.endAt.toISOString()).toBe(response.body.booking.endAt);
  });

  test('POST /bookings rejects endAt and every other server-controlled field (rule 4)', async () => {
    const { provider, customer, admin, service } = await makeFixture();
    const start = futureDateAt(3, 10, 0);

    const forbiddenExtras = [
      { endAt: new Date(start.getTime() + 5 * 60 * 60 * 1000).toISOString() },
      { status: 'confirmed' },
      { customerId: admin.user.id },
      { providerId: provider.user.id },
      { durationMinutes: 240 },
    ];

    for (const extra of forbiddenExtras) {
      const response = await request(app)
        .post('/bookings')
        .set('Authorization', bearer(customer.token))
        .send({ serviceId: service.id, startAt: start.toISOString(), ...extra });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.error.details)).toBe(true);
    }

    expect(await Booking.count()).toBe(0);
  });

  test('an ISO startAt with a timezone offset is normalised and stored in UTC', async () => {
    const { customer, service } = await makeFixture();
    const dateString = utcDateString(futureDateAt(3));

    // 12:00 at UTC+02:00 is 10:00 UTC.
    const response = await book(customer.token, service.id, `${dateString}T12:00:00+02:00`);

    expect(response.status).toBe(201);
    expect(response.body.booking.startAt).toBe(`${dateString}T10:00:00.000Z`);
    expect(response.body.booking.endAt).toBe(`${dateString}T11:00:00.000Z`);
  });

  test('rule 1: every overlap shape is rejected with 409 while touching bookings are allowed', async () => {
    const { provider, customer, service } = await makeFixture();
    const secondCustomer = await registerUser({ role: 'customer' });
    const shortService = await createService(provider.token, {
      name: 'Short Review',
      durationMinutes: 30,
      price: 30,
    });
    const longService = await createService(provider.token, {
      name: 'Extended Review',
      durationMinutes: 120,
      price: 150,
    });
    const date = futureDateAt(4, 10, 0);

    // Existing booking: 10:00-11:00 for the 60-minute service.
    await bookSuccessfully(customer.token, service.id, date);

    const expectConflict = async (serviceId, start) => {
      const response = await book(secondCustomer.token, serviceId, start);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('BOOKING_CONFLICT');
      expect(response.body.error.message).toEqual(expect.any(String));
    };

    await expectConflict(service.id, isoAt(date, 10, 0)); // exact same time
    await expectConflict(service.id, isoAt(date, 9, 30)); // overlaps on the left: 09:30-10:30
    await expectConflict(service.id, isoAt(date, 10, 30)); // overlaps on the right: 10:30-11:30
    await expectConflict(longService.id, isoAt(date, 9, 0)); // new booking surrounds existing: 09:00-11:00
    await expectConflict(shortService.id, isoAt(date, 10, 15)); // new booking sits inside existing: 10:15-10:45

    // Half-open intervals allow touching edges.
    const before = await book(secondCustomer.token, shortService.id, isoAt(date, 9, 30)); // 09:30-10:00
    expect(before.status).toBe(201);
    expect(before.body.booking.endAt).toBe(isoAt(date, 10, 0).toISOString());

    const after = await book(secondCustomer.token, shortService.id, isoAt(date, 11, 0)); // 11:00-11:30
    expect(after.status).toBe(201);

    expect(await Booking.count({ where: { providerId: provider.user.id } })).toBe(3);
  });

  test('rule 1: a cancelled booking releases its time, but a completed booking still blocks it', async () => {
    const { provider, customer, service } = await makeFixture();
    const secondCustomer = await registerUser({ role: 'customer' });
    const date = futureDateAt(4, 10, 0);

    const first = await bookSuccessfully(customer.token, service.id, date);
    const cancelled = await cancelBooking(customer.token, first.id);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.booking.status).toBe('cancelled');

    const replacement = await bookSuccessfully(secondCustomer.token, service.id, date);
    expect(replacement.id).not.toBe(first.id);

    // Confirmed and completed bookings still occupy the slot.
    await patchStatus(provider.token, replacement.id, 'confirmed').expect(200);
    const completed = await patchStatus(provider.token, replacement.id, 'completed');
    expect(completed.status).toBe(200);
    expect(completed.body.booking.status).toBe('completed');

    const thirdAttempt = await book(customer.token, service.id, date);
    expect(thirdAttempt.status).toBe(409);
    expect(thirdAttempt.body.error.code).toBe('BOOKING_CONFLICT');
    expect(await Booking.count({ where: { providerId: provider.user.id } })).toBe(2);
  });

  test('rule 2: a booking must fit completely inside an availability window for that UTC day', async () => {
    const { provider, customer, service } = await makeFixture();
    const date = futureDateAt(5, 0, 0);
    const dateString = utcDateString(date);
    const dayOfWeek = date.getUTCDay();

    await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek, startTime: '13:00', endTime: '17:00' },
    ]);

    // Boundaries are inclusive: 09:00-10:00 and 16:00-17:00 fit.
    const atOpen = await book(customer.token, service.id, isoAt(date, 9, 0));
    expect(atOpen.status).toBe(201);
    const atClose = await book(customer.token, service.id, isoAt(date, 16, 0));
    expect(atClose.status).toBe(201);

    const expectOutside = async (start) => {
      const response = await book(customer.token, service.id, start);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('OUTSIDE_AVAILABILITY');
    };

    await expectOutside(isoAt(date, 12, 0)); // lunch gap 12:00-13:00
    await expectOutside(isoAt(date, 8, 30)); // starts before the window (and overlaps 09:00)
    await expectOutside(isoAt(date, 16, 30)); // 16:30-17:30 ends after the window
    await expectOutside(isoAt(date, 8, 0)); // entirely before the window
    await expectOutside(isoAt(date, 17, 0)); // starts exactly when the window ends
    await expectOutside(futureDateAt(6, 10, 0)); // next UTC day has no published availability
    expect(dateString).toBe(utcDateString(date));

    expect(await Booking.count({ where: { providerId: provider.user.id } })).toBe(2);
  });

  test('rule 3: a booking cannot start in the past', async () => {
    const { customer, service } = await makeFixture();
    const pastStart = new Date(Date.now() - 60 * 60 * 1000);

    const response = await book(customer.token, service.id, pastStart);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('START_TIME_IN_PAST');
    expect(await Booking.count()).toBe(0);
  });

  test('POST /bookings is customer-only and validates its body and service reference', async () => {
    const { provider, customer, admin, service } = await makeFixture();
    const start = futureDateAt(3, 10, 0);

    const asProvider = await book(provider.token, service.id, start);
    expect(asProvider.status).toBe(403);
    expect(asProvider.body.error.code).toBe('FORBIDDEN');

    const asAdmin = await book(admin.token, service.id, start);
    expect(asAdmin.status).toBe(403);

    const unauthenticated = await request(app)
      .post('/bookings')
      .send({ serviceId: service.id, startAt: start.toISOString() });
    expect(unauthenticated.status).toBe(401);

    const dateString = utcDateString(start);
    const invalidBodies = [
      {},
      { serviceId: service.id },
      { startAt: start.toISOString() },
      { serviceId: 'one', startAt: start.toISOString() },
      { serviceId: 0, startAt: start.toISOString() },
      { serviceId: service.id, startAt: 'not-a-date' },
      { serviceId: service.id, startAt: `${dateString}T10:00:00` }, // no offset/Z
      { serviceId: service.id, startAt: dateString }, // date only
    ];

    for (const body of invalidBodies) {
      const response = await request(app)
        .post('/bookings')
        .set('Authorization', bearer(customer.token))
        .send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const unknownService = await book(customer.token, 999999, start);
    expect(unknownService.status).toBe(404);
    expect(unknownService.body.error.code).toBe('SERVICE_NOT_FOUND');

    expect(await Booking.count()).toBe(0);
  });

  test('GET /bookings scopes results by role and supports status, date filters and pagination', async () => {
    const providerA = await registerUser({ role: 'provider', name: 'Dr. A' });
    const providerB = await registerUser({ role: 'provider', name: 'Dr. B' });
    const customer1 = await registerUser({ role: 'customer', name: 'Customer One' });
    const customer2 = await registerUser({ role: 'customer', name: 'Customer Two' });
    const admin = await registerUser({ role: 'admin' });

    const serviceA = await createService(providerA.token, { name: 'Service A', durationMinutes: 60 });
    const serviceB = await createService(providerB.token, { name: 'Service B', durationMinutes: 60 });
    await putAvailability(providerA.token, providerA.user.id, fullWeekAvailability());
    await putAvailability(providerB.token, providerB.user.id, fullWeekAvailability());

    const date = futureDateAt(3, 10, 0);
    const dateString = utcDateString(date);

    const aForCustomer1 = await bookSuccessfully(customer1.token, serviceA.id, date);
    const aForCustomer2 = await bookSuccessfully(customer2.token, serviceA.id, isoAt(date, 11, 0));
    const bForCustomer1 = await bookSuccessfully(customer1.token, serviceB.id, date);

    const list = (token, query = {}) =>
      request(app).get('/bookings').query(query).set('Authorization', bearer(token));

    const c1 = await list(customer1.token);
    expect(c1.status).toBe(200);
    expect(c1.body.bookings.map((booking) => booking.id)).toEqual([aForCustomer1.id, bForCustomer1.id]);
    expect(c1.body.bookings.every((booking) => booking.customerId === customer1.user.id)).toBe(true);
    expect(c1.body.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });

    const c2 = await list(customer2.token);
    expect(c2.body.bookings.map((booking) => booking.id)).toEqual([aForCustomer2.id]);
    expect(c2.body.bookings[0].customerId).toBe(customer2.user.id);

    const pA = await list(providerA.token);
    expect(pA.body.bookings.map((booking) => booking.id)).toEqual([aForCustomer1.id, aForCustomer2.id]);
    expect(pA.body.bookings.every((booking) => booking.providerId === providerA.user.id)).toBe(true);

    const pB = await list(providerB.token);
    expect(pB.body.bookings.map((booking) => booking.id)).toEqual([bForCustomer1.id]);

    const all = await list(admin.token);
    expect(all.body.bookings).toHaveLength(3);
    expect(all.body.bookings.map((booking) => booking.id).sort((x, y) => x - y)).toEqual(
      [aForCustomer1.id, aForCustomer2.id, bForCustomer1.id].sort((x, y) => x - y)
    );
    expect(all.body.pagination.total).toBe(3);

    // Status filter: confirm one booking, then filter as admin.
    await patchStatus(providerA.token, aForCustomer1.id, 'confirmed').expect(200);
    const confirmed = await list(admin.token, { status: 'confirmed' });
    expect(confirmed.body.bookings.map((booking) => booking.id)).toEqual([aForCustomer1.id]);
    const pending = await list(admin.token, { status: 'pending' });
    expect(pending.body.bookings.map((booking) => booking.id)).toEqual([bForCustomer1.id, aForCustomer2.id]);

    // Date filters are inclusive and use startAt.
    const inHour = await list(admin.token, {
      from: `${dateString}T10:00:00.000Z`,
      to: `${dateString}T10:59:59.000Z`,
    });
    expect(inHour.body.bookings.map((booking) => booking.id)).toEqual([aForCustomer1.id, bForCustomer1.id]);

    const tomorrow = new Date(date.getTime() + DAY_MS).toISOString();
    const noResults = await list(admin.token, { from: tomorrow });
    expect(noResults.body.bookings).toEqual([]);
    expect(noResults.body.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });

    const page2 = await list(admin.token, { page: 2, limit: 2 });
    expect(page2.body.bookings).toHaveLength(1);
    expect(page2.body.bookings[0].id).toBe(aForCustomer2.id);
    expect(page2.body.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });

    // A customer cannot widen their scope with query parameters.
    const widened = await list(customer1.token, { status: 'pending' });
    expect(widened.body.bookings.every((booking) => booking.customerId === customer1.user.id)).toBe(true);

    for (const badQuery of [{ status: 'unknown' }, { limit: 101 }, { page: 0 }, { extra: 'x' }, { from: tomorrow, to: `${dateString}T10:00:00.000Z` }]) {
      const response = await list(admin.token, badQuery);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('GET /bookings/:id is limited to the owning customer, assigned provider and admin', async () => {
    const { provider, customer, admin, service } = await makeFixture();
    const otherCustomer = await registerUser({ role: 'customer' });
    const otherProvider = await registerUser({ role: 'provider' });
    const booking = await bookSuccessfully(customer.token, service.id, futureDateAt(3, 10, 0));
    const url = `/bookings/${booking.id}`;

    const owner = await request(app).get(url).set('Authorization', bearer(customer.token));
    expect(owner.status).toBe(200);
    expect(owner.body.booking.id).toBe(booking.id);
    expect(owner.body.booking.service.name).toBe(service.name);

    const assigned = await request(app).get(url).set('Authorization', bearer(provider.token));
    expect(assigned.status).toBe(200);

    const asAdmin = await request(app).get(url).set('Authorization', bearer(admin.token));
    expect(asAdmin.status).toBe(200);

    const otherC = await request(app).get(url).set('Authorization', bearer(otherCustomer.token));
    expect(otherC.status).toBe(403);
    expect(otherC.body.error.code).toBe('FORBIDDEN');

    const otherP = await request(app).get(url).set('Authorization', bearer(otherProvider.token));
    expect(otherP.status).toBe(403);

    const unauthenticated = await request(app).get(url);
    expect(unauthenticated.status).toBe(401);

    const missingAsCustomer = await request(app)
      .get('/bookings/999999')
      .set('Authorization', bearer(customer.token));
    expect(missingAsCustomer.status).toBe(404);
    expect(missingAsCustomer.body.error.code).toBe('BOOKING_NOT_FOUND');

    const invalidId = await request(app).get('/bookings/abc').set('Authorization', bearer(customer.token));
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rule 6: only the assigned provider (or an admin) can confirm or decline a booking', async () => {
    const { provider, customer, admin, service } = await makeFixture();
    const otherProvider = await registerUser({ role: 'provider' });
    const booking = await bookSuccessfully(customer.token, service.id, futureDateAt(3, 10, 0));

    const byOtherProvider = await patchStatus(otherProvider.token, booking.id, 'confirmed');
    expect(byOtherProvider.status).toBe(403);
    expect(byOtherProvider.body.error.code).toBe('FORBIDDEN');
    expect((await Booking.findByPk(booking.id)).status).toBe('pending');

    const byCustomer = await patchStatus(customer.token, booking.id, 'confirmed');
    expect(byCustomer.status).toBe(403);

    const byAssignedProvider = await patchStatus(provider.token, booking.id, 'confirmed');
    expect(byAssignedProvider.status).toBe(200);
    expect(byAssignedProvider.body.booking.status).toBe('confirmed');

    // Admin override works on bookings belonging to any provider.
    const adminBooking = await bookSuccessfully(customer.token, service.id, futureDateAt(3, 13, 0));
    const byAdmin = await patchStatus(admin.token, adminBooking.id, 'cancelled');
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.booking.status).toBe('cancelled');

    const unauthenticated = await request(app)
      .patch(`/bookings/${booking.id}/status`)
      .send({ status: 'completed' });
    expect(unauthenticated.status).toBe(401);
  });

  test('rule 7: only pending -> confirmed -> completed and pending/confirmed -> cancelled are allowed', async () => {
    const { provider, customer, service } = await makeFixture();
    const secondCustomer = await registerUser({ role: 'customer' });

    const first = await bookSuccessfully(customer.token, service.id, futureDateAt(4, 9, 0));
    const second = await bookSuccessfully(secondCustomer.token, service.id, futureDateAt(4, 12, 0));

    const skipConfirmed = await patchStatus(provider.token, first.id, 'completed');
    expect(skipConfirmed.status).toBe(409);
    expect(skipConfirmed.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(skipConfirmed.body.error.details).toEqual({
      from: 'pending',
      to: 'completed',
      allowedTransitions: ['confirmed', 'cancelled'],
    });

    const samePending = await patchStatus(provider.token, first.id, 'pending');
    expect(samePending.status).toBe(409);
    expect(samePending.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const confirmed = await patchStatus(provider.token, first.id, 'confirmed');
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.booking.status).toBe('confirmed');

    for (const invalid of ['pending', 'confirmed']) {
      const response = await patchStatus(provider.token, first.id, invalid);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    }

    const completed = await patchStatus(provider.token, first.id, 'completed');
    expect(completed.status).toBe(200);
    expect(completed.body.booking.status).toBe('completed');

    for (const invalid of ['confirmed', 'cancelled', 'completed']) {
      const response = await patchStatus(provider.token, first.id, invalid);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    }

    const cancelCompleted = await cancelBooking(customer.token, first.id);
    expect(cancelCompleted.status).toBe(409);
    expect(cancelCompleted.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // pending -> cancelled is valid.
    const declined = await patchStatus(provider.token, second.id, 'cancelled');
    expect(declined.status).toBe(200);
    expect(declined.body.booking.status).toBe('cancelled');

    for (const invalid of ['confirmed', 'completed', 'cancelled', 'pending']) {
      const response = await patchStatus(provider.token, second.id, invalid);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    }

    const cancelDeclined = await cancelBooking(secondCustomer.token, second.id);
    expect(cancelDeclined.status).toBe(409);
    expect(cancelDeclined.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Bad target values and unknown fields are validation errors (400).
    const badTarget = await patchStatus(provider.token, second.id, 'done');
    expect(badTarget.status).toBe(400);
    expect(badTarget.body.error.code).toBe('VALIDATION_ERROR');

    const unknownField = await request(app)
      .patch(`/bookings/${second.id}/status`)
      .set('Authorization', bearer(provider.token))
      .send({ status: 'confirmed', note: 'extra' });
    expect(unknownField.status).toBe(400);

    const missing = await patchStatus(provider.token, 999999, 'confirmed');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('BOOKING_NOT_FOUND');
  });

  test('rule 5: customers cancel only their own bookings and only with at least 2 hours notice', async () => {
    const { provider, customer, admin, service } = await makeFixture();
    const otherCustomer = await registerUser({ role: 'customer' });

    // Far-future pending booking: owner can cancel, then it is final.
    const pending = await bookSuccessfully(customer.token, service.id, futureDateAt(5, 10, 0));

    const byOtherCustomer = await cancelBooking(otherCustomer.token, pending.id);
    expect(byOtherCustomer.status).toBe(403);
    expect(byOtherCustomer.body.error.code).toBe('FORBIDDEN');

    const byProvider = await cancelBooking(provider.token, pending.id);
    expect(byProvider.status).toBe(403);

    const cancelledByOwner = await cancelBooking(customer.token, pending.id);
    expect(cancelledByOwner.status).toBe(200);
    expect(cancelledByOwner.body.booking.status).toBe('cancelled');

    const cancelledTwice = await cancelBooking(customer.token, pending.id);
    expect(cancelledTwice.status).toBe(409);
    expect(cancelledTwice.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // A confirmed booking can still be cancelled by its owner.
    const confirmedBooking = await bookSuccessfully(customer.token, service.id, futureDateAt(5, 12, 0));
    await patchStatus(provider.token, confirmedBooking.id, 'confirmed').expect(200);
    const confirmedCancelled = await cancelBooking(customer.token, confirmedBooking.id);
    expect(confirmedCancelled.status).toBe(200);
    expect(confirmedCancelled.body.booking.status).toBe('cancelled');

    // Inside the two-hour window the customer is refused, and the booking stays pending.
    const nearStart = withinTwoHoursStart();
    const nearBooking = await bookSuccessfully(customer.token, service.id, nearStart);

    const tooLate = await cancelBooking(customer.token, nearBooking.id);
    expect(tooLate.status).toBe(400);
    expect(tooLate.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');
    expect((await Booking.findByPk(nearBooking.id)).status).toBe('pending');

    // Ownership is checked before the window: another customer still gets 403.
    const otherNear = await cancelBooking(otherCustomer.token, nearBooking.id);
    expect(otherNear.status).toBe(403);

    // Admin override is not restricted by the customer cancellation window.
    const adminOverride = await cancelBooking(admin.token, nearBooking.id);
    expect(adminOverride.status).toBe(200);
    expect(adminOverride.body.booking.status).toBe('cancelled');

    // Unknown booking -> 404.
    const missing = await cancelBooking(customer.token, 999999);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('BOOKING_NOT_FOUND');
  });
});
