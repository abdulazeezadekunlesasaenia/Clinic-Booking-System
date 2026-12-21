const { z } = require('zod');

/** Positive integer route parameter coerced from the URL string. */
const idParamSchema = z
  .object({
    id: z.coerce
      .number({ invalid_type_error: 'id must be a positive integer.' })
      .int('id must be a positive integer.')
      .positive('id must be a positive integer.'),
  })
  .strict();

/** Reusable pagination query fields. */
const paginationFields = {
  page: z.coerce
    .number({ invalid_type_error: 'page must be a positive integer.' })
    .int('page must be a positive integer.')
    .min(1, 'page must be at least 1.')
    .default(1),
  limit: z.coerce
    .number({ invalid_type_error: 'limit must be a positive integer.' })
    .int('limit must be a positive integer.')
    .min(1, 'limit must be at least 1.')
    .max(100, 'limit must be at most 100.')
    .default(20),
};

/** ISO 8601 date-time with an explicit offset or Z, e.g. 2026-12-25T09:00:00.000Z. */
const isoDateTimeSchema = z
  .string({ required_error: 'A date-time string is required.', invalid_type_error: 'Must be an ISO 8601 date-time string.' })
  .datetime({
    offset: true,
    message: 'Must be an ISO 8601 date-time with an offset or Z (for example 2026-12-25T09:00:00.000Z).',
  });

function paginationMeta(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

module.exports = {
  z,
  idParamSchema,
  paginationFields,
  isoDateTimeSchema,
  paginationMeta,
};
