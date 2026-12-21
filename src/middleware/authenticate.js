const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User } = require('../models');
const AppError = require('../utils/AppError');

/**
 * Verify the Bearer JWT and attach the current user to req.user.
 * The user is re-read from the database so deleted accounts and role changes
 * take effect immediately, and so req.user.role is always authoritative.
 */
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    const match = typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i) : null;

    if (!match || !match[1].trim()) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required. Provide a Bearer token.');
    }

    let payload;
    try {
      payload = jwt.verify(match[1].trim(), env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new AppError(401, 'TOKEN_EXPIRED', 'The access token has expired.');
      }
      throw new AppError(401, 'INVALID_TOKEN', 'The access token is invalid.');
    }

    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new AppError(401, 'INVALID_TOKEN', 'The access token is invalid.');
    }

    const user = await User.findByPk(userId, {
      attributes: ['id', 'name', 'email', 'role'],
    });

    if (!user) {
      throw new AppError(401, 'INVALID_TOKEN', 'The account for this token no longer exists.');
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };

    next();
  } catch (error) {
    next(error);
  }
}

module.exports = authenticate;
