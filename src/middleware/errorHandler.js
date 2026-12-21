const { ZodError } = require('zod');
const {
  UniqueConstraintError,
  ForeignKeyConstraintError,
  ValidationError,
} = require('sequelize');
const AppError = require('../utils/AppError');
const env = require('../config/env');
const { formatZodIssues } = require('./validate');

/**
 * Central error handler. Every error response has the same shape:
 *
 *   { "error": { "code": "STABLE_CODE", "message": "Human readable", "details": ... } }
 *
 * `details` is optional. Unexpected errors never leak stack traces or SQL.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let statusCode = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = 'An unexpected error occurred.';
  let details;

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error instanceof ZodError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed.';
    details = formatZodIssues(error);
  } else if (error instanceof UniqueConstraintError) {
    statusCode = 409;
    code = 'CONFLICT';
    message = 'A resource with the same unique value already exists.';
  } else if (error instanceof ForeignKeyConstraintError) {
    statusCode = 409;
    code = 'RESOURCE_IN_USE';
    message = 'The resource is referenced by other records and cannot be modified or deleted.';
  } else if (error instanceof ValidationError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed.';
    details = error.errors.map((item) => ({ path: item.path || 'request', message: item.message }));
  } else if (
    error.type === 'entity.parse.failed' ||
    (error instanceof SyntaxError && error.status === 400 && 'body' in error)
  ) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains invalid JSON.';
  } else if (error.type === 'entity.too.large') {
    statusCode = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large.';
  }

  if (statusCode >= 500) {
    console.error('Unhandled error:', error);
  }

  const body = { error: { code, message } };
  if (details !== undefined) {
    body.error.details = details;
  }

  // In non-production environments a 500 includes a short hint, never a stack.
  if (statusCode === 500 && env.NODE_ENV !== 'production' && error.message) {
    body.error.hint = error.message;
  }

  return res.status(statusCode).json(body);
}

module.exports = errorHandler;
