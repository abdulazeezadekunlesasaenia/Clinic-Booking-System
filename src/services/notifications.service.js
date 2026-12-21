const env = require('../config/env');

/**
 * Optional extra: a mocked email notification.
 *
 * In a real system this would call an email provider. For this project the
 * "email" is written to the server log. It is skipped during tests to keep
 * test output clean, and it must never make a successful status change fail.
 */
function sendBookingConfirmedEmail(booking) {
  if (env.NODE_ENV === 'test') return;

  try {
    const recipient = booking.customer && booking.customer.email ? booking.customer.email : 'customer';
    const serviceName = booking.service ? booking.service.name : `service #${booking.serviceId}`;
    console.log(
      `[mock-email] to=${recipient} subject="Booking #${booking.id} confirmed" ` +
        `body="Your ${serviceName} appointment starts at ${booking.startAt} (UTC)."`
    );
  } catch (error) {
    console.warn('[mock-email] Failed to render confirmation email:', error.message);
  }
}

module.exports = { sendBookingConfirmedEmail };
