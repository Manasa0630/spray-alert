const enTemplates = require('../templates/en');
const knTemplates = require('../templates/kn');
const Alert = require('../models/Alert');
const { isAlertExpired } = require('../models/Alert');
const DryWindowRateLimit = require('../models/DryWindowRateLimit');
const Farmer = require('../models/Farmer');
const sprayRules = require('../config/sprayRules');
const { MS_PER_DAY } = require('../utils/dateUtils');
const { buildAlertIdempotencyKey } = require('../utils/idempotency');
const { NotificationDeliveryError } = require('../notifications/notificationProvider');
const logger = require('../utils/logger');

const TEMPLATES = {
  en: enTemplates,
  kn: knTemplates
};

function renderAlertMessage({ alertType, language = 'en', decision }) {
  const tpl = TEMPLATES[language] || TEMPLATES.en;

  if (alertType === 'DRY_WINDOW') {
    return tpl.formatDryWindowAlert({
      windowStart: decision.windowStart,
      windowEnd: decision.windowEnd,
      consecutiveDryHours: decision.consecutiveDryHours,
      isDue: decision.sprayDue
    });
  }

  if (alertType === 'DRY_WINDOW_INVALIDATED') {
    return tpl.formatDryWindowInvalidatedAlert({
      windowStart: decision.windowStart,
      windowEnd: decision.windowEnd
    });
  }

  if (alertType === 'NO_DRY_WINDOW') {
    return tpl.formatNoDryWindowAlert({
      isDue: decision.sprayDue,
      nextDueDateKey: decision.nextDueDateKey,
      daysUntilDue: decision.daysUntilDue
    });
  }

  throw new Error(`Unsupported alert type: ${alertType}`);
}

/**
 * Atomically reserves a DRY_WINDOW notification slot for (farmerId, sprayCycle)
 * using a single-document MongoDB findOneAndUpdate guarded by a unique index.
 * Concurrent workers racing within dryWindowIntervalDays receive E11000 and are blocked.
 */
async function claimDryWindowSlot({
  farmerId,
  sprayCycle,
  windowDate,
  windowStart,
  windowEnd,
  now,
  dryWindowIntervalDays,
  ThrottleModel
}) {
  const intervalMs = Math.max(0, dryWindowIntervalDays) * MS_PER_DAY;
  const cutoff = new Date(now.getTime() - intervalMs);

  try {
    const previousDoc = await ThrottleModel.findOneAndUpdate(
      {
        farmerId,
        sprayCycle,
        $or: [
          { lastDryWindowAt: null },
          { lastDryWindowAt: { $lte: cutoff } }
        ]
      },
      {
        $set: {
          lastDryWindowAt: now,
          lastWindowDate: windowDate,
          lastWindowStart: windowStart || null,
          lastWindowEnd: windowEnd || null
        }
      },
      {
        upsert: true,
        returnDocument: 'before',
        setDefaultsOnInsert: true
      }
    );
    return { claimed: true, previousDoc };
  } catch (err) {
    if (err && err.code === 11000) {
      return { claimed: false, previousDoc: null };
    }
    throw err;
  }
}

async function rollbackDryWindowSlot({
  farmerId,
  sprayCycle,
  claimedAt,
  previousDoc,
  ThrottleModel
}) {
  try {
    if (!previousDoc) {
      if (typeof ThrottleModel.deleteOne === 'function') {
        await ThrottleModel.deleteOne({
          farmerId,
          sprayCycle,
          lastDryWindowAt: claimedAt
        });
      }
      return;
    }

    if (typeof ThrottleModel.updateOne === 'function') {
      await ThrottleModel.updateOne(
        {
          farmerId,
          sprayCycle,
          lastDryWindowAt: claimedAt
        },
        {
          $set: {
            lastDryWindowAt: previousDoc.lastDryWindowAt || null,
            lastWindowDate: previousDoc.lastWindowDate || null,
            lastWindowStart: previousDoc.lastWindowStart || null,
            lastWindowEnd: previousDoc.lastWindowEnd || null
          }
        }
      );
    }
  } catch (rollbackErr) {
    logger.error('Failed to rollback DRY_WINDOW rate-limit slot', {
      farmerId: String(farmerId),
      sprayCycle,
      error: rollbackErr.message
    });
  }
}

/**
 * Create a persisted Alert record protected by unique idempotency indexes and,
 * for DRY_WINDOW alerts, a DB-level rolling interval guard per farmer & sprayCycle.
 * Returns { alert, created, reason? } where created=false means a duplicate or rate limit blocked it.
 */
async function createAlertRecord({
  farmer,
  decision,
  now = new Date(),
  noWindowIntervalDays = sprayRules.NO_WINDOW_REMINDER_INTERVAL_DAYS,
  dryWindowIntervalDays = sprayRules.DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS,
  AlertModel = Alert,
  ThrottleModel = DryWindowRateLimit
}) {
  const language = farmer.preferredLanguage === 'en' ? 'en' : 'kn';
  const nowDate = now instanceof Date ? now : new Date(now);
  const idempotencyKey = buildAlertIdempotencyKey({
    farmerId: farmer._id,
    sprayCycle: decision.sprayCycle,
    alertType: decision.alertType,
    windowDate: decision.windowDate,
    referenceDate: nowDate,
    intervalDays: noWindowIntervalDays
  });

  const messageContent = renderAlertMessage({
    alertType: decision.alertType,
    language,
    decision
  });

  const isDryWindow = decision.alertType === 'DRY_WINDOW';
  const isInvalidated = decision.alertType === 'DRY_WINDOW_INVALIDATED';
  // DRY_WINDOW expires at windowStart; corrective DRY_WINDOW_INVALIDATED expires at windowEnd.
  const expiresAt =
    isDryWindow && decision.windowStart
      ? new Date(decision.windowStart)
      : isInvalidated && decision.windowEnd
        ? new Date(decision.windowEnd)
        : decision.expiresAt;

  if ((isDryWindow || isInvalidated) && expiresAt && nowDate.getTime() >= new Date(expiresAt).getTime()) {
    logger.warn('Skipping creation of already-expired dry-window alert', {
      farmerId: String(farmer._id),
      alertType: decision.alertType,
      windowStart: decision.windowStart
    });
    return { alert: null, created: false, reason: 'EXPIRED' };
  }

  let slotClaim = null;
  if (isDryWindow) {
    slotClaim = await claimDryWindowSlot({
      farmerId: farmer._id,
      sprayCycle: decision.sprayCycle,
      windowDate: decision.windowDate,
      windowStart: decision.windowStart,
      windowEnd: decision.windowEnd,
      now: nowDate,
      dryWindowIntervalDays,
      ThrottleModel
    });

    if (!slotClaim.claimed) {
      logger.info('DRY_WINDOW alert suppressed by DB-level interval limit', {
        farmerId: String(farmer._id),
        sprayCycle: decision.sprayCycle,
        windowDate: decision.windowDate,
        intervalDays: dryWindowIntervalDays
      });
      return { alert: null, created: false, reason: 'RATE_LIMITED' };
    }
  }

  try {
    const alert = await AlertModel.create({
      farmerId: farmer._id,
      alertType: decision.alertType,
      sprayCycle: decision.sprayCycle,
      windowDate: isDryWindow || isInvalidated ? decision.windowDate : null,
      forecastWindow: {
        start: decision.windowStart || null,
        end: decision.windowEnd || null,
        consecutiveDryHours: decision.consecutiveDryHours || 0
      },
      idempotencyKey,
      language,
      messageContent,
      deliveryStatus: 'PENDING',
      attempts: 0,
      expiresAt
    });
    return { alert, created: true };
  } catch (err) {
    if (slotClaim && slotClaim.claimed) {
      await rollbackDryWindowSlot({
        farmerId: farmer._id,
        sprayCycle: decision.sprayCycle,
        claimedAt: nowDate,
        previousDoc: slotClaim.previousDoc,
        ThrottleModel
      });
    }

    // Duplicate key error from idempotencyKey OR unique_dry_window_per_farmer_cycle_date index
    if (err && err.code === 11000) {
      logger.info('Duplicate alert suppressed by MongoDB unique index', {
        farmerId: String(farmer._id),
        alertType: decision.alertType,
        sprayCycle: decision.sprayCycle,
        windowDate: decision.windowDate
      });
      return { alert: null, created: false, reason: 'DUPLICATE' };
    }
    throw err;
  }
}

/**
 * Provider-independent delivery coordinator.
 * Enforces expiry check before sending, updates attempt count & status,
 * and distinguishes retryable vs permanent failures.
 */
function createNotificationService({
  provider,
  AlertModel = Alert,
  FarmerModel = Farmer,
  nowFn = () => new Date()
} = {}) {
  async function deliverAlert(alertId) {
    if (!provider) {
      throw new Error('Notification provider is not configured');
    }

    const alert = await AlertModel.findById(alertId);
    if (!alert) {
      return { status: 'NOT_FOUND', skipped: true };
    }

    if (alert.deliveryStatus === 'SENT') {
      return { status: 'ALREADY_SENT', skipped: true, alert };
    }

    const now = nowFn();
    // Never send or retry an alert at or after its effective expiry (windowStart for DRY_WINDOW).
    if (isAlertExpired(alert, now)) {
      alert.deliveryStatus = 'FAILED';
      alert.isRetryableFailure = false;
      alert.failureReason = 'Alert expired before delivery.';
      await alert.save();
      logger.warn('Alert expired before delivery; skipping send', {
        alertId: String(alert._id),
        expiresAt: alert.expiresAt,
        windowStart: alert.forecastWindow && alert.forecastWindow.start
      });
      return { status: 'EXPIRED', skipped: true, alert };
    }

    const farmer = await FarmerModel.findById(alert.farmerId);
    if (!farmer) {
      alert.deliveryStatus = 'FAILED';
      alert.isRetryableFailure = false;
      alert.failureReason = 'Farmer record not found.';
      await alert.save();
      return { status: 'FAILED_PERMANENT', skipped: true, alert };
    }

    if (farmer.subscriptionStatus === 'UNSUBSCRIBED') {
      alert.deliveryStatus = 'FAILED';
      alert.isRetryableFailure = false;
      alert.failureReason = 'Farmer unsubscribed before delivery.';
      await alert.save();
      return { status: 'UNSUBSCRIBED', skipped: true, alert };
    }

    alert.deliveryStatus = 'PROCESSING';
    alert.attempts += 1;
    await alert.save();

    try {
      const result = await provider.send(farmer.telegramChatId, alert.messageContent);
      alert.deliveryStatus = 'SENT';
      alert.sentAt = now;
      alert.failureReason = null;
      alert.isRetryableFailure = false;
      alert.providerMessageId = result && result.messageId ? result.messageId : null;
      await alert.save();

      if (alert.alertType === 'NO_DRY_WINDOW') {
        farmer.lastNoWindowAlertAt = now;
        await farmer.save();
      }

      logger.info('Alert delivered successfully', {
        alertId: String(alert._id),
        farmerId: String(farmer._id),
        provider: provider.name,
        alertType: alert.alertType
      });

      return { status: 'SENT', alert };
    } catch (err) {
      const isClassified = err instanceof NotificationDeliveryError;
      const retryable = isClassified ? err.retryable : true;

      alert.deliveryStatus = 'FAILED';
      alert.isRetryableFailure = retryable;
      alert.failureReason = err.message || 'Delivery failed';
      await alert.save();

      logger.error('Alert delivery failed', {
        alertId: String(alert._id),
        farmerId: String(farmer._id),
        attempt: alert.attempts,
        retryable,
        error: err.message
      });

      // Only throw retryable errors so BullMQ triggers exponential backoff.
      // Permanent errors are persisted as FAILED and acknowledged cleanly.
      if (retryable) {
        throw err;
      }

      return { status: 'FAILED_PERMANENT', alert, error: err };
    }
  }

  return { deliverAlert };
}

module.exports = {
  renderAlertMessage,
  createAlertRecord,
  claimDryWindowSlot,
  rollbackDryWindowSlot,
  createNotificationService,
  TEMPLATES
};
