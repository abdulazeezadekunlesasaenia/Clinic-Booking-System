const { Router } = require('express');
const { sequelize } = require('../models');
const asyncHandler = require('../utils/asyncHandler');

const authRoutes = require('./auth.routes');
const servicesRoutes = require('./services.routes');
const providersRoutes = require('./providers.routes');
const bookingsRoutes = require('./bookings.routes');

const router = Router();

/** Liveness/readiness probe used by hosting platforms and Postman. */
router.get(
  '/health',
  asyncHandler(async (req, res) => {
    try {
      await sequelize.authenticate();
      res.status(200).json({
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database connection failed.',
        },
      });
    }
  })
);

router.use('/auth', authRoutes);
router.use('/services', servicesRoutes);
router.use('/providers', providersRoutes);
router.use('/bookings', bookingsRoutes);

module.exports = router;
