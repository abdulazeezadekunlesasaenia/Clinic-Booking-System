const { z } = require('./common.validators');

const nameSchema = z
  .string({ required_error: 'name is required.', invalid_type_error: 'name must be a string.' })
  .trim()
  .min(2, 'name must be at least 2 characters long.')
  .max(100, 'name must be at most 100 characters long.');

const emailSchema = z
  .string({ required_error: 'email is required.', invalid_type_error: 'email must be a string.' })
  .trim()
  .toLowerCase()
  .email('A valid email address is required.')
  .max(254, 'email must be at most 254 characters long.');

const registerSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    password: z
      .string({ required_error: 'password is required.', invalid_type_error: 'password must be a string.' })
      .min(8, 'password must be at least 8 characters long.')
      .max(72, 'password must be at most 72 characters long.'),
    role: z
      .enum(['customer', 'provider'], {
        errorMap: () => ({
          message:
            "role must be either 'customer' or 'provider'. Admin accounts are created by the seed script.",
        }),
      })
      .default('customer'),
  })
  .strict();

const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ required_error: 'password is required.', invalid_type_error: 'password must be a string.' })
      .min(1, 'password is required.')
      .max(200, 'password is too long.'),
  })
  .strict();

module.exports = { registerSchema, loginSchema };
