const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const toInt = (val, fallback) => {
  const parsed = Number.parseInt(val, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const env = {
  PORT: toInt(process.env.PORT, 5000),
  NODE_ENV: process.env.NODE_ENV || 'development',

  MONGODB_URI: process.env.MONGODB_URI || '',

  REDIS_URL: process.env.REDIS_URL || '',
  REDIS_HOST: process.env.REDIS_HOST || '127.0.0.1',
  REDIS_PORT: toInt(process.env.REDIS_PORT, 6379),
  REDIS_PASSWORD: process.env.REDIS_PASSWORD || undefined,

  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
  TELEGRAM_BOT_ENABLED: process.env.TELEGRAM_BOT_ENABLED !== 'false',

  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1d',

  ADMIN_NAME: process.env.ADMIN_NAME || '',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',

  OPEN_METEO_BASE_URL:
    process.env.OPEN_METEO_BASE_URL || 'https://api.open-meteo.com/v1/forecast',
  WEATHER_API_TIMEOUT_MS: toInt(process.env.WEATHER_API_TIMEOUT_MS, 10000),
  WEATHER_CACHE_TTL_MINUTES: toInt(process.env.WEATHER_CACHE_TTL_MINUTES, 60),

  WEATHER_CHECK_INTERVAL_MINUTES: toInt(process.env.WEATHER_CHECK_INTERVAL_MINUTES, 60),
  MAX_FORECAST_AGE_HOURS: toInt(process.env.MAX_FORECAST_AGE_HOURS, 3),
  SPRAY_INTERVAL_DAYS: toInt(process.env.SPRAY_INTERVAL_DAYS, 40),
  SPRAY_LOOKAHEAD_DAYS: toInt(process.env.SPRAY_LOOKAHEAD_DAYS, 7),
  DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: toInt(
    process.env.DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS,
    3
  ),
  NO_WINDOW_REMINDER_INTERVAL_DAYS: toInt(
    process.env.NO_WINDOW_REMINDER_INTERVAL_DAYS,
    3
  ),

  TIMEZONE: process.env.TIMEZONE || 'Asia/Kolkata',
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
  WORKER_HEALTH_PORT: toInt(process.env.WORKER_HEALTH_PORT, 5001)
};

function validateEnv(requiredKeys = []) {
  const missing = requiredKeys.filter((key) => {
    const val = env[key];
    return val === undefined || val === null || String(val).trim() === '';
  });

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. Check your .env file against .env.example.`
    );
  }
}

module.exports = { env, validateEnv };
