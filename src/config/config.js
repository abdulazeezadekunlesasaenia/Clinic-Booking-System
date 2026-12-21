// Configuration consumed by sequelize-cli (`npx sequelize-cli db:migrate`).
// The application itself uses src/config/env.js and src/config/database.js.
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error('DATABASE_URL must be set before running Sequelize CLI commands.');
}

const useSsl = process.env.DB_SSL === 'true';
const rejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false';

const common = {
  url,
  dialect: 'postgres',
  timezone: '+00:00',
  logging: false,
  dialectOptions: {
    options: '-c timezone=UTC',
    ...(useSsl ? { ssl: { require: true, rejectUnauthorized } } : {}),
  },
};

module.exports = {
  development: common,
  test: common,
  production: common,
};
