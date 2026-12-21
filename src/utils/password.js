const bcrypt = require('bcryptjs');
const env = require('../config/env');

/**
 * Hash a plain-text password with bcrypt. The work factor comes from
 * BCRYPT_ROUNDS so tests can run quickly while production stays strong.
 */
function hashPassword(password) {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}

/**
 * Compare a plain-text password with a stored bcrypt hash.
 */
function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

module.exports = { hashPassword, verifyPassword };
