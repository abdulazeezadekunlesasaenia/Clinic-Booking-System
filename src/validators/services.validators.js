const { z, paginationFields } = require('./common.validators');

const nameSchema = z
  .string({ required_error: 'name is required.', invalid_type_error: 'name must be a string.' })
  .trim()
  .min(1, 'name must not be empty.')
  .max(120, 'name must be at most 120 characters long.');

const durationSchema = z
  .number({ required_error: 'durationMinutes is required.', invalid_type_error: 'durationMinutes must be a number.' })
  .int('durationMinutes must be a whole number.')
  .min(1, 'durationMinutes must be at least 1.')
  .max(1440, 'durationMinutes must be at most 1440 (24 hours).');

const priceSchema = z
  .number({ required_error: 'price is required.', invalid_type_error: 'price must be a number.' })
  .finite('price must be a finite number.')
  .min(0, 'price cannot be negative.')
  .max(9999999.99, 'price must be at most 9999999.99.')
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: 'price can have at most 2 decimal places.',
  });

const createServiceSchema = z
  .object({
    name: nameSchema,
    durationMinutes: durationSchema,
    price: priceSchema,
    providerId: z
      .number({ invalid_type_error: 'providerId must be a positive integer.' })
      .int('providerId must be a positive integer.')
      .positive('providerId must be a positive integer.')
      .optional(),
  })
  .strict();

const updateServiceSchema = z
  .object({
    name: nameSchema.optional(),
    durationMinutes: durationSchema.optional(),
    price: priceSchema.optional(),
  })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one of name, durationMinutes or price must be provided.',
  });

const listServicesQuerySchema = z
  .object({
    page: paginationFields.page,
    limit: paginationFields.limit,
    providerId: z.coerce
      .number({ invalid_type_error: 'providerId must be a positive integer.' })
      .int('providerId must be a positive integer.')
      .positive('providerId must be a positive integer.')
      .optional(),
  })
  .strict();

module.exports = {
  createServiceSchema,
  updateServiceSchema,
  listServicesQuerySchema,
};
