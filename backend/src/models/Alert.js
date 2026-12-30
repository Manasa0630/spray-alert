const mongoose = require('mongoose');

const ALERT_TYPES = ['DRY_WINDOW', 'NO_DRY_WINDOW', 'DRY_WINDOW_INVALIDATED'];
const DELIVERY_STATUSES = ['PENDING', 'PROCESSING', 'SENT', 'FAILED'];

const alertSchema = new mongoose.Schema(
  {
    farmerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Farmer',
      required: true,
      index: true
    },
    alertType: {
      type: String,
      enum: ALERT_TYPES,
      required: true,
      index: true
    },
    sprayCycle: {
      type: String,
      required: true,
      trim: true
    },
    // YYYY-MM-DD in Asia/Kolkata for DRY_WINDOW alerts (null for NO_DRY_WINDOW)
    windowDate: {
      type: String,
      default: null,
      trim: true
    },
    forecastWindow: {
      start: { type: Date, default: null },
      end: { type: Date, default: null },
      consecutiveDryHours: { type: Number, default: 0 }
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    language: {
      type: String,
      enum: ['en', 'kn'],
      required: true,
      default: 'en'
    },
    messageContent: {
      type: String,
      required: true
    },
    deliveryStatus: {
      type: String,
      enum: DELIVERY_STATUSES,
      default: 'PENDING',
      index: true
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0
    },
    maxAttempts: {
      type: Number,
      default: 3,
      min: 1
    },
    isRetryableFailure: {
      type: Boolean,
      default: true
    },
    // Mandatory expiry time: never send or retry after expiresAt.
    expiresAt: {
      type: Date,
      required: true,
      index: true
    },
    sentAt: {
      type: Date,
      default: null
    },
    failureReason: {
      type: String,
      default: null
    },
    providerMessageId: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Enforces at most one dry-window alert per farmer, spray cycle, and window date.
alertSchema.index(
  { farmerId: 1, sprayCycle: 1, windowDate: 1 },
  {
    unique: true,
    name: 'unique_dry_window_per_farmer_cycle_date',
    partialFilterExpression: { alertType: 'DRY_WINDOW' }
  }
);

alertSchema.index({ deliveryStatus: 1, createdAt: -1 });
alertSchema.index({ farmerId: 1, alertType: 1, sentAt: -1 });

function getEffectiveExpiry(alert) {
  if (!alert) return null;
  const candidates = [];
  if (alert.expiresAt) {
    candidates.push(new Date(alert.expiresAt).getTime());
  }
  if (
    alert.alertType === 'DRY_WINDOW' &&
    alert.forecastWindow &&
    alert.forecastWindow.start
  ) {
    candidates.push(new Date(alert.forecastWindow.start).getTime());
  }
  if (
    alert.alertType === 'DRY_WINDOW_INVALIDATED' &&
    alert.forecastWindow &&
    alert.forecastWindow.end
  ) {
    candidates.push(new Date(alert.forecastWindow.end).getTime());
  }
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

function isAlertExpired(alert, now = new Date()) {
  const effectiveExpiry = getEffectiveExpiry(alert);
  if (effectiveExpiry === null) return false;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return nowMs >= effectiveExpiry;
}

alertSchema.methods.isExpired = function isExpired(now = new Date()) {
  return isAlertExpired(this, now);
};

module.exports = mongoose.model('Alert', alertSchema);
module.exports.ALERT_TYPES = ALERT_TYPES;
module.exports.DELIVERY_STATUSES = DELIVERY_STATUSES;
module.exports.getEffectiveExpiry = getEffectiveExpiry;
module.exports.isAlertExpired = isAlertExpired;
