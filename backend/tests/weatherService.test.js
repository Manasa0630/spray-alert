const {
  createWeatherService,
  normalizeOpenMeteoResponse,
  buildCacheKey,
  WeatherServiceError
} = require('../src/services/weatherService');

describe('Weather Service', () => {
  const sampleApiResponse = {
    data: {
      latitude: 12.91,
      longitude: 74.86,
      timezone: 'Asia/Kolkata',
      hourly: {
        time: ['2026-07-15T06:00', '2026-07-15T07:00', '2026-07-15T08:00'],
        precipitation_probability: [10, null, 35],
        precipitation: [0.0, 0.2, undefined]
      }
    }
  };

  test('normalizes Open-Meteo response and preserves missing values as null', () => {
    const fetchedAt = new Date('2026-07-15T05:00:00+05:30');
    const normalized = normalizeOpenMeteoResponse(sampleApiResponse.data, {
      latitude: 12.9141,
      longitude: 74.856,
      fetchedAt
    });

    expect(normalized.timezone).toBe('Asia/Kolkata');
    expect(normalized.fetchedAt).toBe(fetchedAt.toISOString());
    expect(normalized.hourly).toEqual([
      { time: '2026-07-15T06:00', precipitationProbability: 10, precipitationMm: 0 },
      { time: '2026-07-15T07:00', precipitationProbability: null, precipitationMm: 0.2 },
      { time: '2026-07-15T08:00', precipitationProbability: 35, precipitationMm: null }
    ]);
  });

  test('rejects malformed responses missing arrays or with mismatched lengths', () => {
    expect(() =>
      normalizeOpenMeteoResponse({}, { latitude: 12.9, longitude: 74.8 })
    ).toThrow(WeatherServiceError);

    expect(() =>
      normalizeOpenMeteoResponse(
        {
          hourly: {
            time: ['2026-07-15T06:00', '2026-07-15T07:00'],
            precipitation_probability: [10],
            precipitation: [0, 0]
          }
        },
        { latitude: 12.9, longitude: 74.8 }
      )
    ).toThrow(/mismatched lengths/);
  });

  test('caches forecasts for nearby locations within the same grid cell', async () => {
    const httpClient = { get: jest.fn().mockResolvedValue(sampleApiResponse) };
    const service = createWeatherService({
      httpClient,
      cacheTtlMinutes: 60,
      nowFn: () => new Date('2026-07-15T05:00:00+05:30')
    });

    expect(buildCacheKey(12.914, 74.856)).toBe(buildCacheKey(12.918, 74.861));

    const first = await service.fetchForecast(12.914, 74.856);
    const second = await service.fetchForecast(12.918, 74.861);

    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(httpClient.get).toHaveBeenCalledTimes(1);
  });

  test('does not serve stale cached forecasts older than maxForecastAgeHours', async () => {
    let now = new Date('2026-07-15T05:00:00+05:30');
    const httpClient = { get: jest.fn().mockResolvedValue(sampleApiResponse) };
    const cacheMap = new Map();
    const fakeRedisCache = {
      get: jest.fn(async (k) => cacheMap.get(k) || null),
      set: jest.fn(async (k, v) => cacheMap.set(k, v))
    };

    const service = createWeatherService({
      httpClient,
      cache: fakeRedisCache,
      maxForecastAgeHours: 3,
      cacheTtlMinutes: 300,
      nowFn: () => now
    });

    await service.fetchForecast(12.91, 74.86);
    expect(httpClient.get).toHaveBeenCalledTimes(1);

    // Advance 4 hours -> cached forecast is now stale
    now = new Date('2026-07-15T09:00:00+05:30');
    const refreshed = await service.fetchForecast(12.91, 74.86);
    expect(refreshed.cacheHit).toBe(false);
    expect(httpClient.get).toHaveBeenCalledTimes(2);
  });

  test('maps timeouts and HTTP 429 rate limits to retryable WeatherServiceError', async () => {
    const timeoutClient = {
      get: jest.fn().mockRejectedValue(Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' }))
    };
    const timeoutService = createWeatherService({ httpClient: timeoutClient });
    await expect(timeoutService.fetchForecast(12.9, 74.8)).rejects.toMatchObject({
      code: 'WEATHER_TIMEOUT',
      retryable: true
    });

    const rateLimitClient = {
      get: jest.fn().mockRejectedValue({
        message: 'Too Many Requests',
        response: { status: 429 }
      })
    };
    const rlService = createWeatherService({ httpClient: rateLimitClient });
    await expect(rlService.fetchForecast(12.9, 74.8)).rejects.toMatchObject({
      code: 'WEATHER_RATE_LIMITED',
      retryable: true
    });
  });

  test('rejects invalid coordinates without calling the API', async () => {
    const httpClient = { get: jest.fn() };
    const service = createWeatherService({ httpClient });
    await expect(service.fetchForecast(120, 74.8)).rejects.toMatchObject({
      code: 'INVALID_COORDINATES',
      retryable: false
    });
    expect(httpClient.get).not.toHaveBeenCalled();
  });
});
