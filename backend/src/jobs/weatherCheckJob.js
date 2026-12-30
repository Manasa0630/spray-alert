const farmerService = require('../services/farmerService');
const Alert = require('../models/Alert');
const { createWeatherService } = require('../services/weatherService');
const { evaluateSprayDecision, isWindowStillDry } = require('../rules/sprayRulesEngine');
const { createAlertRecord } = require('../services/notificationService');
const { enqueueAlertDelivery } = require('../queues/alertQueue');
const { env } = require('../config/env');
const logger = require('../utils/logger');

function getRuntimeRulesOverride() {
  return {
    SPRAY_INTERVAL_DAYS: env.SPRAY_INTERVAL_DAYS,
    LOOKAHEAD_DAYS: env.SPRAY_LOOKAHEAD_DAYS,
    DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: env.DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS,
    NO_WINDOW_REMINDER_INTERVAL_DAYS: env.NO_WINDOW_REMINDER_INTERVAL_DAYS,
    TIMEZONE: env.TIMEZONE,
    WEATHER: {
      MAX_FORECAST_AGE_HOURS: env.MAX_FORECAST_AGE_HOURS
    }
  };
}

/**
 * Checks previously SENT upcoming DRY_WINDOW alerts for the farmer's current cycle.
 * If a fresh valid forecast shows the earlier window is no longer dry, creates a
 * single corrective DRY_WINDOW_INVALIDATED alert without resetting the 3-day
 * DRY_WINDOW rate limit for unrelated windows.
 */
async function checkInvalidatedDryWindows({
  farmer,
  sprayCycle,
  forecast,
  now,
  rulesOverride,
  AlertModel = Alert,
  createAlert = createAlertRecord,
  enqueue = enqueueAlertDelivery
}) {
  const sentUpcoming = await AlertModel.find({
    farmerId: farmer._id,
    sprayCycle,
    alertType: 'DRY_WINDOW',
    deliveryStatus: 'SENT',
    'forecastWindow.end': { $gt: now }
  });

  let createdCount = 0;
  let suppressedCount = 0;

  for (const prevAlert of sentUpcoming) {
    const check = isWindowStillDry({
      windowStart: prevAlert.forecastWindow.start,
      windowEnd: prevAlert.forecastWindow.end,
      forecast,
      currentDate: now,
      rules: rulesOverride
    });

    if (!check.forecastValid || check.forecastStale || check.stillDry !== false) {
      continue;
    }

    const { alert, created } = await createAlert({
      farmer,
      decision: {
        alertType: 'DRY_WINDOW_INVALIDATED',
        sprayCycle,
        windowDate: prevAlert.windowDate,
        windowStart: prevAlert.forecastWindow.start,
        windowEnd: prevAlert.forecastWindow.end,
        consecutiveDryHours: prevAlert.forecastWindow.consecutiveDryHours || 0,
        expiresAt: prevAlert.forecastWindow.end
      },
      now,
      noWindowIntervalDays: rulesOverride.NO_WINDOW_REMINDER_INTERVAL_DAYS,
      dryWindowIntervalDays: rulesOverride.DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS
    });

    if (created && alert) {
      createdCount += 1;
      await enqueue(alert._id);
    } else {
      suppressedCount += 1;
    }
  }

  return { createdCount, suppressedCount };
}

/**
 * Checks weather forecasts for all eligible active farmers, runs the pure rules
 * engine, creates deduplicated Alert documents in MongoDB with expiry times,
 * and enqueues BullMQ delivery jobs.
 */
async function runWeatherCheckJob({
  weatherService = null,
  cacheClient = null,
  now = new Date(),
  enqueue = enqueueAlertDelivery
} = {}) {
  const activeWeatherService =
    weatherService || createWeatherService({ cache: cacheClient });
  const rulesOverride = getRuntimeRulesOverride();

  const farmers = await farmerService.getEligibleFarmersForWeatherCheck();
  const summary = {
    checkedAt: now.toISOString(),
    farmersChecked: 0,
    alertsCreated: 0,
    duplicatesSuppressed: 0,
    weatherErrors: 0,
    farmerErrors: 0
  };

  logger.info('Starting scheduled weather check', { eligibleFarmers: farmers.length });

  for (const farmer of farmers) {
    summary.farmersChecked += 1;
    try {
      let forecast;
      try {
        forecast = await activeWeatherService.fetchForecast(
          farmer.latitude,
          farmer.longitude
        );
      } catch (weatherErr) {
        summary.weatherErrors += 1;
        logger.error('Failed to fetch weather for farmer', {
          farmerId: String(farmer._id),
          error: weatherErr.message,
          code: weatherErr.code
        });
        continue;
      }

      farmer.lastWeatherCheckAt = now;
      await farmer.save();

      const decision = evaluateSprayDecision({
        lastConfirmedSprayDate: farmer.notSprayedThisSeason
          ? null
          : farmer.lastConfirmedSprayDate,
        currentDate: now,
        forecast,
        lastNoWindowAlertAt: farmer.lastNoWindowAlertAt,
        rules: rulesOverride
      });

      const correctiveOutcome = await checkInvalidatedDryWindows({
        farmer,
        sprayCycle: decision.sprayCycle,
        forecast,
        now,
        rulesOverride,
        enqueue
      });
      summary.alertsCreated += correctiveOutcome.createdCount;
      summary.duplicatesSuppressed += correctiveOutcome.suppressedCount;

      if (!decision.shouldNotify || !decision.alertType) {
        continue;
      }

      const { alert, created } = await createAlertRecord({
        farmer,
        decision,
        now,
        noWindowIntervalDays: rulesOverride.NO_WINDOW_REMINDER_INTERVAL_DAYS,
        dryWindowIntervalDays: rulesOverride.DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS
      });

      if (!created || !alert) {
        summary.duplicatesSuppressed += 1;
        continue;
      }

      summary.alertsCreated += 1;
      await enqueue(alert._id);
    } catch (err) {
      summary.farmerErrors += 1;
      logger.error('Error evaluating farmer during weather check', {
        farmerId: String(farmer._id),
        error: err.message
      });
    }
  }

  logger.info('Completed scheduled weather check', summary);
  return summary;
}

module.exports = {
  runWeatherCheckJob,
  checkInvalidatedDryWindows,
  getRuntimeRulesOverride
};
