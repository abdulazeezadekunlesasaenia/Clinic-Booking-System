/**
 * Wraps an async Express handler so rejected promises reach the error handler.
 * Express 5 already does this, but the explicit wrapper keeps the behaviour
 * obvious and makes controllers safe if the project is moved to Express 4.
 */
module.exports = function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
};
