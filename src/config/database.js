const { Sequelize } = require('sequelize');
const env = require('./env');

// `options: '-c timezone=UTC'` makes every PostgreSQL session run in UTC, and
// Sequelize serialises JS Dates in UTC. Together they keep all stored timestamps
// and all date arithmetic unambiguously in UTC.
const dialectOptions = {
  options: '-c timezone=UTC',
  ...(env.DB_SSL
    ? {
        ssl: {
          require: true,
          rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
        },
      }
    : {}),
};

const sequelize = new Sequelize(env.DATABASE_URL, {
  dialect: 'postgres',
  timezone: '+00:00',
  dialectOptions,
  logging: env.NODE_ENV === 'development' && env.DB_LOGGING ? console.log : false,
  pool: {
    max: env.DB_POOL_MAX,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
  define: {
    timestamps: true,
  },
});

module.exports = sequelize;
