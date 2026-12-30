/**
 * Real MongoDB integration test verifying DB-level concurrency protection,
 * 3-day DRY_WINDOW rate limiting, corrective notification deduplication,
 * and windowStart expiry enforcement.
 *
 * IMPORTANT:
 * - This test NEVER uses mocks and NEVER silently skips.
 * - Requires an explicitly configured TEST_MONGODB_URI (no fallback to
 *   MONGODB_URI or any default database).
 * - Safety guard: refuses to run or perform destructive cleanup unless the
 *   parsed database name ends with "_test".
 *
 * Usage:
 *   PowerShell: $env:TEST_MONGODB_URI="mongodb://127.0.0.1:27017/spray_alert_test"; npm run test:mongo
 *   bash:       TEST_MONGODB_URI="mongodb://127.0.0.1:27017/spray_alert_test" npm run test:mongo
 */

const mongoose = require('mongoose');
const Farmer = require('../src/models/Farmer');
const Alert = require('../src/models/Alert');
const DryWindowRateLimit = require('../src/models/DryWindowRateLimit');
const {
  createAlertRecord,
  createNotificationService
} = require('../src/services/notificationService');
const { checkInvalidatedDryWindows } = require('../src/jobs/weatherCheckJob');
const fixtures = require('./fixtures/weatherForecasts');

function extractDatabaseName(uri) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch (err) {
    throw new Error(
      `Invalid TEST_MONGODB_URI: could not parse connection URI (${err.message}).`
    );
  }
  const dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0];
  return dbName || '';
}

function assertSafeTestMongoUri(uri) {
  if (!uri || typeof uri !== 'string' || uri.trim() === '') {
    throw new Error(
      'TEST_MONGODB_URI must be explicitly configured to run mongoConcurrency.integration.test.js. ' +
        'Refusing to fall back to MONGODB_URI or any default database.'
    );
  }

  const dbName = extractDatabaseName(uri.trim());
  if (!dbName || !dbName.endsWith('_test')) {
    throw new Error(
      `Unsafe TEST_MONGODB_URI: database name "${dbName || '(empty)'}" must end with "_test". ` +
        'Refusing to connect or delete data.'
    );
  }

  return { uri: uri.trim(), dbName };
}

function assertConnectedToSafeTestDb(expectedDbName) {
  const activeDbName = mongoose.connection.name;
  if (
    mongoose.connection.readyState !== 1 ||
    !activeDbName ||
    activeDbName !== expectedDbName ||
    !activeDbName.endsWith('_test')
  ) {
    throw new Error(
      `Safety check failed before destructive cleanup: connected database "${activeDbName || '(none)'}" ` +
        `does not match verified test database "${expectedDbName}". Refusing to delete data.`
    );
  }
}

describe('Real MongoDB Concurrency & Expiry Integration Tests', () => {
  let safeDbName = null;
  let safetyVerified = false;
  let farmerA;
  let farmerB;

  async function safeCleanupCollections() {
    if (!safetyVerified || !safeDbName) {
      throw new Error(
        'Refusing to perform destructive cleanup because test database safety checks did not pass.'
      );
    }
    assertConnectedToSafeTestDb(safeDbName);
    await Promise.all([
      Alert.deleteMany({}),
      DryWindowRateLimit.deleteMany({}),
      Farmer.deleteMany({})
    ]);
  }

  beforeAll(async () => {
    const { uri, dbName } = assertSafeTestMongoUri(process.env.TEST_MONGODB_URI);

    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    } catch (err) {
      throw new Error(
        `Real MongoDB is required for tests/mongoConcurrency.integration.test.js. ` +
          `Failed to connect to database "${dbName}": ${err.message}. ` +
          `Start MongoDB locally or check TEST_MONGODB_URI and re-run "npm run test:mongo".`
      );
    }

    assertConnectedToSafeTestDb(dbName);
    safeDbName = dbName;
    safetyVerified = true;

    await Promise.all([
      Farmer.syncIndexes(),
      Alert.syncIndexes(),
      DryWindowRateLimit.syncIndexes()
    ]);
  }, 15000);

  beforeEach(async () => {
    await safeCleanupCollections();

    farmerA = await Farmer.create({
      name: 'Concurrency Farmer A',
      telegramChatId: `test-mongo-a-${Date.now()}`,
      latitude: 13.3409,
      longitude: 74.7421,
      preferredLanguage: 'en',
      registrationState: 'COMPLETED',
      subscriptionStatus: 'ACTIVE'
    });

    farmerB = await Farmer.create({
      name: 'Concurrency Farmer B',
      telegramChatId: `test-mongo-b-${Date.now()}`,
      latitude: 12.9141,
      longitude: 74.856,
      preferredLanguage: 'kn',
      registrationState: 'COMPLETED',
      subscriptionStatus: 'ACTIVE'
    });
  });

  afterAll(async () => {
    if (safetyVerified && safeDbName && mongoose.connection.readyState === 1) {
      await safeCleanupCollections();
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }, 10000);

  test('allows only one DRY_WINDOW alert under concurrent attempts for same farmer and cycle (same and different window dates)', async () => {
    const now = new Date('2026-07-14T10:00:00+05:30');
    const sprayCycle = '2026-06-05';

    // 10 concurrent attempts targeting the same window date
    const sameWindowAttempts = Array.from({ length: 10 }, () =>
      createAlertRecord({
        farmer: farmerA,
        decision: {
          alertType: 'DRY_WINDOW',
          sprayDue: true,
          sprayCycle,
          windowDate: '2026-07-15',
          windowStart: new Date('2026-07-15T06:00:00+05:30'),
          windowEnd: new Date('2026-07-15T12:00:00+05:30'),
          consecutiveDryHours: 6,
          expiresAt: new Date('2026-07-15T06:00:00+05:30')
        },
        now,
        dryWindowIntervalDays: 3
      })
    );

    // 10 concurrent attempts targeting different window dates within the same 3-day interval
    const differentWindowAttempts = Array.from({ length: 10 }, (_, idx) => {
      const day = 16 + (idx % 5);
      const dateStr = `2026-07-${String(day).padStart(2, '0')}`;
      return createAlertRecord({
        farmer: farmerA,
        decision: {
          alertType: 'DRY_WINDOW',
          sprayDue: true,
          sprayCycle,
          windowDate: dateStr,
          windowStart: new Date(`${dateStr}T06:00:00+05:30`),
          windowEnd: new Date(`${dateStr}T12:00:00+05:30`),
          consecutiveDryHours: 6,
          expiresAt: new Date(`${dateStr}T06:00:00+05:30`)
        },
        now,
        dryWindowIntervalDays: 3
      });
    });

    const results = await Promise.all([...sameWindowAttempts, ...differentWindowAttempts]);
    expect(results.filter((r) => r.created)).toHaveLength(1);

    const dbAlerts = await Alert.find({
      farmerId: farmerA._id,
      sprayCycle,
      alertType: 'DRY_WINDOW'
    });
    expect(dbAlerts).toHaveLength(1);

    // After 3 days, another DRY_WINDOW alert is allowed
    const after3Days = await createAlertRecord({
      farmer: farmerA,
      decision: {
        alertType: 'DRY_WINDOW',
        sprayDue: true,
        sprayCycle,
        windowDate: '2026-07-20',
        windowStart: new Date('2026-07-20T06:00:00+05:30'),
        windowEnd: new Date('2026-07-20T12:00:00+05:30'),
        consecutiveDryHours: 6,
        expiresAt: new Date('2026-07-20T06:00:00+05:30')
      },
      now: new Date('2026-07-17T10:00:00+05:30'),
      dryWindowIntervalDays: 3
    });
    expect(after3Days.created).toBe(true);
    expect(await Alert.countDocuments({ farmerId: farmerA._id, alertType: 'DRY_WINDOW' })).toBe(2);
  });

  test('keeps different farmers and spray cycles independent in MongoDB', async () => {
    const now = new Date('2026-07-14T10:00:00+05:30');
    const makeDecision = (sprayCycle) => ({
      alertType: 'DRY_WINDOW',
      sprayDue: true,
      sprayCycle,
      windowDate: '2026-07-15',
      windowStart: new Date('2026-07-15T06:00:00+05:30'),
      windowEnd: new Date('2026-07-15T12:00:00+05:30'),
      consecutiveDryHours: 6,
      expiresAt: new Date('2026-07-15T06:00:00+05:30')
    });

    const results = await Promise.all([
      createAlertRecord({ farmer: farmerA, decision: makeDecision('2026-06-05'), now }),
      createAlertRecord({ farmer: farmerB, decision: makeDecision('2026-06-05'), now }),
      createAlertRecord({ farmer: farmerA, decision: makeDecision('2026-06-06'), now })
    ]);

    expect(results.every((r) => r.created)).toBe(true);
    expect(await Alert.countDocuments({ alertType: 'DRY_WINDOW' })).toBe(3);
  });

  test('allows exactly one concurrent corrective notification without resetting the 3-day DRY_WINDOW limit', async () => {
    const initialNow = new Date('2026-07-14T10:00:00+05:30');
    const sprayCycle = '2026-06-05';

    const { alert: initialAlert, created } = await createAlertRecord({
      farmer: farmerA,
      decision: {
        alertType: 'DRY_WINDOW',
        sprayDue: true,
        sprayCycle,
        windowDate: '2026-07-15',
        windowStart: new Date('2026-07-15T06:00:00+05:30'),
        windowEnd: new Date('2026-07-15T12:00:00+05:30'),
        consecutiveDryHours: 6,
        expiresAt: new Date('2026-07-15T06:00:00+05:30')
      },
      now: initialNow,
      dryWindowIntervalDays: 3
    });
    expect(created).toBe(true);
    initialAlert.deliveryStatus = 'SENT';
    await initialAlert.save();

    const enqueue = jest.fn().mockResolvedValue({});
    const checkNow = new Date('2026-07-15T05:00:00+05:30');

    const concurrentChecks = await Promise.all(
      Array.from({ length: 5 }, () =>
        checkInvalidatedDryWindows({
          farmer: farmerA,
          sprayCycle,
          forecast: fixtures.allRainy,
          now: checkNow,
          rulesOverride: { DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS: 3 },
          enqueue
        })
      )
    );

    const totalCreated = concurrentChecks.reduce((acc, r) => acc + r.createdCount, 0);
    expect(totalCreated).toBe(1);
    const invalidatedAlerts = await Alert.find({
      farmerId: farmerA._id,
      sprayCycle,
      alertType: 'DRY_WINDOW_INVALIDATED'
    });
    expect(invalidatedAlerts).toHaveLength(1);
    expect(invalidatedAlerts[0].expiresAt.toISOString()).toBe(
      new Date('2026-07-15T12:00:00+05:30').toISOString()
    );

    // Rate-limit timestamp must remain at initialNow and block unrelated windows within 3 days
    const rateLimitDoc = await DryWindowRateLimit.findOne({ farmerId: farmerA._id, sprayCycle });
    expect(rateLimitDoc.lastDryWindowAt.toISOString()).toBe(initialNow.toISOString());

    const unrelated = await createAlertRecord({
      farmer: farmerA,
      decision: {
        alertType: 'DRY_WINDOW',
        sprayDue: true,
        sprayCycle,
        windowDate: '2026-07-16',
        windowStart: new Date('2026-07-16T06:00:00+05:30'),
        windowEnd: new Date('2026-07-16T12:00:00+05:30'),
        consecutiveDryHours: 6,
        expiresAt: new Date('2026-07-16T06:00:00+05:30')
      },
      now: new Date('2026-07-15T05:30:00+05:30'),
      dryWindowIntervalDays: 3
    });
    expect(unrelated.created).toBe(false);
    expect(unrelated.reason).toBe('RATE_LIMITED');
  });

  test('enforces windowStart expiry in MongoDB-backed delivery', async () => {
    const windowStart = new Date('2026-07-15T06:00:00+05:30');
    const { alert } = await createAlertRecord({
      farmer: farmerA,
      decision: {
        alertType: 'DRY_WINDOW',
        sprayDue: true,
        sprayCycle: '2026-06-05',
        windowDate: '2026-07-15',
        windowStart,
        windowEnd: new Date('2026-07-15T12:00:00+05:30'),
        consecutiveDryHours: 6,
        expiresAt: new Date('2026-07-15T12:00:00+05:30')
      },
      now: new Date('2026-07-14T10:00:00+05:30'),
      dryWindowIntervalDays: 3
    });

    expect(alert.expiresAt.toISOString()).toBe(windowStart.toISOString());

    const provider = { name: 'telegram', send: jest.fn() };
    const notificationService = createNotificationService({
      provider,
      nowFn: () => windowStart // exact windowStart
    });

    const outcome = await notificationService.deliverAlert(alert._id);
    expect(outcome.status).toBe('EXPIRED');
    expect(provider.send).not.toHaveBeenCalled();

    const reloaded = await Alert.findById(alert._id);
    expect(reloaded.deliveryStatus).toBe('FAILED');
    expect(reloaded.isRetryableFailure).toBe(false);
  });
});
