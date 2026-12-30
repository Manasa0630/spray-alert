const Alert = require('../models/Alert');
const { isAlertExpired } = require('../models/Alert');
const { AppError } = require('../middleware/errorMiddleware');

async function getAlerts(req, res, next) {
  try {
    const { page = 1, limit = 20, status, alertType, farmerId } = req.query;
    const filter = {};
    if (status) filter.deliveryStatus = status;
    if (alertType) filter.alertType = alertType;
    if (farmerId) filter.farmerId = farmerId;

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Alert.find(filter)
        .populate('farmerId', 'name telegramChatId preferredLanguage subscriptionStatus')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Alert.countDocuments(filter)
    ]);

    const now = new Date();
    const enriched = items.map((item) => ({
      ...item,
      isExpired: isAlertExpired(item, now)
    }));

    return res.json({
      success: true,
      data: enriched,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function getFailedAlerts(req, res, next) {
  try {
    const { page = 1, limit = 20 } = req.query;
    const filter = { deliveryStatus: 'FAILED' };
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Alert.find(filter)
        .populate('farmerId', 'name telegramChatId preferredLanguage subscriptionStatus')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Alert.countDocuments(filter)
    ]);

    const now = new Date();
    const enriched = items.map((item) => {
      const isExpired = isAlertExpired(item, now);
      return {
        ...item,
        isExpired,
        canRetry: Boolean(item.isRetryableFailure) && !isExpired
      };
    });

    return res.json({
      success: true,
      data: enriched,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function retryAlert(req, res, next) {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      throw new AppError('Alert not found', 404);
    }

    if (alert.deliveryStatus === 'SENT') {
      throw new AppError('Alert has already been sent.', 409);
    }

    if (alert.deliveryStatus === 'PROCESSING') {
      throw new AppError('Alert is currently being processed.', 409);
    }

    if (!alert.isRetryableFailure) {
      throw new AppError(
        'This alert failed permanently and cannot be retried.',
        400
      );
    }

    // Never send or retry an alert at or after its effective expiry (windowStart for DRY_WINDOW).
    const now = new Date();
    const expired =
      typeof alert.isExpired === 'function'
        ? alert.isExpired(now) || isAlertExpired(alert, now)
        : isAlertExpired(alert, now);
    if (expired) {
      alert.deliveryStatus = 'FAILED';
      alert.isRetryableFailure = false;
      alert.failureReason = 'Alert expired before retry.';
      await alert.save();
      throw new AppError('Alert has expired and cannot be retried.', 400);
    }

    // Lazy import to avoid eager Redis connection during app load/tests
    const { enqueueAlertDelivery } = require('../queues/alertQueue');

    alert.deliveryStatus = 'PENDING';
    alert.failureReason = null;
    await alert.save();

    await enqueueAlertDelivery(alert._id, { manualRetry: true });

    return res.json({
      success: true,
      message: 'Alert queued for retry.',
      data: alert
    });
  } catch (err) {
    return next(err);
  }
}

async function getAlertStats(req, res, next) {
  try {
    const [totalAlerts, sentAlerts, pendingAlerts, processingAlerts, failedAlerts] =
      await Promise.all([
        Alert.countDocuments({}),
        Alert.countDocuments({ deliveryStatus: 'SENT' }),
        Alert.countDocuments({ deliveryStatus: 'PENDING' }),
        Alert.countDocuments({ deliveryStatus: 'PROCESSING' }),
        Alert.countDocuments({ deliveryStatus: 'FAILED' })
      ]);

    return res.json({
      success: true,
      data: {
        totalAlerts,
        sentAlerts,
        pendingAlerts,
        processingAlerts,
        failedAlerts
      }
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAlerts,
  getFailedAlerts,
  retryAlert,
  getAlertStats
};
