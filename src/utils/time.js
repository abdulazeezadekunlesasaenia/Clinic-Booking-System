/**
 * UTC time helpers.
 *
 * Timezone assumption for the whole API:
 *   - Every timestamp is stored and returned in UTC.
 *   - Availability windows are interpreted on the UTC calendar.
 *   - dayOfWeek uses JavaScript's numbering: 0 = Sunday ... 6 = Saturday.
 *   - Times use 24-hour "HH:mm". An endTime of "24:00" means midnight at the
 *     end of that UTC day, which lets a provider publish a full-day window.
 */

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_HH_MM_REGEX = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const SLOT_STEP_MINUTES = 30;
const DEFAULT_SLOT_DURATION_MINUTES = 30;
const CANCELLATION_WINDOW_MINUTES = 120;
const MS_PER_MINUTE = 60 * 1000;

function isValidStartTime(value) {
  return typeof value === 'string' && HH_MM_REGEX.test(value);
}

function isValidEndTime(value) {
  return typeof value === 'string' && END_HH_MM_REGEX.test(value);
}

/** Convert "HH:mm" (including "24:00") to minutes after midnight. */
function timeToMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * PostgreSQL returns TIME columns as "HH:mm:ss". Public responses use "HH:mm".
 * "24:00:00" stays "24:00".
 */
function normalizeTime(value) {
  if (typeof value !== 'string') return value;
  return value.slice(0, 5);
}

/** Strict validation of a real calendar date in YYYY-MM-DD format. */
function isValidDateOnly(value) {
  if (typeof value !== 'string' || !DATE_ONLY_REGEX.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** The UTC calendar date (YYYY-MM-DD) of an instant. */
function toUtcDateString(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Combine a validated YYYY-MM-DD date and "HH:mm" UTC time into a Date.
 * "24:00" rolls over to 00:00 on the following UTC day.
 */
function combineUtcDateTime(dateString, timeString) {
  const [year, month, day] = dateString.split('-').map(Number);
  const [hours, minutes] = timeString.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hours, minutes, 0, 0));
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * MS_PER_MINUTE);
}

/** True when [aStart, aEnd) and [bStart, bEnd) overlap. Touching edges are fine. */
function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();
}

module.exports = {
  HH_MM_REGEX,
  END_HH_MM_REGEX,
  DATE_ONLY_REGEX,
  SLOT_STEP_MINUTES,
  DEFAULT_SLOT_DURATION_MINUTES,
  CANCELLATION_WINDOW_MINUTES,
  MS_PER_MINUTE,
  isValidStartTime,
  isValidEndTime,
  timeToMinutes,
  normalizeTime,
  isValidDateOnly,
  toUtcDateString,
  combineUtcDateTime,
  addMinutes,
  rangesOverlap,
};
