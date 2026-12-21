const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const providersController = require('../controllers/providers.controller');
const availabilityController = require('../controllers/availability.controller');
const { idParamSchema } = require('../validators/common.validators');
const {
  putAvailabilitySchema,
  getSlotsQuerySchema,
  createProviderSchema,
  updateProviderSchema,
} = require('../validators/providers.validators');

const router = Router();

router.use(authenticate);

// Provider directory and admin-side provider management.
router.get('/', providersController.list);
router.post(
  '/',
  authorize('admin'),
  validate({ body: createProviderSchema }),
  providersController.create
);
router.patch(
  '/:id',
  authorize('admin'),
  validate({ params: idParamSchema, body: updateProviderSchema }),
  providersController.update
);
router.delete(
  '/:id',
  authorize('admin'),
  validate({ params: idParamSchema }),
  providersController.remove
);

// Weekly availability and free slots.
router.put(
  '/:id/availability',
  authorize('admin', 'provider'),
  validate({ params: idParamSchema, body: putAvailabilitySchema }),
  availabilityController.replace
);
router.get(
  '/:id/slots',
  validate({ params: idParamSchema, query: getSlotsQuerySchema }),
  availabilityController.slots
);

module.exports = router;
