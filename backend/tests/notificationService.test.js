const {
  renderAlertMessage,
  createAlertRecord,
  createNotificationService
} = require('../src/services/notificationService');
const { checkInvalidatedDryWindows } = require('../src/jobs/weatherCheckJob');
const { TelegramProvider } = require('../src/notifications/telegramProvider');
const { NotificationDeliveryError } = require('../src/notifications/notificationProvider');
const fixtures = require('./fixtures/weatherForecasts');

/**
 * In-memory atomic simulation of MongoDB Alert + DryWindowRateLimit unique indexes
 * for unit testing (NOT a substitute for tests/mongoConcurrency.integration.test.js).
 */
function createInMemoryStores() {
  const alerts = [];
  const throttles = new Map();
  let seq = 1;

  const AlertModel = {
    alerts,
    create: jest.fn(async (doc) => {
      if (alerts.some((a) => a.idempotencyKey === doc.idempotencyKey)) {
        throw Object.assign(new Error('E11000 duplicate idempotencyKey'), { code: 11000 });
      }
      if (
        doc.alertType === 'DRY_WINDOW' &&
        alerts.some(
          (a) =>
            a.alertType === 'DRY_WINDOW' &&
            String(a.farmerId) === String(doc.farmerId) &&
            a.sprayCycle === doc.sprayCycle &&
            a.windowDate === doc.windowDate
        )
      ) {
        throw Object.assign(new Error('E11000 duplicate dry window'), { code: 11000 });
      }
      const saved = {
        ...doc,
        _id: `alert-${seq++}`,
        save: async function save() {
          return this;
        }
      };
      alerts.push(saved);
      return saved;
    }),
    find: jest.fn(async (filter) =>
      alerts.filter((a) => {
        if (filter.farmerId && String(a.farmerId) !== String(filter.farmerId)) return false;
        if (filter.sprayCycle && a.sprayCycle !== filter.sprayCycle) return false;
        if (filter.alertType && a.alertType !== filter.alertType) return false;
        if (filter.deliveryStatus && a.deliveryStatus !== filter.deliveryStatus) return false;
        if (filter['forecastWindow.start'] && filter['forecastWindow.start'].$gt) {
          const start = a.forecastWindow && a.forecastWindow.start;
          if (!start || new Date(start) <= filter['forecastWindow.start'].$gt) return false;
        }
        return true;
      })
    )
  };

  const ThrottleModel = {
    throttles,
    findOneAndUpdate: jest.fn(async (filter, update) => {
      const key = `${String(filter.farmerId)}:${filter.sprayCycle}`;
      const existing = throttles.get(key) || null;
      const cutoff =
        filter.$or &&
        filter.$or[1] &&
        filter.$or[1].lastDryWindowAt &&
        filter.$or[1].lastDryWindowAt.$lte;

      if (existing) {
        const matches =
          existing.lastDryWindowAt === null ||
          (cutoff && existing.lastDryWindowAt.getTime() <= cutoff.getTime());
        if (!matches) {
          throw Object.assign(new Error('E11000 duplicate throttle key'), { code: 11000 });
        }
      }

      const prevCopy = existing ? { ...existing } : null;
      throttles.set(key, {
        farmerId: filter.farmerId,
        sprayCycle: filter.sprayCycle,
        ...update.$set
      });
      return prevCopy;
    }),
    deleteOne: jest.fn(async (filter) => {
      const key = `${String(filter.farmerId)}:${filter.sprayCycle}`;
      const existing = throttles.get(key);
      if (
        existing &&
        existing.lastDryWindowAt &&
        existing.lastDryWindowAt.getTime() === filter.lastDryWindowAt.getTime()
      ) {
        throttles.delete(key);
      }
    }),
    updateOne: jest.fn(async (filter, update) => {
      const key = `${String(filter.farmerId)}:${filter.sprayCycle}`;
      const existing = throttles.get(key);
      if (
        existing &&
        existing.lastDryWindowAt &&
        existing.lastDryWindowAt.getTime() === filter.lastDryWindowAt.getTime()
      ) {
        throttles.set(key, { ...existing, ...update.$set });
      }
    })
  };

  return { AlertModel, ThrottleModel };
}

describe('Notification Service & Telegram Provider (Mocked Unit Tests)', () => {
  const baseDecision = {
    alertType: 'DRY_WINDOW',
    sprayDue: true,
    sprayCycle: '2026-06-05',
    windowDate: '2026-07-15',
    windowStart: new Date('2026-07-15T06:00:00+05:30'),
    windowEnd: new Date('2026-07-15T12:00:00+05:30'),
    consecutiveDryHours: 6,
    nextDueDateKey: '2026-07-15',
    daysUntilDue: 0,
    expiresAt: new Date('2026-07-15T06:00:00+05:30')
  };

  test('renders farmer-friendly English and Kannada messages with uncertainty', () => {
    const enMsg = renderAlertMessage({
      alertType: 'DRY_WINDOW',
      language: 'en',
      decision: baseDecision
    });
    expect(enMsg).toMatch(/potentially suitable dry window/i);
    expect(enMsg).toMatch(/Weather forecasts can change/i);
    expect(enMsg).toMatch(/6 consecutive dry daylight hours/i);

    const knMsg = renderAlertMessage({
      alertType: 'DRY_WINDOW',
      language: 'kn',
      decision: baseDecision
    });
    expect(knMsg).toMatch(/ಕೊಳೆರೋಗ/);
    expect(knMsg).toMatch(/ಹವಾಮಾನ ಬದಲಾಗಬಹುದು/);

    const noWindowEn = renderAlertMessage({
      alertType: 'NO_DRY_WINDOW',
      language: 'en',
      decision: { ...baseDecision, alertType: 'NO_DRY_WINDOW' }
    });
    expect(noWindowEn).toMatch(/no suitable dry daylight window/i);

    const invalidatedEn = renderAlertMessage({
      alertType: 'DRY_WINDOW_INVALIDATED',
      language: 'en',
      decision: { ...baseDecision, alertType: 'DRY_WINDOW_INVALIDATED' }
    });
    expect(invalidatedEn).toMatch(/no longer forecast to be suitable/i);

    const invalidatedKn = renderAlertMessage({
      alertType: 'DRY_WINDOW_INVALIDATED',
      language: 'kn',
      decision: { ...baseDecision, alertType: 'DRY_WINDOW_INVALIDATED' }
    });
    expect(invalidatedKn).toMatch(/ಸೂಕ್ತವಾಗಿಲ್ಲ/);
  });

  test('suppresses duplicate alerts when MongoDB throws error code 11000 and rolls back throttle slot', async () => {
    const dupErr = Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    const AlertModel = { create: jest.fn().mockRejectedValue(dupErr) };
    const { ThrottleModel } = createInMemoryStores();

    const result = await createAlertRecord({
      farmer: { _id: '507f1f77bcf86cd799439011', preferredLanguage: 'en' },
      decision: baseDecision,
      now: new Date('2026-07-15T04:00:00+05:30'),
      AlertModel,
      ThrottleModel
    });

    expect(result.created).toBe(false);
    expect(result.reason).toBe('DUPLICATE');
    expect(result.alert).toBeNull();
    expect(ThrottleModel.deleteOne).toHaveBeenCalledTimes(1);
  });

  test('enforces DRY_WINDOW expiresAt = windowStart even if caller passes windowEnd', async () => {
    const { AlertModel, ThrottleModel } = createInMemoryStores();
    const res = await createAlertRecord({
      farmer: { _id: '507f1f77bcf86cd799439011', preferredLanguage: 'en' },
      decision: {
        ...baseDecision,
        expiresAt: new Date('2026-07-15T12:00:00+05:30') // mistakenly set to windowEnd
      },
      now: new Date('2026-07-15T04:00:00+05:30'),
      AlertModel,
      ThrottleModel
    });

    expect(res.created).toBe(true);
    expect(res.alert.expiresAt.toISOString()).toBe(baseDecision.windowStart.toISOString());
  });

  describe('DRY_WINDOW 3-day notification frequency', () => {
    const farmerA = { _id: '507f1f77bcf86cd799439011', preferredLanguage: 'en' };
    const farmerB = { _id: '507f1f77bcf86cd799439022', preferredLanguage: 'kn' };

    test('allows first notification, blocks another within 3 days, allows after 3 days', async () => {
      const { AlertModel, ThrottleModel } = createInMemoryStores();

      const first = await createAlertRecord({
        farmer: farmerA,
        decision: {
          ...baseDecision,
          windowDate: '2026-07-15',
          windowStart: new Date('2026-07-15T06:00:00+05:30'),
          windowEnd: new Date('2026-07-15T12:00:00+05:30')
        },
        now: new Date('2026-07-14T10:00:00+05:30'),
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(first.created).toBe(true);

      // 2 days later, different windowDate -> still blocked
      const withinInterval = await createAlertRecord({
        farmer: farmerA,
        decision: {
          ...baseDecision,
          windowDate: '2026-07-17',
          windowStart: new Date('2026-07-17T06:00:00+05:30'),
          windowEnd: new Date('2026-07-17T12:00:00+05:30')
        },
        now: new Date('2026-07-16T10:00:00+05:30'),
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(withinInterval.created).toBe(false);
      expect(withinInterval.reason).toBe('RATE_LIMITED');

      // Exactly 3 days later -> allowed
      const afterInterval = await createAlertRecord({
        farmer: farmerA,
        decision: {
          ...baseDecision,
          windowDate: '2026-07-18',
          windowStart: new Date('2026-07-18T06:00:00+05:30'),
          windowEnd: new Date('2026-07-18T12:00:00+05:30')
        },
        now: new Date('2026-07-17T10:00:00+05:30'),
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(afterInterval.created).toBe(true);
    });

    test('handles different farmers and different spray cycles independently', async () => {
      const { AlertModel, ThrottleModel } = createInMemoryStores();
      const now = new Date('2026-07-14T10:00:00+05:30');

      const aCycle1 = await createAlertRecord({
        farmer: farmerA,
        decision: { ...baseDecision, sprayCycle: '2026-06-05' },
        now,
        AlertModel,
        ThrottleModel
      });
      const bCycle1 = await createAlertRecord({
        farmer: farmerB,
        decision: { ...baseDecision, sprayCycle: '2026-06-05' },
        now,
        AlertModel,
        ThrottleModel
      });
      const aCycle2 = await createAlertRecord({
        farmer: farmerA,
        decision: { ...baseDecision, sprayCycle: '2026-06-06' },
        now,
        AlertModel,
        ThrottleModel
      });

      expect(aCycle1.created).toBe(true);
      expect(bCycle1.created).toBe(true);
      expect(aCycle2.created).toBe(true);
    });

    test('concurrent attempts cannot bypass the 3-day restriction', async () => {
      const { AlertModel, ThrottleModel } = createInMemoryStores();
      const now = new Date('2026-07-14T10:00:00+05:30');

      const results = await Promise.all(
        ['2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'].map(
          (windowDate) =>
            createAlertRecord({
              farmer: farmerA,
              decision: {
                ...baseDecision,
                windowDate,
                windowStart: new Date(`${windowDate}T06:00:00+05:30`),
                windowEnd: new Date(`${windowDate}T12:00:00+05:30`)
              },
              now,
              dryWindowIntervalDays: 3,
              AlertModel,
              ThrottleModel
            })
        )
      );

      expect(results.filter((r) => r.created)).toHaveLength(1);
      expect(AlertModel.alerts).toHaveLength(1);
    });

    test('allows one corrective notification when earlier window becomes unsuitable without resetting 3-day limit', async () => {
      const { AlertModel, ThrottleModel } = createInMemoryStores();
      const firstNow = new Date('2026-07-14T10:00:00+05:30');

      const initial = await createAlertRecord({
        farmer: farmerA,
        decision: baseDecision,
        now: firstNow,
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(initial.created).toBe(true);
      initial.alert.deliveryStatus = 'SENT';

      const enqueue = jest.fn().mockResolvedValue({});
      const checkNow = new Date('2026-07-15T05:00:00+05:30'); // 1h before windowStart
      const createAlert = (opts) => createAlertRecord({ ...opts, AlertModel, ThrottleModel });

      // First check after forecast turns rainy -> corrective notification created
      const firstCheck = await checkInvalidatedDryWindows({
        farmer: farmerA,
        sprayCycle: '2026-06-05',
        forecast: fixtures.allRainy,
        now: checkNow,
        rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
        AlertModel,
        createAlert,
        enqueue
      });
      expect(firstCheck.createdCount).toBe(1);
      expect(enqueue).toHaveBeenCalledTimes(1);

      // Repeated check -> suppressed by unique idempotencyKey
      const secondCheck = await checkInvalidatedDryWindows({
        farmer: farmerA,
        sprayCycle: '2026-06-05',
        forecast: fixtures.allRainy,
        now: new Date('2026-07-15T05:15:00+05:30'),
        rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
        AlertModel,
        createAlert,
        enqueue
      });
      expect(secondCheck.createdCount).toBe(0);
      expect(secondCheck.suppressedCount).toBe(1);
      expect(enqueue).toHaveBeenCalledTimes(1);

      // Unrelated new window within 3 days of initial -> STILL blocked
      const unrelated = await createAlertRecord({
        farmer: farmerA,
        decision: {
          ...baseDecision,
          windowDate: '2026-07-16',
          windowStart: new Date('2026-07-16T06:00:00+05:30'),
          windowEnd: new Date('2026-07-16T12:00:00+05:30')
        },
        now: new Date('2026-07-15T05:30:00+05:30'),
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(unrelated.created).toBe(false);
      expect(unrelated.reason).toBe('RATE_LIMITED');
    });

    test('corrective alert is NOT sent if original DRY_WINDOW was not SENT, and expires at windowEnd', async () => {
      const { AlertModel, ThrottleModel } = createInMemoryStores();

      const pendingDryWindow = await createAlertRecord({
        farmer: farmerA,
        decision: baseDecision,
        now: new Date('2026-07-14T10:00:00+05:30'),
        dryWindowIntervalDays: 3,
        AlertModel,
        ThrottleModel
      });
      expect(pendingDryWindow.created).toBe(true);
      // Still PENDING (not SENT) -> must NOT trigger corrective alert
      const enqueue = jest.fn().mockResolvedValue({});
      const createAlert = (opts) => createAlertRecord({ ...opts, AlertModel, ThrottleModel });

      const whilePending = await checkInvalidatedDryWindows({
        farmer: farmerA,
        sprayCycle: '2026-06-05',
        forecast: fixtures.allRainy,
        now: new Date('2026-07-15T05:00:00+05:30'),
        rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
        AlertModel,
        createAlert,
        enqueue
      });
      expect(whilePending.createdCount).toBe(0);

      // Once original is SENT, corrective alert CAN be created between windowStart and windowEnd, expiring at windowEnd
      pendingDryWindow.alert.deliveryStatus = 'SENT';
      const afterStartBeforeEnd = new Date('2026-07-15T07:00:00+05:30');
      const whileOngoing = await checkInvalidatedDryWindows({
        farmer: farmerA,
        sprayCycle: '2026-06-05',
        forecast: {
          fetchedAt: new Date('2026-07-15T06:30:00+05:30'),
          hourly: fixtures.allRainy.hourly
        },
        now: afterStartBeforeEnd,
        rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
        AlertModel,
        createAlert,
        enqueue
      });
      expect(whileOngoing.createdCount).toBe(1);
      const corrective = AlertModel.alerts.find((a) => a.alertType === 'DRY_WINDOW_INVALIDATED');
      expect(corrective.expiresAt.toISOString()).toBe(baseDecision.windowEnd.toISOString());

      // Stale forecast must NOT trigger correction
      const staleResult = await checkInvalidatedDryWindows({
        farmer: farmerA,
        sprayCycle: '2026-06-05',
        forecast: fixtures.staleForecast,
        now: new Date('2026-07-15T08:00:00+05:30'),
        rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
        AlertModel,
        createAlert,
        enqueue
      });
      expect(staleResult.createdCount).toBe(0);
    });
  });

  describe('Alert expiry at windowStart', () => {
    const windowStart = new Date('2026-07-15T06:00:00+05:30');
    const windowEnd = new Date('2026-07-15T12:00:00+05:30');

    test('delivers DRY_WINDOW alert before windowStart', async () => {
      const alertDoc = {
        _id: 'exp-before',
        farmerId: 'farmer1',
        alertType: 'DRY_WINDOW',
        forecastWindow: { start: windowStart, end: windowEnd },
        deliveryStatus: 'PENDING',
        attempts: 0,
        messageContent: 'Dry window msg',
        expiresAt: windowStart,
        save: jest.fn().mockResolvedValue(true)
      };
      const farmerDoc = {
        _id: 'farmer1',
        telegramChatId: '123456',
        subscriptionStatus: 'ACTIVE'
      };
      const provider = { name: 'telegram', send: jest.fn().mockResolvedValue({ messageId: '1' }) };
      const service = createNotificationService({
        provider,
        AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
        FarmerModel: { findById: jest.fn().mockResolvedValue(farmerDoc) },
        nowFn: () => new Date(windowStart.getTime() - 1000) // 1s before windowStart
      });

      const outcome = await service.deliverAlert('exp-before');
      expect(outcome.status).toBe('SENT');
      expect(provider.send).toHaveBeenCalledTimes(1);
    });

    test('expires DRY_WINDOW alert exactly at windowStart', async () => {
      const alertDoc = {
        _id: 'exp-exact',
        farmerId: 'farmer1',
        alertType: 'DRY_WINDOW',
        forecastWindow: { start: windowStart, end: windowEnd },
        deliveryStatus: 'PENDING',
        attempts: 0,
        expiresAt: windowStart,
        save: jest.fn().mockResolvedValue(true)
      };
      const provider = { name: 'telegram', send: jest.fn() };
      const service = createNotificationService({
        provider,
        AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
        FarmerModel: { findById: jest.fn() },
        nowFn: () => new Date(windowStart.getTime()) // exact windowStart
      });

      const outcome = await service.deliverAlert('exp-exact');
      expect(outcome.status).toBe('EXPIRED');
      expect(provider.send).not.toHaveBeenCalled();
      expect(alertDoc.deliveryStatus).toBe('FAILED');
      expect(alertDoc.isRetryableFailure).toBe(false);
    });

    test('expires DRY_WINDOW alert after windowStart even if expiresAt was set to windowEnd', async () => {
      const alertDoc = {
        _id: 'exp-after',
        farmerId: 'farmer1',
        alertType: 'DRY_WINDOW',
        forecastWindow: { start: windowStart, end: windowEnd },
        deliveryStatus: 'PENDING',
        attempts: 0,
        expiresAt: windowEnd, // stale/legacy value
        save: jest.fn().mockResolvedValue(true)
      };
      const provider = { name: 'telegram', send: jest.fn() };
      const service = createNotificationService({
        provider,
        AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
        FarmerModel: { findById: jest.fn() },
        nowFn: () => new Date(windowStart.getTime() + 60 * 1000) // after windowStart, before windowEnd
      });

      const outcome = await service.deliverAlert('exp-after');
      expect(outcome.status).toBe('EXPIRED');
      expect(provider.send).not.toHaveBeenCalled();
      expect(alertDoc.deliveryStatus).toBe('FAILED');
      expect(alertDoc.isRetryableFailure).toBe(false);
      expect(alertDoc.failureReason).toMatch(/expired/i);
    });
  });

  test('delivers valid alert and updates status to SENT', async () => {
    const alertDoc = {
      _id: 'alert2',
      farmerId: 'farmer2',
      alertType: 'NO_DRY_WINDOW',
      deliveryStatus: 'PENDING',
      attempts: 0,
      messageContent: 'Test message',
      expiresAt: new Date('2026-07-16T12:00:00+05:30'),
      save: jest.fn().mockResolvedValue(true)
    };
    const farmerDoc = {
      _id: 'farmer2',
      telegramChatId: '123456',
      subscriptionStatus: 'ACTIVE',
      lastNoWindowAlertAt: null,
      save: jest.fn().mockResolvedValue(true)
    };
    const provider = {
      name: 'telegram',
      send: jest.fn().mockResolvedValue({ messageId: '999' })
    };

    const now = new Date('2026-07-15T07:00:00+05:30');
    const service = createNotificationService({
      provider,
      AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
      FarmerModel: { findById: jest.fn().mockResolvedValue(farmerDoc) },
      nowFn: () => now
    });

    const outcome = await service.deliverAlert('alert2');
    expect(outcome.status).toBe('SENT');
    expect(provider.send).toHaveBeenCalledWith('123456', 'Test message');
    expect(alertDoc.deliveryStatus).toBe('SENT');
    expect(alertDoc.attempts).toBe(1);
    expect(alertDoc.providerMessageId).toBe('999');
    expect(farmerDoc.lastNoWindowAlertAt).toEqual(now);
  });

  test('rethrows retryable errors so BullMQ retries with backoff', async () => {
    const alertDoc = {
      _id: 'alert3',
      farmerId: 'farmer3',
      alertType: 'DRY_WINDOW',
      forecastWindow: {
        start: new Date('2026-07-16T06:00:00+05:30'),
        end: new Date('2026-07-16T12:00:00+05:30')
      },
      deliveryStatus: 'PENDING',
      attempts: 0,
      messageContent: 'Retry me',
      expiresAt: new Date('2026-07-16T06:00:00+05:30'),
      save: jest.fn().mockResolvedValue(true)
    };
    const farmerDoc = {
      _id: 'farmer3',
      telegramChatId: '123456',
      subscriptionStatus: 'ACTIVE'
    };
    const retryableErr = new NotificationDeliveryError('Telegram 429', {
      retryable: true,
      code: 'TELEGRAM_RATE_LIMITED'
    });
    const provider = {
      name: 'telegram',
      send: jest.fn().mockRejectedValue(retryableErr)
    };

    const service = createNotificationService({
      provider,
      AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
      FarmerModel: { findById: jest.fn().mockResolvedValue(farmerDoc) },
      nowFn: () => new Date('2026-07-15T07:00:00+05:30')
    });

    await expect(service.deliverAlert('alert3')).rejects.toThrow('Telegram 429');
    expect(alertDoc.deliveryStatus).toBe('FAILED');
    expect(alertDoc.isRetryableFailure).toBe(true);
    expect(alertDoc.attempts).toBe(1);
  });

  test('acknowledges permanent Telegram recipient errors without retrying', async () => {
    const blockedErr = {
      response: { statusCode: 403, body: { description: 'Forbidden: bot was blocked by the user' } }
    };
    const classified = TelegramProvider.classifyError(blockedErr);
    expect(classified.retryable).toBe(false);
    expect(classified.code).toBe('TELEGRAM_FORBIDDEN');

    const alertDoc = {
      _id: 'alert4',
      farmerId: 'farmer4',
      alertType: 'DRY_WINDOW',
      forecastWindow: {
        start: new Date('2026-07-16T06:00:00+05:30'),
        end: new Date('2026-07-16T12:00:00+05:30')
      },
      deliveryStatus: 'PENDING',
      attempts: 0,
      messageContent: 'Blocked user',
      expiresAt: new Date('2026-07-16T06:00:00+05:30'),
      save: jest.fn().mockResolvedValue(true)
    };
    const farmerDoc = {
      _id: 'farmer4',
      telegramChatId: '999999',
      subscriptionStatus: 'ACTIVE'
    };
    const bot = { sendMessage: jest.fn().mockRejectedValue(blockedErr) };
    const provider = new TelegramProvider(bot);
    const service = createNotificationService({
      provider,
      AlertModel: { findById: jest.fn().mockResolvedValue(alertDoc) },
      FarmerModel: { findById: jest.fn().mockResolvedValue(farmerDoc) },
      nowFn: () => new Date('2026-07-15T07:00:00+05:30')
    });

    const outcome = await service.deliverAlert('alert4');
    expect(outcome.status).toBe('FAILED_PERMANENT');
    expect(alertDoc.deliveryStatus).toBe('FAILED');
    expect(alertDoc.isRetryableFailure).toBe(false);
  });
});
