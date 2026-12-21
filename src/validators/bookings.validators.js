const { z, paginationFields, isoDateTimeSchema } = require('./common.validators');

const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'completed'];

const createBookingSchema = z
  .object({
    serviceId: z
      .number({ required_error: 'serviceId is required.', invalid_type_error: 'serviceId must be a positive integer.' })
      .int('serviceId must be a positive integer.')
      .positive('serviceId must be a positive integer.'),
    startAt: isoDateTimeSchema,
  })
  .strict(
    'Only serviceId and startAt are accepted. endAt, status, customerId and providerId are set by the server.'
  );

const listBookingsQuerySchema = z
  .object({
    status: z
      .enum(BOOKING_STATUSES, {
        errorMap: () => ({ message: `status must be one of: ${BOOKING_STATUSES.join(', ')}.` }),
      })
      .optional(),
    from: isoDateTimeSchema.optional(),
    to: isoDateTimeSchema.optional(),
    page: paginationFields.page,
    limit: paginationFields.limit,
  })
  .strict()
  .refine((query) => !query.from || !query.to || new Date(query.from) <= new Date(query.to), {
    message: 'from must be earlier than or equal to to.',
    path: ['from'],
  });

const updateBookingStatusSchema = z
  .object({
    status: z.enum(BOOKING_STATUSES, {
      errorMap: () => ({ message: `status must be one of: ${BOOKING_STATUSES.join(', ')}.` }),
    }),
  })
  .strict();

module.exports = {
  BOOKING_STATUSES,
  createBookingSchema,
  listBookingsQuerySchema,
  updateBookingStatusSchema,
};
