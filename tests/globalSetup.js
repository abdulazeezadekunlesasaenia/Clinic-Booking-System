/**
 * Jest global setup: apply every migration to the dedicated test database.
 * Tests truncate tables between cases, so they always run against the schema
 * built by the migrations (no sequelize.sync()).
 */
module.exports = async () => {
  require('./setupEnv');

  const { sequelize } = require('../src/models');
  const { runMigrations } = require('../src/scripts/migrator');

  try {
    await runMigrations(sequelize, { silent: true });
  } finally {
    await sequelize.close();
  }
};
