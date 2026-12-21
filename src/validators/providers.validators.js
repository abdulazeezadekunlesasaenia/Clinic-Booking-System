const { z } = require('./common.validators');
const { timeToMinutes, isValidStartTime, isValidEndTime, isValidDateOnly } = require('../utils/time');

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

const availabilityWindowSchema = z
  .object({
    dayOfWeek: z
      .number({ required_error: 'dayOfWeek is required.', invalid_type_error: 'dayOfWeek must be a number.' })
      .int('dayOfWeek must be a whole number.')
      .min(0, 'dayOfWeek must be between 0 (Sunday) and 6 (Saturday).')
      .max(6, 'dayOfWeek must be between 0 (Sunday) and 6 (Saturday).'),
    startTime: z
      .string({ required_error: 'startTime is required.', invalid_type_error: 'startTime must be a string.' })
      .refine(isValidStartTime, 'startTime must use 24-hour HH:mm format between 00:00 and 23:59.'),
    endTime: z
      .string({ required_error: 'endTime is required.', invalid_type_error: 'endTime must be a string.' })
      .refine(isValidEndTime, 'endTime must use 24-hour HH:mm format (use 24:00 for midnight at the end of the day).'),
  })
  .strict()
  .refine((window) => timeToMinutes(window.endTime) > timeToMinutes(window.startTime), {
    message: 'endTime must be later than startTime.',
    path: ['endTime'],
  });

const putAvailabilitySchema = z
  .object({
    availability: z
      .array(availabilityWindowSchema, {
        required_error: 'availability is required.',
        invalid_type_error: 'availability must be an array of windows.',
      })
      .max(50, 'availability can contain at most 50 windows.'),
  })
  .strict();

const getSlotsQuerySchema = z
  .object({
    date: z
      .string({ required_error: 'date is required.', invalid_type_error: 'date must be a YYYY-MM-DD string.' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must use YYYY-MM-DD format.')
      .refine(isValidDateOnly, 'date must be a real calendar date.'),
    serviceId: z.coerce
      .number({ invalid_type_error: 'serviceId must be a positive integer.' })
      .int('serviceId must be a positive integer.')
      .positive('serviceId must be a positive integer.')
      .optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Admin provider management
// ---------------------------------------------------------------------------

const providerNameSchema = z
  .string({ required_error: 'name is required.', invalid_type_error: 'name must be a string.' })
  .trim()
  .min(2, 'name must be at least 2 characters long.')
  .max(100, 'name must be at most 100 characters long.');

const providerEmailSchema = z
  .string({ required_error: 'email is required.', invalid_type_error: 'email must be a string.' })
  .trim()
  .toLowerCase()
  .email('A valid email address is required.')
  .max(254, 'email must be at most 254 characters long.');

const providerPasswordSchema = z
  .string({ required_error: 'password is required.', invalid_type_error: 'password must be a string.' })
  .min(8, 'password must be at least 8 characters long.')
  .max(72, 'password must be at most 72 characters long.');

const createProviderSchema = z
  .object({
    name: providerNameSchema,
    email: providerEmailSchema,
    password: providerPasswordSchema,
  })
  .strict();

const updateProviderSchema = z
  .object({
    name: providerNameSchema.optional(),
    email: providerEmailSchema.optional(),
    password: providerPasswordSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one of name, email or password must be provided.',
  });

module.exports = {
  putAvailabilitySchema,
  getSlotsQuerySchema,
  createProviderSchema,
  updateProviderSchema,
};
