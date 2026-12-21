const AppError = require('../utils/AppError');

function notFoundHandler(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.originalUrl} was not found.`));
}

module.exports = notFoundHandler;
