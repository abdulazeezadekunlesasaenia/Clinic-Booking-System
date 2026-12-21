const asyncHandler = require('../utils/asyncHandler');
const bookingsService = require('../services/bookings.service');

/** POST /bookings */
const create = asyncHandler(async (req, res) => {
  const booking = await bookingsService.createBooking(req.user, req.validated.body);
  res.status(201).json({ booking });
});

/** GET /bookings */
const list = asyncHandler(async (req, res) => {
  const result = await bookingsService.listBookings(req.user, req.validated.query);
  res.status(200).json(result);
});

/** GET /bookings/:id */
const getOne = asyncHandler(async (req, res) => {
  const booking = await bookingsService.getBookingById(req.user, req.validated.params.id);
  res.status(200).json({ booking });
});

/** PATCH /bookings/:id/status */
const updateStatus = asyncHandler(async (req, res) => {
  const booking = await bookingsService.updateBookingStatus(
    req.user,
    req.validated.params.id,
    req.validated.body.status
  );
  res.status(200).json({ booking });
});

/** DELETE /bookings/:id */
const cancel = asyncHandler(async (req, res) => {
  const booking = await bookingsService.cancelBooking(req.user, req.validated.params.id);
  res.status(200).json({ booking });
});

module.exports = { create, list, getOne, updateStatus, cancel };
