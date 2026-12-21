const asyncHandler = require('../utils/asyncHandler');
const availabilityService = require('../services/availability.service');

/** PUT /providers/:id/availability */
const replace = asyncHandler(async (req, res) => {
  const result = await availabilityService.replaceAvailability(
    req.user,
    req.validated.params.id,
    req.validated.body.availability
  );
  res.status(200).json(result);
});

/** GET /providers/:id/slots?date=YYYY-MM-DD&serviceId=... */
const slots = asyncHandler(async (req, res) => {
  const result = await availabilityService.getAvailableSlots(
    req.validated.params.id,
    req.validated.query
  );
  res.status(200).json(result);
});

module.exports = { replace, slots };
