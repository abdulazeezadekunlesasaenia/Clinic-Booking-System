const AppError = require('../utils/AppError');

/**
 * Role guard. Usage: router.post('/', authenticate, authorize('admin', 'provider'), handler)
 * Must run after authenticate.
 */
module.exports = function authorize(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.')
      );
    }

    return next();
  };
};
