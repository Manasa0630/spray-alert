/**
 * Configurable spray rules and weather thresholds for Spray Alert.
 *
 * IMPORTANT: These thresholds are provisional software assumptions, NOT
 * validated agricultural recommendations. Adjust them after consultation
 * with a qualified agricultural officer / Krishi Vigyan Kendra (KVK).
 */

module.exports = {
  SPRAY_INTERVAL_DAYS: 40,

  // Start looking for suitable dry windows this many days before the due date.
  LOOKAHEAD_DAYS: 7,

  // Send at most one DRY_WINDOW notification per farmer per spray cycle within this interval.
  DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3,

  // When a spray is near due or overdue and no dry window is forecast,
  // send a "due, no dry window yet" alert at most once every N days.
  NO_WINDOW_REMINDER_INTERVAL_DAYS: 3,

  // How long a "due, no dry window yet" alert remains valid before expiring.
  NO_WINDOW_ALERT_EXPIRY_HOURS: 24,

  WEATHER: {
    MAX_PRECIPITATION_PROBABILITY: 20, // %
    MAX_PRECIPITATION_MM: 0.2, // mm per hour
    MIN_CONSECUTIVE_DRY_HOURS: 6,
    // Forecasts fetched longer ago than this are treated as stale.
    MAX_FORECAST_AGE_HOURS: 3
  },

  DAYLIGHT: {
    START_HOUR: 6, // Inclusive (06:00)
    END_HOUR: 18 // Exclusive upper bound for hourly slots (last slot 17:00-18:00)
  },

  // Configurable monsoon eligibility period for coastal Karnataka.
  // Farmers who have "not sprayed yet this season" have their first spray due
  // on the monsoon preparation date (PREP_MONTH/PREP_DAY).
  MONSOON: {
    START_MONTH: 5, // May (allows 7-day lookahead before prep date)
    START_DAY: 18,
    PREP_MONTH: 5, // May 25 - first spray due date if not sprayed yet this season
    PREP_DAY: 25,
    END_MONTH: 9, // September 30
    END_DAY: 30
  },

  TIMEZONE: 'Asia/Kolkata',
  TIMEZONE_OFFSET_MINUTES: 330 // UTC+05:30 (IST has no DST)
};
