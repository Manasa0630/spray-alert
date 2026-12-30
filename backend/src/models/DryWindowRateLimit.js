const mongoose = require('mongoose');

/**
 * Per-(farmer, sprayCycle) rate-limit state enforcing at most one DRY_WINDOW
 * notification within the configurable DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS
 * rolling interval using atomic single-document MongoDB operations.
 *
 * Corrective DRY_WINDOW_INVALIDATED notifications never update this document,
 * so they cannot reset or bypass the normal DRY_WINDOW interval.
 */
const dryWindowRateLimitSchema = new mongoose.Schema(
  {
    farmerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Farmer',
      required: true
    },
    sprayCycle: {
      type: String,
      required: true,
      trim: true
    },
    lastDryWindowAt: {
      type: Date,
      default: null
    },
    lastWindowDate: {
      type: String,
      default: null,
      trim: true
    },
    lastWindowStart: {
      type: Date,
      default: null
    },
    lastWindowEnd: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

dryWindowRateLimitSchema.index(
  { farmerId: 1, sprayCycle: 1 },
  {
    unique: true,
    name: 'unique_dry_window_rate_limit_per_farmer_cycle'
  }
);

module.exports = mongoose.model('DryWindowRateLimit', dryWindowRateLimitSchema);
