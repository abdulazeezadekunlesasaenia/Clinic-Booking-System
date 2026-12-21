const {
  app,
  request,
  sequelize,
  bearer,
  resetDatabase,
  registerUser,
  createService,
  makeFixture,
  putAvailability,
  futureDateAt,
  utcDateString,
  bookSuccessfully,
} = require('./helpers');

const hhmm = (isoString) => isoString.slice(11, 16);

describe('Availability and free slots', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('PUT /providers/:id/availability replaces the weekly schedule atomically and sorts it', async () => {
    const { provider, service } = await makeFixture();

    const windows = [
      { dayOfWeek: 1, startTime: '13:00', endTime: '17:00' },
      { dayOfWeek: 0, startTime: '00:00', endTime: '24:00' },
      { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
    ];

    const response = await putAvailability(provider.token, provider.user.id, windows);

    expect(response.status).toBe(200);
    expect(response.body.providerId).toBe(provider.user.id);
    expect(response.body.availability).toHaveLength(3);
    expect(
      response.body.availability.map((item) => [item.dayOfWeek, item.startTime, item.endTime])
    ).toEqual([
      [0, '00:00', '24:00'],
      [1, '09:00', '12:00'],
      [1, '13:00', '17:00'],
    ]);
    expect(response.body.availability[0]).toMatchObject({
      id: expect.any(Number),
      providerId: provider.user.id,
    });

    // The original 7 full-week windows were replaced, not appended to.
    const { Availability } = require('../src/models');
    expect(await Availability.count({ where: { providerId: provider.user.id } })).toBe(3);

    // Clearing the schedule is allowed and removes every window.
    const cleared = await putAvailability(provider.token, provider.user.id, []);
    expect(cleared.status).toBe(200);
    expect(cleared.body.availability).toEqual([]);

    const date = utcDateString(futureDateAt(3));
    const slots = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date, serviceId: service.id })
      .set('Authorization', bearer(provider.token));
    expect(slots.status).toBe(200);
    expect(slots.body.slots).toEqual([]);
  });

  test('admin can edit any provider schedule; other providers and customers are forbidden', async () => {
    const { provider, customer, admin } = await makeFixture();
    const otherProvider = await registerUser({ role: 'provider' });
    const windows = [{ dayOfWeek: 2, startTime: '09:00', endTime: '12:00' }];

    const byAdmin = await putAvailability(admin.token, provider.user.id, windows);
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.availability).toHaveLength(1);

    const byOtherProvider = await putAvailability(otherProvider.token, provider.user.id, windows);
    expect(byOtherProvider.status).toBe(403);
    expect(byOtherProvider.body.error.code).toBe('FORBIDDEN');

    const byCustomer = await putAvailability(customer.token, provider.user.id, windows);
    expect(byCustomer.status).toBe(403);

    const unknownProvider = await putAvailability(admin.token, 999999, windows);
    expect(unknownProvider.status).toBe(404);
    expect(unknownProvider.body.error.code).toBe('PROVIDER_NOT_FOUND');

    const notAProvider = await putAvailability(admin.token, customer.user.id, windows);
    expect(notAProvider.status).toBe(404);
    expect(notAProvider.body.error.code).toBe('PROVIDER_NOT_FOUND');
  });

  test.each([
    ['missing availability', {}],
    ['non-array availability', { availability: 'weekdays' }],
    ['dayOfWeek below range', { availability: [{ dayOfWeek: -1, startTime: '09:00', endTime: '12:00' }] }],
    ['dayOfWeek above range', { availability: [{ dayOfWeek: 7, startTime: '09:00', endTime: '12:00' }] }],
    ['non-integer dayOfWeek', { availability: [{ dayOfWeek: 1.5, startTime: '09:00', endTime: '12:00' }] }],
    ['unpadded startTime', { availability: [{ dayOfWeek: 1, startTime: '9:00', endTime: '12:00' }] }],
    ['invalid startTime', { availability: [{ dayOfWeek: 1, startTime: '25:00', endTime: '26:00' }] }],
    ['24:00 as startTime', { availability: [{ dayOfWeek: 1, startTime: '24:00', endTime: '24:00' }] }],
    ['invalid endTime', { availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '24:30' }] }],
    ['end equal to start', { availability: [{ dayOfWeek: 1, startTime: '12:00', endTime: '12:00' }] }],
    ['end before start', { availability: [{ dayOfWeek: 1, startTime: '12:00', endTime: '11:00' }] }],
    ['unknown window field', { availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00', label: 'morning' }] }],
    ['unknown body field', { availability: [], timezone: 'UTC' }],
  ])('PUT /providers/:id/availability rejects %s with 400', async (label, body) => {
    const { provider } = await makeFixture();

    const response = await request(app)
      .put(`/providers/${provider.user.id}/availability`)
      .set('Authorization', bearer(provider.token))
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);
  });

  test('overlapping windows are rejected while touching windows and a 24:00 end are accepted', async () => {
    const { provider } = await makeFixture();

    const overlapping = await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek: 2, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek: 2, startTime: '11:00', endTime: '13:00' },
    ]);
    expect(overlapping.status).toBe(400);
    expect(overlapping.body.error.code).toBe('OVERLAPPING_AVAILABILITY');
    expect(overlapping.body.error.details.dayOfWeek).toBe(2);

    // The failed request must not have wiped the existing schedule.
    const overlappingExact = await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek: 2, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek: 2, startTime: '09:00', endTime: '12:00' },
    ]);
    expect(overlappingExact.status).toBe(400);
    expect(overlappingExact.body.error.code).toBe('OVERLAPPING_AVAILABILITY');

    const touching = await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek: 2, startTime: '09:00', endTime: '12:00' },
      { dayOfWeek: 2, startTime: '12:00', endTime: '17:00' },
      { dayOfWeek: 3, startTime: '00:00', endTime: '24:00' },
    ]);
    expect(touching.status).toBe(200);
    expect(touching.body.availability.map((item) => [item.dayOfWeek, item.startTime, item.endTime])).toEqual([
      [2, '09:00', '12:00'],
      [2, '12:00', '17:00'],
      [3, '00:00', '24:00'],
    ]);
  });

  test('GET /providers/:id/slots generates 30-minute candidate starts inside each window', async () => {
    const { provider, customer, service } = await makeFixture();
    const date = futureDateAt(3, 0, 0);
    const dateString = utcDateString(date);
    const dayOfWeek = date.getUTCDay();

    await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek, startTime: '09:00', endTime: '10:30' },
      { dayOfWeek, startTime: '13:00', endTime: '14:00' },
    ]);

    const response = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString, serviceId: service.id })
      .set('Authorization', bearer(customer.token));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      providerId: provider.user.id,
      date: dateString,
      timezone: 'UTC',
      serviceId: service.id,
      durationMinutes: 60,
    });

    // With a 60-minute service in 09:00-10:30, starts are 09:00 and 09:30.
    // 13:00-14:00 yields only 13:00. 10:00 does not fit before 10:30.
    expect(response.body.slots.map((slot) => hhmm(slot.startAt))).toEqual(['09:00', '09:30', '13:00']);
    for (const slot of response.body.slots) {
      expect(new Date(slot.endAt).getTime() - new Date(slot.startAt).getTime()).toBe(60 * 60 * 1000);
      expect(slot.startAt).toBe(`${dateString}T${hhmm(slot.startAt)}:00.000Z`);
    }
  });

  test('serviceId controls slot duration; without it slots default to 30 minutes', async () => {
    const { provider, customer, service } = await makeFixture();
    const otherProvider = await registerUser({ role: 'provider' });
    const ninetyMinuteService = await createService(provider.token, {
      name: 'Long Assessment',
      durationMinutes: 90,
      price: 130,
    });
    const foreignService = await createService(otherProvider.token, { name: 'Foreign Service' });

    const date = futureDateAt(4, 0, 0);
    const dateString = utcDateString(date);
    const dayOfWeek = date.getUTCDay();
    await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek, startTime: '09:00', endTime: '11:00' },
    ]);

    const defaultSlots = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString })
      .set('Authorization', bearer(customer.token));

    expect(defaultSlots.status).toBe(200);
    expect(defaultSlots.body.serviceId).toBeNull();
    expect(defaultSlots.body.durationMinutes).toBe(30);
    expect(defaultSlots.body.slots.map((slot) => hhmm(slot.startAt))).toEqual([
      '09:00',
      '09:30',
      '10:00',
      '10:30',
    ]);

    const sixtyMinuteSlots = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString, serviceId: service.id })
      .set('Authorization', bearer(customer.token));

    expect(sixtyMinuteSlots.body.durationMinutes).toBe(60);
    expect(sixtyMinuteSlots.body.slots.map((slot) => [hhmm(slot.startAt), hhmm(slot.endAt)])).toEqual([
      ['09:00', '10:00'],
      ['09:30', '10:30'],
      ['10:00', '11:00'],
    ]);

    const ninetyMinuteSlots = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString, serviceId: ninetyMinuteService.id })
      .set('Authorization', bearer(customer.token));

    expect(ninetyMinuteSlots.body.durationMinutes).toBe(90);
    expect(ninetyMinuteSlots.body.slots.map((slot) => [hhmm(slot.startAt), hhmm(slot.endAt)])).toEqual([
      ['09:00', '10:30'],
      ['09:30', '11:00'],
    ]);

    const foreign = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString, serviceId: foreignService.id })
      .set('Authorization', bearer(customer.token));
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('GET slots returns only times that do not overlap active bookings (rule 8)', async () => {
    const { provider, customer, service } = await makeFixture();
    const secondCustomer = await registerUser({ role: 'customer' });
    const date = futureDateAt(3, 0, 0);
    const dateString = utcDateString(date);
    const dayOfWeek = date.getUTCDay();
    const startAt = (hour, minute = 0) => `${dateString}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;

    await putAvailability(provider.token, provider.user.id, [
      { dayOfWeek, startTime: '09:00', endTime: '12:00' },
    ]);

    const freeStarts = async () => {
      const response = await request(app)
        .get(`/providers/${provider.user.id}/slots`)
        .query({ date: dateString, serviceId: service.id })
        .set('Authorization', bearer(customer.token));
      expect(response.status).toBe(200);
      return response.body.slots.map((slot) => hhmm(slot.startAt));
    };

    expect(await freeStarts()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);

    // Book 10:00-11:00. It removes 09:30-10:30 and 10:30-11:30 candidates too
    // because those would overlap the booked interval.
    const tenOClock = await bookSuccessfully(customer.token, service.id, startAt(10));
    expect(await freeStarts()).toEqual(['09:00', '11:00']);

    // A booking touching 10:00 on the left is allowed and removes 09:00.
    const nineOClock = await bookSuccessfully(secondCustomer.token, service.id, startAt(9));
    expect(await freeStarts()).toEqual(['11:00']);

    // A confirmed booking still occupies the time (and can still be cancelled).
    await request(app)
      .patch(`/bookings/${tenOClock.id}/status`)
      .set('Authorization', bearer(provider.token))
      .send({ status: 'confirmed' })
      .expect(200);
    expect(await freeStarts()).toEqual(['11:00']);

    // Cancelling 09:00-10:00 frees its slot; cancelling the confirmed
    // 10:00-11:00 booking frees 10:00, 10:30 and 11:00 again.
    await request(app)
      .delete(`/bookings/${nineOClock.id}`)
      .set('Authorization', bearer(secondCustomer.token))
      .expect(200);
    expect(await freeStarts()).toEqual(['09:00', '11:00']);

    await request(app)
      .delete(`/bookings/${tenOClock.id}`)
      .set('Authorization', bearer(customer.token))
      .expect(200);
    expect(await freeStarts()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
  });

  test('slots for today never include times that have already started', async () => {
    const { provider, customer, service } = await makeFixture();
    const dateString = utcDateString(new Date());
    const before = Date.now();

    const response = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date: dateString, serviceId: service.id })
      .set('Authorization', bearer(customer.token));

    expect(response.status).toBe(200);
    for (const slot of response.body.slots) {
      expect(new Date(slot.startAt).getTime()).toBeGreaterThan(before);
      expect(slot.startAt > new Date(before).toISOString()).toBe(true);
    }
  });

  test('GET slots validates date/serviceId query parameters and provider ids', async () => {
    const { provider, customer, service } = await makeFixture();
    const date = utcDateString(futureDateAt(3));
    const url = `/providers/${provider.user.id}/slots`;

    const noDate = await request(app).get(url).set('Authorization', bearer(customer.token));
    expect(noDate.status).toBe(400);
    expect(noDate.body.error.code).toBe('VALIDATION_ERROR');

    for (const badDate of ['2026-2-3', '2026-02-30', 'tomorrow', '2026-13-01']) {
      const response = await request(app)
        .get(url)
        .query({ date: badDate })
        .set('Authorization', bearer(customer.token));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const extraQuery = await request(app)
      .get(url)
      .query({ date, unexpected: 'yes' })
      .set('Authorization', bearer(customer.token));
    expect(extraQuery.status).toBe(400);

    const badService = await request(app)
      .get(url)
      .query({ date, serviceId: 'abc' })
      .set('Authorization', bearer(customer.token));
    expect(badService.status).toBe(400);

    const zeroService = await request(app)
      .get(url)
      .query({ date, serviceId: 0 })
      .set('Authorization', bearer(customer.token));
    expect(zeroService.status).toBe(400);

    const badProviderId = await request(app)
      .get('/providers/abc/slots')
      .query({ date })
      .set('Authorization', bearer(customer.token));
    expect(badProviderId.status).toBe(400);

    const unknownProvider = await request(app)
      .get('/providers/999999/slots')
      .query({ date, serviceId: service.id })
      .set('Authorization', bearer(customer.token));
    expect(unknownProvider.status).toBe(404);
    expect(unknownProvider.body.error.code).toBe('PROVIDER_NOT_FOUND');

    const customerAsProvider = await request(app)
      .get(`/providers/${customer.user.id}/slots`)
      .query({ date })
      .set('Authorization', bearer(customer.token));
    expect(customerAsProvider.status).toBe(404);
    expect(customerAsProvider.body.error.code).toBe('PROVIDER_NOT_FOUND');

    const unauthenticated = await request(app).get(url).query({ date });
    expect(unauthenticated.status).toBe(401);
  });
});
