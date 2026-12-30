/**
 * Spray Alert Rules Engine (pure domain logic).
 *
 * Strictly independent of Express, MongoDB, Redis, BullMQ, and Telegram.
 * Separates spray-due calculation from weather dry-window detection.
 *
 * All thresholds are configurable and provisional (not guaranteed agronomy).
 */

const defaultRules = require('../config/sprayRules');
const {
  MS_PER_HOUR,
  getLocalParts,
  toLocalDateKey,
  parseForecastTimestamp,
  makeLocalDate,
  diffCalendarDays,
  addLocalDays,
  isWithinSeasonWindow
} = require('../utils/dateUtils');

function mergeRules(overrides = {}) {
  return {
    ...defaultRules,
    ...overrides,
    WEATHER: {
      ...defaultRules.WEATHER,
      ...(overrides.WEATHER || {})
    },
    DAYLIGHT: {
      ...defaultRules.DAYLIGHT,
      ...(overrides.DAYLIGHT || {})
    },
    MONSOON: {
      ...defaultRules.MONSOON,
      ...(overrides.MONSOON || {})
    }
  };
}

/**
 * Evaluate whether spraying is due or within the pre-due lookahead window.
 * Supports "not sprayed yet this season" (lastConfirmedSprayDate = null/undefined),
 * in which case the first spray is due on the configured monsoon prep date.
 */
function evaluateSprayDue({
  lastConfirmedSprayDate = null,
  currentDate = new Date(),
  rules: ruleOverrides = {}
}) {
  const rules = mergeRules(ruleOverrides);
  const tz = rules.TIMEZONE;
  const offset = rules.TIMEZONE_OFFSET_MINUTES;
  const now = currentDate instanceof Date ? currentDate : new Date(currentDate);

  if (Number.isNaN(now.getTime())) {
    throw new Error('Invalid currentDate provided to evaluateSprayDue');
  }

  const nowParts = getLocalParts(now, tz);
  const inMonsoonPeriod = isWithinSeasonWindow(now, rules.MONSOON, tz);

  let nextDueDate;
  let sprayCycle;
  let notSprayedThisSeason = false;
  let daysSinceLastSpray = null;

  if (!lastConfirmedSprayDate) {
    notSprayedThisSeason = true;
    nextDueDate = makeLocalDate(
      nowParts.year,
      rules.MONSOON.PREP_MONTH,
      rules.MONSOON.PREP_DAY,
      0,
      0,
      offset
    );
    sprayCycle = `${nowParts.year}-pre-monsoon`;
  } else {
    const lastDate =
      lastConfirmedSprayDate instanceof Date
        ? lastConfirmedSprayDate
        : new Date(lastConfirmedSprayDate);

    if (Number.isNaN(lastDate.getTime())) {
      throw new Error(`Invalid lastConfirmedSprayDate: ${lastConfirmedSprayDate}`);
    }

    const lastDateKey = toLocalDateKey(lastDate, tz);
    const lastYear = getLocalParts(lastDate, tz).year;

    // If the last confirmed spray was in a previous calendar year, treat as
    // "not sprayed yet this season" so the current monsoon prep date governs.
    if (lastYear < nowParts.year) {
      notSprayedThisSeason = true;
      nextDueDate = makeLocalDate(
        nowParts.year,
        rules.MONSOON.PREP_MONTH,
        rules.MONSOON.PREP_DAY,
        0,
        0,
        offset
      );
      sprayCycle = `${nowParts.year}-pre-monsoon`;
    } else {
      daysSinceLastSpray = diffCalendarDays(now, lastDate, tz);
      nextDueDate = addLocalDays(lastDate, rules.SPRAY_INTERVAL_DAYS, tz, offset);
      sprayCycle = lastDateKey;
    }
  }

  const daysUntilDue = diffCalendarDays(nextDueDate, now, tz);
  const isDue = inMonsoonPeriod && daysUntilDue <= 0;
  const isInLookahead = inMonsoonPeriod && daysUntilDue <= rules.LOOKAHEAD_DAYS;

  const reasons = [];
  if (!inMonsoonPeriod) {
    reasons.push(
      `Current date (${nowParts.dateKey}) is outside the configured monsoon period.`
    );
  } else if (notSprayedThisSeason) {
    if (isDue) {
      reasons.push(
        `No spray confirmed yet this season; first spray due from monsoon prep date (${toLocalDateKey(nextDueDate, tz)}).`
      );
    } else if (isInLookahead) {
      reasons.push(
        `No spray confirmed yet this season; entering ${rules.LOOKAHEAD_DAYS}-day lookahead ahead of monsoon prep date (${toLocalDateKey(nextDueDate, tz)}).`
      );
    } else {
      reasons.push(
        `No spray confirmed yet this season; first spray due in ${daysUntilDue} days (${toLocalDateKey(nextDueDate, tz)}).`
      );
    }
  } else if (isDue) {
    reasons.push(
      `Spray is due (${daysSinceLastSpray} days since last confirmed spray; interval is ${rules.SPRAY_INTERVAL_DAYS} days).`
    );
  } else if (isInLookahead) {
    reasons.push(
      `Spray is approaching due date in ${daysUntilDue} day(s) (${toLocalDateKey(nextDueDate, tz)}); searching early within ${rules.LOOKAHEAD_DAYS}-day lookahead.`
    );
  } else {
    reasons.push(
      `Spray is not yet due (${daysSinceLastSpray} days elapsed; due in ${daysUntilDue} days on ${toLocalDateKey(nextDueDate, tz)}).`
    );
  }

  return {
    inMonsoonPeriod,
    notSprayedThisSeason,
    isDue,
    isInLookahead,
    daysSinceLastSpray,
    daysUntilDue,
    nextDueDate,
    nextDueDateKey: toLocalDateKey(nextDueDate, tz),
    sprayCycle,
    reasons
  };
}

/**
 * Validate and normalize an hourly weather forecast object.
 * Never treats missing/null precipitation values as zero.
 */
function validateForecast(forecast, currentDate, rules) {
  if (!forecast || typeof forecast !== 'object') {
    return { valid: false, stale: false, reason: 'Forecast data is missing.' };
  }

  const hourly = forecast.hourly;
  if (!Array.isArray(hourly) || hourly.length === 0) {
    return { valid: false, stale: false, reason: 'Hourly forecast data is missing or empty.' };
  }

  if (!forecast.fetchedAt) {
    return { valid: false, stale: true, reason: 'Forecast fetchedAt timestamp is missing.' };
  }

  const fetchedAt =
    forecast.fetchedAt instanceof Date ? forecast.fetchedAt : new Date(forecast.fetchedAt);
  if (Number.isNaN(fetchedAt.getTime())) {
    return { valid: false, stale: true, reason: 'Forecast fetchedAt timestamp is invalid.' };
  }

  const ageHours = (currentDate.getTime() - fetchedAt.getTime()) / MS_PER_HOUR;
  if (ageHours > rules.WEATHER.MAX_FORECAST_AGE_HOURS) {
    return {
      valid: false,
      stale: true,
      ageHours,
      reason: `Forecast data is stale (fetched ${ageHours.toFixed(1)} hours ago; max allowed is ${rules.WEATHER.MAX_FORECAST_AGE_HOURS} hours).`
    };
  }

  if (ageHours < -1) {
    return {
      valid: false,
      stale: false,
      ageHours,
      reason: 'Forecast fetchedAt timestamp is unexpectedly far in the future.'
    };
  }

  return { valid: true, stale: false, ageHours, fetchedAt };
}

/**
 * Inspect hourly forecast entries to find the earliest qualifying dry daylight window.
 *
 * Rules:
 * - Only future hourly slots (timestamp >= currentDate) are considered.
 * - Only daylight hours (START_HOUR <= hour < END_HOUR in Asia/Kolkata) qualify.
 * - Both precipitationProbability <= MAX_PRECIPITATION_PROBABILITY AND
 *   precipitationMm <= MAX_PRECIPITATION_MM must hold.
 * - Missing/null/NaN values invalidate that hour (never treated as zero).
 * - Requires MIN_CONSECUTIVE_DRY_HOURS strictly consecutive hours on the SAME local date
 *   (cannot stitch across midnight or across missing hourly slots).
 */
function findDryWindow({
  forecast,
  currentDate = new Date(),
  rules: ruleOverrides = {}
}) {
  const rules = mergeRules(ruleOverrides);
  const tz = rules.TIMEZONE;
  const offset = rules.TIMEZONE_OFFSET_MINUTES;
  const now = currentDate instanceof Date ? currentDate : new Date(currentDate);

  const validation = validateForecast(forecast, now, rules);
  if (!validation.valid) {
    return {
      suitableWindowFound: false,
      forecastValid: false,
      forecastStale: validation.stale,
      windowStart: null,
      windowEnd: null,
      windowDate: null,
      consecutiveDryHours: 0,
      maxConsecutiveDryHoursSeen: 0,
      invalidHourCount: 0,
      reasons: [validation.reason]
    };
  }

  const parsedSlots = [];
  let invalidHourCount = 0;

  for (const entry of forecast.hourly) {
    if (!entry || typeof entry !== 'object') {
      invalidHourCount += 1;
      continue;
    }

    const timestamp = parseForecastTimestamp(entry.time, offset);
    if (!timestamp) {
      invalidHourCount += 1;
      continue;
    }

    // Ignore past forecast hours
    if (timestamp.getTime() < now.getTime()) {
      continue;
    }

    const parts = getLocalParts(timestamp, tz);
    // Filter to daylight slots only
    if (parts.hour < rules.DAYLIGHT.START_HOUR || parts.hour >= rules.DAYLIGHT.END_HOUR) {
      continue;
    }

    const prob = entry.precipitationProbability;
    const mm = entry.precipitationMm;

    const probValid = typeof prob === 'number' && Number.isFinite(prob) && prob >= 0 && prob <= 100;
    const mmValid = typeof mm === 'number' && Number.isFinite(mm) && mm >= 0;

    if (!probValid || !mmValid) {
      invalidHourCount += 1;
      parsedSlots.push({
        timestamp,
        dateKey: parts.dateKey,
        hour: parts.hour,
        dry: false,
        invalid: true,
        reason: !probValid ? 'missing_prob' : 'missing_mm'
      });
      continue;
    }

    const dry =
      prob <= rules.WEATHER.MAX_PRECIPITATION_PROBABILITY &&
      mm <= rules.WEATHER.MAX_PRECIPITATION_MM;

    parsedSlots.push({
      timestamp,
      dateKey: parts.dateKey,
      hour: parts.hour,
      precipitationProbability: prob,
      precipitationMm: mm,
      dry,
      invalid: false,
      reason: dry
        ? 'ok'
        : prob > rules.WEATHER.MAX_PRECIPITATION_PROBABILITY
          ? 'prob_exceeded'
          : 'mm_exceeded'
    });
  }

  // Sort chronologically in case API output isn't strictly ordered
  parsedSlots.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  if (parsedSlots.length === 0) {
    return {
      suitableWindowFound: false,
      forecastValid: false,
      forecastStale: false,
      windowStart: null,
      windowEnd: null,
      windowDate: null,
      consecutiveDryHours: 0,
      maxConsecutiveDryHoursSeen: 0,
      invalidHourCount,
      reasons: ['No future daylight forecast hours available to evaluate.']
    };
  }

  const required = rules.WEATHER.MIN_CONSECUTIVE_DRY_HOURS;
  let run = [];
  let maxRunSeen = 0;
  let probExceededCount = 0;
  let mmExceededCount = 0;

  for (const slot of parsedSlots) {
    if (!slot.dry) {
      if (slot.reason === 'prob_exceeded') probExceededCount += 1;
      if (slot.reason === 'mm_exceeded') mmExceededCount += 1;
      run = [];
      continue;
    }

    if (run.length === 0) {
      run = [slot];
    } else {
      const prev = run[run.length - 1];
      const gapMs = slot.timestamp.getTime() - prev.timestamp.getTime();
      const sameDay = slot.dateKey === prev.dateKey;
      // Exactly 1 hour apart and same local calendar day prevents stitching across midnight or gaps
      if (sameDay && gapMs === MS_PER_HOUR) {
        run.push(slot);
      } else {
        run = [slot];
      }
    }

    if (run.length > maxRunSeen) {
      maxRunSeen = run.length;
    }

    if (run.length >= required) {
      const windowStart = run[0].timestamp;
      // End of the Nth 1-hour slot
      const windowEnd = new Date(run[required - 1].timestamp.getTime() + MS_PER_HOUR);
      const maxProb = Math.max(...run.map((s) => s.precipitationProbability));
      const maxMm = Math.max(...run.map((s) => s.precipitationMm));

      return {
        suitableWindowFound: true,
        forecastValid: true,
        forecastStale: false,
        windowStart,
        windowEnd,
        windowDate: run[0].dateKey,
        consecutiveDryHours: required,
        maxConsecutiveDryHoursSeen: maxRunSeen,
        maxPrecipitationProbability: maxProb,
        maxPrecipitationMm: maxMm,
        invalidHourCount,
        reasons: [
          `Found ${required} consecutive potentially dry daylight hours on ${run[0].dateKey} (rain probability <= ${rules.WEATHER.MAX_PRECIPITATION_PROBABILITY}%, predicted rainfall <= ${rules.WEATHER.MAX_PRECIPITATION_MM} mm/h). Forecasts are not guaranteed.`
        ]
      };
    }
  }

  // No qualifying window found; collect clear explanations.
  const reasons = [
    `No window of ${required} consecutive dry daylight hours found (longest consecutive run: ${maxRunSeen} hour(s)).`
  ];
  if (probExceededCount > 0) {
    reasons.push(
      `${probExceededCount} daylight hour(s) exceeded rain probability threshold (${rules.WEATHER.MAX_PRECIPITATION_PROBABILITY}%).`
    );
  }
  if (mmExceededCount > 0) {
    reasons.push(
      `${mmExceededCount} daylight hour(s) exceeded predicted rainfall threshold (${rules.WEATHER.MAX_PRECIPITATION_MM} mm/h).`
    );
  }
  if (invalidHourCount > 0) {
    reasons.push(
      `${invalidHourCount} forecast hour(s) had missing or invalid precipitation data and were not treated as dry.`
    );
  }

  return {
    suitableWindowFound: false,
    forecastValid: true,
    forecastStale: false,
    windowStart: null,
    windowEnd: null,
    windowDate: null,
    consecutiveDryHours: maxRunSeen,
    maxConsecutiveDryHoursSeen: maxRunSeen,
    invalidHourCount,
    reasons
  };
}

/**
 * Determine whether a "due, no dry window yet" reminder is eligible based on cooldown.
 */
function canSendNoWindowReminder(lastNoWindowAlertAt, currentDate, rules) {
  if (!lastNoWindowAlertAt) return true;
  const last =
    lastNoWindowAlertAt instanceof Date
      ? lastNoWindowAlertAt
      : new Date(lastNoWindowAlertAt);
  if (Number.isNaN(last.getTime())) return true;
  const hoursElapsed = (currentDate.getTime() - last.getTime()) / MS_PER_HOUR;
  const requiredHours = rules.NO_WINDOW_REMINDER_INTERVAL_DAYS * 24;
  return hoursElapsed >= requiredHours;
}

/**
 * Complete spray decision combining spray-due eligibility and dry-window detection.
 */
function evaluateSprayDecision({
  lastConfirmedSprayDate = null,
  currentDate = new Date(),
  forecast = null,
  lastNoWindowAlertAt = null,
  rules: ruleOverrides = {}
}) {
  const rules = mergeRules(ruleOverrides);
  const now = currentDate instanceof Date ? currentDate : new Date(currentDate);

  const dueResult = evaluateSprayDue({
    lastConfirmedSprayDate,
    currentDate: now,
    rules
  });

  const baseDecision = {
    sprayDue: dueResult.isDue,
    isInLookahead: dueResult.isInLookahead,
    inMonsoonPeriod: dueResult.inMonsoonPeriod,
    notSprayedThisSeason: dueResult.notSprayedThisSeason,
    sprayCycle: dueResult.sprayCycle,
    nextDueDate: dueResult.nextDueDate,
    nextDueDateKey: dueResult.nextDueDateKey,
    daysUntilDue: dueResult.daysUntilDue,
    daysSinceLastSpray: dueResult.daysSinceLastSpray,
    suitableWindowFound: false,
    windowStart: null,
    windowEnd: null,
    windowDate: null,
    consecutiveDryHours: 0,
    forecastValid: false,
    forecastStale: false,
    shouldNotify: false,
    alertType: null,
    expiresAt: null,
    reasons: [...dueResult.reasons]
  };

  // Outside monsoon or before 7-day lookahead: do not inspect windows or notify.
  if (!dueResult.inMonsoonPeriod || !dueResult.isInLookahead) {
    return baseDecision;
  }

  const windowResult = findDryWindow({
    forecast,
    currentDate: now,
    rules
  });

  const combinedReasons = [...dueResult.reasons, ...windowResult.reasons];

  if (windowResult.suitableWindowFound) {
    return {
      ...baseDecision,
      suitableWindowFound: true,
      windowStart: windowResult.windowStart,
      windowEnd: windowResult.windowEnd,
      windowDate: windowResult.windowDate,
      consecutiveDryHours: windowResult.consecutiveDryHours,
      maxPrecipitationProbability: windowResult.maxPrecipitationProbability,
      maxPrecipitationMm: windowResult.maxPrecipitationMm,
      forecastValid: true,
      forecastStale: false,
      shouldNotify: true,
      alertType: 'DRY_WINDOW',
      // Never send or retry a dry-window alert at or after the window starts.
      expiresAt: windowResult.windowStart,
      reasons: combinedReasons
    };
  }

  // Forecast missing or stale: never recommend spraying and do not send misleading no-window alert.
  if (!windowResult.forecastValid || windowResult.forecastStale) {
    return {
      ...baseDecision,
      suitableWindowFound: false,
      consecutiveDryHours: windowResult.consecutiveDryHours,
      forecastValid: windowResult.forecastValid,
      forecastStale: windowResult.forecastStale,
      shouldNotify: false,
      alertType: null,
      expiresAt: null,
      reasons: combinedReasons
    };
  }

  // Spray is near due or overdue and a valid fresh forecast shows NO dry window.
  const canRemind = canSendNoWindowReminder(lastNoWindowAlertAt, now, rules);
  if (canRemind) {
    return {
      ...baseDecision,
      suitableWindowFound: false,
      consecutiveDryHours: windowResult.consecutiveDryHours,
      forecastValid: true,
      forecastStale: false,
      shouldNotify: true,
      alertType: 'NO_DRY_WINDOW',
      expiresAt: new Date(now.getTime() + rules.NO_WINDOW_ALERT_EXPIRY_HOURS * MS_PER_HOUR),
      reasons: [
        ...combinedReasons,
        'Eligible for a "due, no dry window yet" advisory message.'
      ]
    };
  }

  return {
    ...baseDecision,
    suitableWindowFound: false,
    consecutiveDryHours: windowResult.consecutiveDryHours,
    forecastValid: true,
    forecastStale: false,
    shouldNotify: false,
    alertType: null,
    expiresAt: null,
    reasons: [
      ...combinedReasons,
      `No-window reminder suppressed by ${rules.NO_WINDOW_REMINDER_INTERVAL_DAYS}-day cooldown.`
    ]
  };
}

/**
 * Re-check a previously notified [windowStart, windowEnd) dry window against a fresh forecast.
 * Used to determine whether a corrective notification should inform the farmer that the
 * earlier window is no longer forecast to be dry.
 */
function isWindowStillDry({
  windowStart,
  windowEnd,
  forecast,
  currentDate = new Date(),
  rules: ruleOverrides = {}
}) {
  const rules = mergeRules(ruleOverrides);
  const offset = rules.TIMEZONE_OFFSET_MINUTES;
  const now = currentDate instanceof Date ? currentDate : new Date(currentDate);
  const startMs = new Date(windowStart).getTime();
  const endMs = new Date(windowEnd).getTime();

  const validation = validateForecast(forecast, now, rules);
  if (!validation.valid) {
    return {
      forecastValid: false,
      forecastStale: validation.stale,
      stillDry: null,
      reason: validation.reason
    };
  }

  const slotMap = new Map();
  for (const entry of forecast.hourly) {
    if (!entry || typeof entry !== 'object') continue;
    const ts = parseForecastTimestamp(entry.time, offset);
    if (!ts) continue;
    const ms = ts.getTime();
    if (ms >= startMs && ms < endMs) {
      slotMap.set(ms, entry);
    }
  }

  let rainRiskDetected = false;

  for (let ms = startMs; ms < endMs; ms += MS_PER_HOUR) {
    const entry = slotMap.get(ms);
    if (!entry) {
      return {
        forecastValid: true,
        forecastStale: false,
        stillDry: null,
        reason: 'Updated forecast is missing hourly entries for the previously notified window.'
      };
    }

    const prob = entry.precipitationProbability;
    const mm = entry.precipitationMm;
    const probValid = typeof prob === 'number' && Number.isFinite(prob) && prob >= 0 && prob <= 100;
    const mmValid = typeof mm === 'number' && Number.isFinite(mm) && mm >= 0;

    if (!probValid || !mmValid) {
      return {
        forecastValid: true,
        forecastStale: false,
        stillDry: null,
        reason: 'Updated forecast has missing precipitation data for the previously notified window.'
      };
    }

    if (
      prob > rules.WEATHER.MAX_PRECIPITATION_PROBABILITY ||
      mm > rules.WEATHER.MAX_PRECIPITATION_MM
    ) {
      rainRiskDetected = true;
    }
  }

  if (rainRiskDetected) {
    return {
      forecastValid: true,
      forecastStale: false,
      stillDry: false,
      reason: 'Updated forecast indicates rain risk during the previously notified dry window.'
    };
  }

  return {
    forecastValid: true,
    forecastStale: false,
    stillDry: true,
    reason: 'Previously notified window remains forecast to be dry.'
  };
}

module.exports = {
  evaluateSprayDue,
  findDryWindow,
  evaluateSprayDecision,
  isWindowStillDry,
  canSendNoWindowReminder,
  validateForecast,
  mergeRules
};
