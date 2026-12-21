/**
 * Migration runner used by `npm run db:migrate` and its undo variants.
 *
 *   node src/scripts/migrate.js            apply all pending migrations
 *   node src/scripts/migrate.js --undo     revert the most recent migration
 *   node src/scripts/migrate.js --undo-all revert every migration
 */
const { sequelize } = require('../models');
const {
  createUmzug,
  runMigrations,
  undoLastMigration,
  undoAllMigrations,
} = require('./migrator');

async function main() {
  const args = process.argv.slice(2);
  const options = { logger: console };

  let executed;
  if (args.includes('--undo-all')) {
    executed = await undoAllMigrations(sequelize, options);
    console.log(`Reverted ${executed.length} migration(s).`);
  } else if (args.includes('--undo')) {
    executed = await undoLastMigration(sequelize, options);
    console.log(`Reverted ${executed.length} migration(s).`);
  } else {
    executed = await runMigrations(sequelize, options);
    console.log(
      executed.length === 0
        ? 'Database is already up to date.'
        : `Applied ${executed.length} migration(s).`
    );
  }
}

main()
  .then(async () => {
    await sequelize.close();
  })
  .catch(async (error) => {
    console.error('Migration failed:', error);
    try {
      await sequelize.close();
    } catch (_) {
      // Ignore close errors while handling the original failure.
    }
    process.exit(1);
  });
