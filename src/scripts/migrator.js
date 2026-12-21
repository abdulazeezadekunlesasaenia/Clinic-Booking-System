const path = require('path');
const { Umzug, SequelizeStorage } = require('umzug');
const Sequelize = require('sequelize');

/**
 * Build an Umzug migrator over src/migrations. The same files work with
 * sequelize-cli (`npx sequelize-cli db:migrate`) and with this programmatic
 * runner; both use the shared "SequelizeMeta" table.
 */
function createUmzug(sequelize, { silent = false, logger = console } = {}) {
  const queryInterface = sequelize.getQueryInterface();

  return new Umzug({
    migrations: {
      glob: ['*.js', { cwd: path.resolve(__dirname, '../migrations') }],
      resolve: ({ name, path: migrationPath }) => {
        // eslint-disable-next-line global-require, import/no-dynamic-require
        const migration = require(migrationPath);
        return {
          name,
          up: async () => migration.up(queryInterface, Sequelize),
          down: async () => migration.down(queryInterface, Sequelize),
        };
      },
    },
    context: queryInterface,
    storage: new SequelizeStorage({ sequelize }),
    logger: silent ? undefined : logger,
  });
}

async function runMigrations(sequelize, options = {}) {
  return createUmzug(sequelize, options).up();
}

async function undoLastMigration(sequelize, options = {}) {
  return createUmzug(sequelize, options).down();
}

async function undoAllMigrations(sequelize, options = {}) {
  return createUmzug(sequelize, options).down({ to: 0 });
}

module.exports = {
  createUmzug,
  runMigrations,
  undoLastMigration,
  undoAllMigrations,
};
