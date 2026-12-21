const {
  app,
  request,
  sequelize,
  Booking,
  bearer,
  resetDatabase,
  registerUser,
  createService,
  makeFixture,
  futureDateAt,
  utcDateString,
  isoAt,
  book,
} = require('./helpers');

describe('Concurrency: two customers racing for the same provider time', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test('two simultaneous requests for the exact same slot produce one 201 and one 409', async () => {
    const { provider, service } = await makeFixture();
    const customerA = await registerUser({ role: 'customer', name: 'Racer A' });
    const customerB = await registerUser({ role: 'customer', name: 'Racer B' });
    const start = futureDateAt(4, 9, 0);

    // Fire both HTTP requests without awaiting the first one.
    const responses = await Promise.all([
      book(customerA.token, service.id, start),
      book(customerB.token, service.id, start),
    ]);

    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = responses.find((response) => response.status === 201);
    const loser = responses.find((response) => response.status === 409);

    expect(loser.body.error.code).toBe('BOOKING_CONFLICT');
    expect(winner.body.booking.status).toBe('pending');
    expect(winner.body.booking.startAt).toBe(start.toISOString());

    // Exactly one row exists for that provider and time.
    const stored = await Booking.findAll({ where: { providerId: provider.user.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe(winner.body.booking.id);
    expect([customerA.user.id, customerB.user.id]).toContain(stored[0].customerId);

    // The winning slot is no longer advertised as free.
    const date = utcDateString(start);
    const slotsResponse = await request(app)
      .get(`/providers/${provider.user.id}/slots`)
      .query({ date, serviceId: service.id })
      .set('Authorization', bearer(customerA.token));

    expect(slotsResponse.status).toBe(200);
    expect(slotsResponse.body.slots.some((slot) => slot.startAt === start.toISOString())).toBe(false);
  });

  test('simultaneous overlapping requests with different services still allow only one booking', async () => {
    const { provider, service } = await makeFixture();
    const customerA = await registerUser({ role: 'customer', name: 'Racer A' });
    const customerB = await registerUser({ role: 'customer', name: 'Racer B' });
    const fortyFiveMinuteService = await createService(provider.token, {
      name: 'Forty-Five Minute Consultation',
      durationMinutes: 45,
      price: 65,
    });
    const date = futureDateAt(5, 0, 0);

    // Three independent races at different hours. In each race the 60-minute
    // request starts on the hour and the 45-minute request starts 30 minutes
    // later, so the two intervals overlap without being identical.
    for (const hour of [9, 13, 17]) {
      const firstStart = isoAt(date, hour, 0);
      const secondStart = new Date(firstStart.getTime() + 30 * 60 * 1000);

      const responses = await Promise.all([
        book(customerA.token, service.id, firstStart),
        book(customerB.token, fortyFiveMinuteService.id, secondStart),
      ]);

      const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const loser = responses.find((response) => response.status === 409);
      expect(loser.body.error.code).toBe('BOOKING_CONFLICT');
    }

    // One winner per race, never two overlapping bookings.
    const stored = await Booking.findAll({ where: { providerId: provider.user.id } });
    expect(stored).toHaveLength(3);

    for (let i = 0; i < stored.length; i += 1) {
      for (let j = i + 1; j < stored.length; j += 1) {
        const a = stored[i];
        const b = stored[j];
        expect(a.startAt.getTime() < b.endAt.getTime() && a.endAt.getTime() > b.startAt.getTime()).toBe(false);
      }
    }
  });
});
