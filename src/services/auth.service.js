const jwt = require('jsonwebtoken');
const { User } = require('../models');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { hashPassword, verifyPassword } = require('../utils/password');
const { serializeUser } = require('../utils/serializers');

const PUBLIC_REGISTRATION_ROLES = ['customer', 'provider'];

function signToken(user) {
  return jwt.sign({ role: user.role }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

/**
 * Register a customer or provider. Admin accounts cannot be self-registered;
 * they are created by the seed script (or by an existing admin via POST /providers).
 */
async function register(input) {
  if (!PUBLIC_REGISTRATION_ROLES.includes(input.role)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Public registration is limited to customers and providers.');
  }

  const email = input.email.trim().toLowerCase();

  const existing = await User.findOne({ where: { email }, attributes: ['id'] });
  if (existing) {
    throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
  }

  const passwordHash = await hashPassword(input.password);

  let user;
  try {
    user = await User.create({
      name: input.name.trim(),
      email,
      passwordHash,
      role: input.role,
    });
  } catch (error) {
    // Handles the race where two registrations with the same email arrive together.
    if (error.name === 'SequelizeUniqueConstraintError') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw error;
  }

  return { token: signToken(user), user: serializeUser(user) };
}

/**
 * Exchange email + password for a JWT. The same 401 response is returned for
 * an unknown email and a wrong password so accounts cannot be enumerated.
 */
async function login(input) {
  const email = input.email.trim().toLowerCase();
  const user = await User.findOne({ where: { email } });

  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const passwordMatches = await verifyPassword(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  return { token: signToken(user), user: serializeUser(user) };
}

module.exports = { register, login, signToken };
