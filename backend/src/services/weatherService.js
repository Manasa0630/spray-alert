const axios = require('axios');
const { env } = require('../config/env');
const sprayRules = require('../config/sprayRules');
const logger = require('../utils/logger');

const DEFAULT_CACHE_GRID_PRECISION = 0.05; // ~5.5 km near coastal Karnataka latitude

class WeatherServiceError extends Error {
  constructor(message, { code = 'WEATHER_API_ERROR', statusCode = null, retryable = true } = {}) {
    super(message);
    this.name = 'WeatherServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

function roundToGrid(value, precision = DEFAULT_CACHE_GRID_PRECISION) {
  return Math.round(value / precision) * precision;
}

function buildCacheKey(latitude, longitude, precision = DEFAULT_CACHE_GRID_PRECISION) {
  const lat = roundToGrid(latitude, precision).toFixed(2);
  const lon = roundToGrid(longitude, precision).toFixed(2);
  return `spray-alert:forecast:${lat}:${lon}`;
}

function validateCoordinates(latitude, longitude) {
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new WeatherServiceError('Invalid latitude value.', {
      code: 'INVALID_COORDINATES',
      retryable: false
    });
  }
  if (
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new WeatherServiceError('Invalid longitude value.', {
      code: 'INVALID_COORDINATES',
      retryable: false
    });
  }
}

/**
 * Normalize an Open-Meteo response into the internal forecast shape.
 * Missing/invalid precipitation values remain null (never coerced to 0).
 */
function normalizeOpenMeteoResponse(data, { latitude, longitude, fetchedAt = new Date() }) {
  if (!data || typeof data !== 'object' || !data.hourly || typeof data.hourly !== 'object') {
    throw new WeatherServiceError('Malformed weather response: missing hourly object.', {
      code: 'INVALID_RESPONSE',
      retryable: true
    });
  }

  const { time, precipitation_probability: probArr, precipitation: mmArr } = data.hourly;

  if (!Array.isArray(time) || !Array.isArray(probArr) || !Array.isArray(mmArr)) {
    throw new WeatherServiceError(
      'Malformed weather response: hourly time, precipitation_probability, and precipitation must be arrays.',
      { code: 'INVALID_RESPONSE', retryable: true }
    );
  }

  if (time.length === 0) {
    throw new WeatherServiceError('Weather response contains no hourly entries.', {
      code: 'EMPTY_FORECAST',
      retryable: true
    });
  }

  if (time.length !== probArr.length || time.length !== mmArr.length) {
    throw new WeatherServiceError(
      'Malformed weather response: hourly arrays have mismatched lengths.',
      { code: 'INVALID_RESPONSE', retryable: true }
    );
  }

  const hourly = time.map((timestamp, i) => {
    const rawProb = probArr[i];
    const rawMm = mmArr[i];

    const precipitationProbability =
      typeof rawProb === 'number' && Number.isFinite(rawProb) && rawProb >= 0 && rawProb <= 100
        ? rawProb
        : null;

    const precipitationMm =
      typeof rawMm === 'number' && Number.isFinite(rawMm) && rawMm >= 0
        ? rawMm
        : null;

    return {
      time: typeof timestamp === 'string' ? timestamp : null,
      precipitationProbability,
      precipitationMm
    };
  });

  return {
    source: 'open-meteo',
    latitude: data.latitude ?? latitude,
    longitude: data.longitude ?? longitude,
    timezone: data.timezone || sprayRules.TIMEZONE,
    fetchedAt: fetchedAt instanceof Date ? fetchedAt.toISOString() : String(fetchedAt),
    hourly
  };
}

class InMemoryForecastCache {
  constructor() {
    this.store = new Map();
  }

  async get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key, value, ttlSeconds) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000
    });
  }

  clear() {
    this.store.clear();
  }
}

function createWeatherService({
  httpClient = axios,
  cache = null,
  baseUrl = env.OPEN_METEO_BASE_URL,
  timeoutMs = env.WEATHER_API_TIMEOUT_MS,
  cacheTtlMinutes = env.WEATHER_CACHE_TTL_MINUTES,
  maxForecastAgeHours = env.MAX_FORECAST_AGE_HOURS || sprayRules.WEATHER.MAX_FORECAST_AGE_HOURS,
  timezone = env.TIMEZONE || sprayRules.TIMEZONE,
  nowFn = () => new Date()
} = {}) {
  const fallbackCache = new InMemoryForecastCache();

  async function readCache(key) {
    try {
      if (cache && typeof cache.get === 'function') {
        const raw = await cache.get(key);
        if (raw) {
          return typeof raw === 'string' ? JSON.parse(raw) : raw;
        }
      }
    } catch (err) {
      logger.warn('Weather cache read failed; continuing without Redis cache', {
        key,
        error: err.message
      });
    }
    return fallbackCache.get(key);
  }

  async function writeCache(key, forecast) {
    const ttlSeconds = Math.max(60, cacheTtlMinutes * 60);
    const serialized = JSON.stringify(forecast);
    await fallbackCache.set(key, forecast, ttlSeconds);
    try {
      if (cache && typeof cache.set === 'function') {
        // Supports ioredis signature: set(key, value, 'EX', ttl)
        await cache.set(key, serialized, 'EX', ttlSeconds);
      }
    } catch (err) {
      logger.warn('Weather cache write failed; forecast kept in memory cache only', {
        key,
        error: err.message
      });
    }
  }

  function isForecastFresh(forecast, now = nowFn()) {
    if (!forecast || !forecast.fetchedAt) return false;
    const fetchedMs = new Date(forecast.fetchedAt).getTime();
    if (Number.isNaN(fetchedMs)) return false;
    const ageHours = (now.getTime() - fetchedMs) / (60 * 60 * 1000);
    return ageHours <= maxForecastAgeHours && ageHours >= -1;
  }

  async function fetchForecast(latitude, longitude, { bypassCache = false, forecastDays = 5 } = {}) {
    validateCoordinates(latitude, longitude);
    const cacheKey = buildCacheKey(latitude, longitude);
    const now = nowFn();

    if (!bypassCache) {
      const cached = await readCache(cacheKey);
      if (cached && isForecastFresh(cached, now)) {
        return {
          ...cached,
          cacheHit: true
        };
      }
    }

    let response;
    try {
      response = await httpClient.get(baseUrl, {
        params: {
          latitude: Number(latitude.toFixed(4)),
          longitude: Number(longitude.toFixed(4)),
          hourly: 'precipitation_probability,precipitation',
          timezone,
          forecast_days: forecastDays
        },
        timeout: timeoutMs
      });
    } catch (err) {
      if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) {
        throw new WeatherServiceError('Weather API request timed out.', {
          code: 'WEATHER_TIMEOUT',
          retryable: true
        });
      }
      const status = err.response ? err.response.status : null;
      if (status === 429) {
        throw new WeatherServiceError('Weather API rate limit exceeded.', {
          code: 'WEATHER_RATE_LIMITED',
          statusCode: 429,
          retryable: true
        });
      }
      if (status && status >= 400 && status < 500) {
        throw new WeatherServiceError(`Weather API rejected request (HTTP ${status}).`, {
          code: 'WEATHER_BAD_REQUEST',
          statusCode: status,
          retryable: false
        });
      }
      throw new WeatherServiceError(`Weather API request failed: ${err.message}`, {
        code: 'WEATHER_NETWORK_ERROR',
        statusCode: status,
        retryable: true
      });
    }

    const normalized = normalizeOpenMeteoResponse(response && response.data, {
      latitude,
      longitude,
      fetchedAt: now
    });

    await writeCache(cacheKey, normalized);

    return {
      ...normalized,
      cacheHit: false
    };
  }

  return {
    fetchForecast,
    clearMemoryCache: () => fallbackCache.clear()
  };
}

const defaultWeatherService = createWeatherService();

module.exports = {
  createWeatherService,
  fetchForecast: defaultWeatherService.fetchForecast,
  normalizeOpenMeteoResponse,
  buildCacheKey,
  roundToGrid,
  validateCoordinates,
  WeatherServiceError,
  InMemoryForecastCache
};
