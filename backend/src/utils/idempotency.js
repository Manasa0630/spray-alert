/**
 * Deterministic idempotency keys for deduplicating alerts across worker processes.
 * Format:
 * - DRY_WINDOW:             farmerId:sprayCycle:windowDate
 * - DRY_WINDOW_INVALIDATED: farmerId:sprayCycle:windowDate:invalidated
 * - NO_DRY_WINDOW:          farmerId:sprayCycle:no-window:dateBucket
 */

const { toLocalDateKey, DEFAULT_TIMEZONE } = require('./dateUtils');

function buildDryWindowIdempotencyKey({ farmerId, sprayCycle, windowDate }) {
  if (!farmerId || !sprayCycle || !windowDate) {
    throw new Error('farmerId, sprayCycle, and windowDate are required for DRY_WINDOW key');
  }
  return `${String(farmerId)}:${sprayCycle}:${windowDate}`;
}

function buildDryWindowInvalidatedIdempotencyKey({ farmerId, sprayCycle, windowDate }) {
  if (!farmerId || !sprayCycle || !windowDate) {
    throw new Error(
      'farmerId, sprayCycle, and windowDate are required for DRY_WINDOW_INVALIDATED key'
    );
  }
  return `${String(farmerId)}:${sprayCycle}:${windowDate}:invalidated`;
}

function buildNoWindowIdempotencyKey({
  farmerId,
  sprayCycle,
  referenceDate = new Date(),
  intervalDays = 3,
  timezone = DEFAULT_TIMEZONE
}) {
  if (!farmerId || !sprayCycle) {
    throw new Error('farmerId and sprayCycle are required for NO_DRY_WINDOW key');
  }
  const dateKey = toLocalDateKey(referenceDate, timezone);
  const [y, m, d] = dateKey.split('-').map(Number);
  const epochDay = Math.floor(Date.UTC(y, m - 1, d) / (24 * 60 * 60 * 1000));
  const bucket = Math.floor(epochDay / Math.max(1, intervalDays));
  return `${String(farmerId)}:${sprayCycle}:no-window:b${bucket}`;
}

function buildAlertIdempotencyKey({
  farmerId,
  sprayCycle,
  alertType,
  windowDate,
  referenceDate,
  intervalDays = 3,
  timezone = DEFAULT_TIMEZONE
}) {
  if (alertType === 'DRY_WINDOW') {
    return buildDryWindowIdempotencyKey({ farmerId, sprayCycle, windowDate });
  }
  if (alertType === 'DRY_WINDOW_INVALIDATED') {
    return buildDryWindowInvalidatedIdempotencyKey({ farmerId, sprayCycle, windowDate });
  }
  if (alertType === 'NO_DRY_WINDOW') {
    return buildNoWindowIdempotencyKey({
      farmerId,
      sprayCycle,
      referenceDate,
      intervalDays,
      timezone
    });
  }
  throw new Error(`Unsupported alertType for idempotency key: ${alertType}`);
}

module.exports = {
  buildDryWindowIdempotencyKey,
  buildDryWindowInvalidatedIdempotencyKey,
  buildNoWindowIdempotencyKey,
  buildAlertIdempotencyKey
};
