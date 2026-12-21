const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const controller = require('../controllers/services.controller');
const { idParamSchema } = require('../validators/common.validators');
const {
  createServiceSchema,
  updateServiceSchema,
  listServicesQuerySchema,
} = require('../validators/services.validators');

const router = Router();

// Every /services route requires a logged-in user.
router.use(authenticate);

router.get('/', validate({ query: listServicesQuerySchema }), controller.list);
router.post(
  '/',
  authorize('admin', 'provider'),
  validate({ body: createServiceSchema }),
  controller.create
);
router.patch(
  '/:id',
  authorize('admin', 'provider'),
  validate({ params: idParamSchema, body: updateServiceSchema }),
  controller.update
);
router.delete(
  '/:id',
  authorize('admin', 'provider'),
  validate({ params: idParamSchema }),
  controller.remove
);

module.exports = router;
