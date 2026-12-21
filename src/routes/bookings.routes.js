const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const controller = require('../controllers/bookings.controller');
const { idParamSchema } = require('../validators/common.validators');
const {
  createBookingSchema,
  listBookingsQuerySchema,
  updateBookingStatusSchema,
} = require('../validators/bookings.validators');

const router = Router();

router.use(authenticate);

router.post(
  '/',
  authorize('customer'),
  validate({ body: createBookingSchema }),
  controller.create
);
router.get('/', validate({ query: listBookingsQuerySchema }), controller.list);
router.get('/:id', validate({ params: idParamSchema }), controller.getOne);
router.patch(
  '/:id/status',
  authorize('provider', 'admin'),
  validate({ params: idParamSchema, body: updateBookingStatusSchema }),
  controller.updateStatus
);
router.delete(
  '/:id',
  authorize('customer', 'admin'),
  validate({ params: idParamSchema }),
  controller.cancel
);

module.exports = router;
