const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

// Load .env from the project root. Existing environment variables win, which
// is important on hosting platforms where config is injected by the platform.
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const booleanFromString = (defaultValue) =>
  z
    .enum(['true', 'false'])
    .default(defaultValue)
    .transform((value) => value === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().trim().default('*'),

    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required.')
      .refine((value) => /^postgres(ql)?:\/\//i.test(value), 'DATABASE_URL must be a postgres:// or postgresql:// URL.'),
    DB_SSL: booleanFromString('false'),
    DB_SSL_REJECT_UNAUTHORIZED: booleanFromString('true'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_LOGGING: booleanFromString('false'),

    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters long.'),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^\d+\s*(ms|s|m|h|d|w|y)?$/i, 'JWT_EXPIRES_IN must look like 15m, 12h or 7d.')
      .default('1d'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

    ADMIN_NAME: z.string().trim().min(1).max(100).default('Clinic Admin'),
    ADMIN_EMAIL: z.string().trim().toLowerCase().email().default('admin@clinic.test'),
    ADMIN_PASSWORD: z.string().min(8).max(72).default('change-me-now-123'),
    SEED_DEMO_DATA: booleanFromString('false'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 characters in production.',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Print a readable summary before crashing so misconfiguration is easy to fix.
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.') || 'env'}: ${issue.message}`);
  }
  throw new Error('Invalid environment configuration. Check your .env file against .env.example.');
}

module.exports = parsed.data;
