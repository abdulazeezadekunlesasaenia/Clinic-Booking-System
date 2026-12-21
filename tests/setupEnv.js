const path = require('path');
const dotenv = require('dotenv');

// Load .env from the project root so TEST_DATABASE_URL can live next to the
// other local settings. Real environment variables always take precedence.
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

if (!process.env.TEST_DATABASE_URL) {
  throw new Error(
    'TEST_DATABASE_URL is required to run the tests. Add it to .env (see .env.example) or export it in your shell.'
  );
}

// The application reads DATABASE_URL. In tests it always points at the
// dedicated test database, never at the development or production database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DB_SSL = 'false';
process.env.DB_SSL_REJECT_UNAUTHORIZED = 'true';
process.env.JWT_SECRET = 'test-only-jwt-secret-0123456789abcdef0123456789abcdef';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_ROUNDS = '4';
process.env.CORS_ORIGIN = '*';
process.env.SEED_DEMO_DATA = 'false';
