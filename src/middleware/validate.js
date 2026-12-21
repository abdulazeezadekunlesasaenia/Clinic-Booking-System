const { ZodError } = require('zod');
const AppError = require('../utils/AppError');

function formatZodIssues(error) {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join('.') : 'request',
    message: issue.message,
  }));
}

/**
 * Validate selected request parts against Zod schemas.
 *
 * Validated values are stored on req.validated (instead of overwriting
 * req.query, which is a read-only getter in Express 5). Controllers only read
 * from req.validated, so raw client input never reaches the service layer.
 *
 * Usage: validate({ params: idParamSchema, query: listQuerySchema, body: createSchema })
 */
function validate(schemas = {}) {
  return function validationMiddleware(req, res, next) {
    try {
      const validated = {};

      for (const source of ['params', 'query', 'body']) {
        if (schemas[source]) {
          const rawValue = req[source] === undefined || req[source] === null ? {} : req[source];
          validated[source] = schemas[source].parse(rawValue);
        }
      }

      req.validated = validated;
      return next();
    } catch (error) {
      if (error instanceof ZodError) {
        return next(
          new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', formatZodIssues(error))
        );
      }
      return next(error);
    }
  };
}

module.exports = validate;
module.exports.formatZodIssues = formatZodIssues;
