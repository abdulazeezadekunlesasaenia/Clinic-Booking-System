/**
 * Idempotent seed script: `npm run db:seed`.
 *
 * Always creates the admin account from ADMIN_* env variables (if missing).
 * When SEED_DEMO_DATA=true it also creates a demo doctor, a demo patient,
 * two services and a weekday availability schedule for live demos/Postman.
 */
const env = require('../config/env');
const { sequelize, User, Service, Availability } = require('../models');
const { hashPassword } = require('../utils/password');

const DEMO_PROVIDER = {
  name: 'Dr. Ada Okafor',
  email: 'dr.ada@clinic.test',
  password: 'ProviderPass123!',
};

const DEMO_CUSTOMER = {
  name: 'Tunde Patient',
  email: 'patient@clinic.test',
  password: 'CustomerPass123!',
};

const DEMO_SERVICES = [
  { name: 'General Consultation', durationMinutes: 30, price: '50.00' },
  { name: 'Extended Health Screening', durationMinutes: 60, price: '90.00' },
];

function buildDemoAvailability() {
  const windows = [];
  for (let dayOfWeek = 1; dayOfWeek <= 5; dayOfWeek += 1) {
    windows.push({ dayOfWeek, startTime: '09:00', endTime: '12:00' });
    windows.push({ dayOfWeek, startTime: '13:00', endTime: '17:00' });
  }
  windows.push({ dayOfWeek: 6, startTime: '09:00', endTime: '13:00' });
  return windows;
}

async function seedAdmin() {
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const existing = await User.findOne({ where: { email } });

  if (existing) {
    if (existing.role !== 'admin') {
      console.warn(
        `[seed] ADMIN_EMAIL ${email} already belongs to a ${existing.role}; leaving it unchanged.`
      );
      return existing;
    }
    console.log(`[seed] Admin already exists: ${email}`);
    return existing;
  }

  const admin = await User.create({
    name: env.ADMIN_NAME,
    email,
    passwordHash: await hashPassword(env.ADMIN_PASSWORD),
    role: 'admin',
  });
  console.log(`[seed] Created admin account: ${email}`);
  return admin;
}

async function seedDemoData() {
  let provider = await User.findOne({ where: { email: DEMO_PROVIDER.email } });

  if (provider && provider.role !== 'provider') {
    console.warn(`[seed] ${DEMO_PROVIDER.email} exists but is not a provider. Skipping demo data.`);
    return;
  }

  if (!provider) {
    provider = await User.create({
      name: DEMO_PROVIDER.name,
      email: DEMO_PROVIDER.email,
      passwordHash: await hashPassword(DEMO_PROVIDER.password),
      role: 'provider',
    });

    await Service.bulkCreate(
      DEMO_SERVICES.map((service) => ({ ...service, providerId: provider.id }))
    );

    await Availability.bulkCreate(
      buildDemoAvailability().map((window) => ({ ...window, providerId: provider.id }))
    );

    console.log(
      `[seed] Created demo provider ${DEMO_PROVIDER.email} (password: ${DEMO_PROVIDER.password}) ` +
        'with 2 services and weekday availability.'
    );
  } else {
    console.log(`[seed] Demo provider already exists: ${DEMO_PROVIDER.email}`);
  }

  const customer = await User.findOne({ where: { email: DEMO_CUSTOMER.email } });
  if (!customer) {
    await User.create({
      name: DEMO_CUSTOMER.name,
      email: DEMO_CUSTOMER.email,
      passwordHash: await hashPassword(DEMO_CUSTOMER.password),
      role: 'customer',
    });
    console.log(
      `[seed] Created demo customer ${DEMO_CUSTOMER.email} (password: ${DEMO_CUSTOMER.password}).`
    );
  } else {
    console.log(`[seed] Demo customer already exists: ${DEMO_CUSTOMER.email}`);
  }
}

async function main() {
  await sequelize.authenticate();
  await seedAdmin();
  if (env.SEED_DEMO_DATA) {
    await seedDemoData();
  } else {
    console.log('[seed] SEED_DEMO_DATA is false; skipped demo accounts.');
  }
  console.log('[seed] Done.');
}

main()
  .then(async () => {
    await sequelize.close();
  })
  .catch(async (error) => {
    console.error('[seed] Failed:', error);
    try {
      await sequelize.close();
    } catch (_) {
      // Ignore close errors while handling the original failure.
    }
    process.exit(1);
  });
