const { Router } = require('express');
const validate = require('../middleware/validate');
const controller = require('../controllers/auth.controller');
const { registerSchema, loginSchema } = require('../validators/auth.validators');

const router = Router();

// Public routes: no authentication middleware.
router.post('/register', validate({ body: registerSchema }), controller.register);
router.post('/login', validate({ body: loginSchema }), controller.login);

module.exports = router;
