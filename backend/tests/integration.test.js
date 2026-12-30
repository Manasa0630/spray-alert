const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret-for-integration-suite';

const Admin = require('../src/models/Admin');
const Alert = require('../src/models/Alert');
const { isAlertExpired } = require('../src/models/Alert');
const DryWindowRateLimit = require('../src/models/DryWindowRateLimit');
const alertQueue = require('../src/queues/alertQueue');
const { createApp } = require('../src/app');
const farmerService = require('../src/services/farmerService');
const commandHandler = require('../src/bot/handlers/commandHandler');
const {
  getTemplates,
  handleNameInput,
  handleLanguageSelection
} = require('../src/bot/handlers/registrationHandler');
const { handleLocationInput } = require('../src/bot/handlers/locationHandler');
const { handleSprayDateInput } = require('../src/bot/handlers/sprayDateHandler');

describe('Integration: Bot Registration Flow & Admin Auth API', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('/start shows bilingual welcome with Kannada and English buttons and completes English onboarding', async () => {
    const bot = { sendMessage: jest.fn().mockResolvedValue({}) };
    const farmer = {
      telegramChatId: '555001',
      name: null,
      latitude: null,
      longitude: null,
      preferredLanguage: 'kn',
      lastConfirmedSprayDate: null,
      notSprayedThisSeason: false,
      registrationState: 'AWAITING_LANGUAGE',
      subscriptionStatus: 'ACTIVE',
      isRegistered: () => false,
      save: jest.fn().mockResolvedValue(true)
    };
    jest.spyOn(farmerService, 'getOrCreateFarmerByTelegramId').mockResolvedValue(farmer);
    jest.spyOn(farmerService, 'getFarmerByTelegramId').mockResolvedValue(farmer);

    // Step 1: /start -> bilingual welcome + buttons
    await commandHandler.handleStart(bot, '555001');
    expect(farmer.registrationState).toBe('AWAITING_LANGUAGE');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/ಸ್ಪ್ರೇ ಅಲರ್ಟ್.*Welcome to Spray Alert/s),
      expect.objectContaining({
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'ಕನ್ನಡ', callback_data: 'lang:kn' },
              { text: 'English', callback_data: 'lang:en' }
            ]
          ]
        }
      })
    );

    // Step 2: Farmer selects English -> asks for name in English
    await handleLanguageSelection(bot, farmer, 'en');
    expect(farmer.preferredLanguage).toBe('en');
    expect(farmer.registrationState).toBe('AWAITING_NAME');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/full name/i),
      expect.any(Object)
    );

    // Step 3: Invalid name rejected in English, then valid name -> asks location
    await handleNameInput(bot, farmer, 'A');
    expect(farmer.registrationState).toBe('AWAITING_NAME');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/valid name/i)
    );

    await handleNameInput(bot, farmer, 'Ramesh Shetty');
    expect(farmer.name).toBe('Ramesh Shetty');
    expect(farmer.registrationState).toBe('AWAITING_LOCATION');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/GPS location/i),
      expect.objectContaining({
        reply_markup: expect.objectContaining({
          keyboard: [[expect.objectContaining({ text: 'Share Location', request_location: true })]]
        })
      })
    );

    // Step 4: Invalid location rejected in English, then valid location -> asks spray date
    await handleLocationInput(bot, farmer, { latitude: 150, longitude: 75 });
    expect(farmer.latitude).toBeNull();
    expect(farmer.registrationState).toBe('AWAITING_LOCATION');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/valid GPS location/i)
    );

    await handleLocationInput(bot, farmer, { latitude: 13.3409, longitude: 74.7421 });
    expect(farmer.latitude).toBeCloseTo(13.3409, 4);
    expect(farmer.longitude).toBeCloseTo(74.7421, 4);
    expect(farmer.registrationState).toBe('AWAITING_SPRAY_DATE');

    // Step 5: Invalid date rejected in English, then "Not sprayed yet this season" completes registration
    await handleSprayDateInput(bot, farmer, 'not-a-date');
    expect(farmer.registrationState).toBe('AWAITING_SPRAY_DATE');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/Invalid date/i)
    );

    await handleSprayDateInput(bot, farmer, 'Not sprayed yet this season');
    expect(farmer.notSprayedThisSeason).toBe(true);
    expect(farmer.lastConfirmedSprayDate).toBeNull();
    expect(farmer.registrationState).toBe('COMPLETED');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555001',
      expect.stringMatching(/Registration complete/i),
      expect.any(Object)
    );
  });

  test('completes full Kannada onboarding flow, validation errors, and command responses in Kannada', async () => {
    const bot = { sendMessage: jest.fn().mockResolvedValue({}) };
    const farmer = {
      telegramChatId: '555002',
      name: null,
      latitude: null,
      longitude: null,
      preferredLanguage: 'kn',
      lastConfirmedSprayDate: null,
      notSprayedThisSeason: false,
      registrationState: 'AWAITING_LANGUAGE',
      subscriptionStatus: 'ACTIVE',
      isRegistered: function isReg() {
        return (
          this.registrationState === 'COMPLETED' &&
          Boolean(this.name) &&
          typeof this.latitude === 'number' &&
          typeof this.longitude === 'number'
        );
      },
      save: jest.fn().mockResolvedValue(true)
    };
    jest.spyOn(farmerService, 'getOrCreateFarmerByTelegramId').mockResolvedValue(farmer);
    jest.spyOn(farmerService, 'getFarmerByTelegramId').mockResolvedValue(farmer);

    // /start -> bilingual welcome
    await commandHandler.handleStart(bot, '555002');
    expect(farmer.registrationState).toBe('AWAITING_LANGUAGE');

    // Select Kannada -> asks for name in Kannada
    await handleLanguageSelection(bot, farmer, 'kn');
    expect(farmer.preferredLanguage).toBe('kn');
    expect(farmer.registrationState).toBe('AWAITING_NAME');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ಹೆಸರನ್ನು/),
      expect.any(Object)
    );

    // Invalid name -> Kannada error; valid name -> Kannada location prompt + button
    await handleNameInput(bot, farmer, '');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ಸರಿಯಾದ ಹೆಸರನ್ನು/)
    );

    await handleNameInput(bot, farmer, 'ಮಂಜುನಾಥ್');
    expect(farmer.registrationState).toBe('AWAITING_LOCATION');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ಸ್ಥಳವನ್ನು ಕಳುಹಿಸಿ/),
      expect.objectContaining({
        reply_markup: expect.objectContaining({
          keyboard: [[expect.objectContaining({ text: 'ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ', request_location: true })]]
        })
      })
    );

    // Invalid location -> Kannada error; valid location -> Kannada spray date prompt + button
    await handleLocationInput(bot, farmer, null);
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/GPS ಸ್ಥಳವನ್ನು/)
    );

    await handleLocationInput(bot, farmer, { latitude: 13.08, longitude: 74.99 });
    expect(farmer.registrationState).toBe('AWAITING_SPRAY_DATE');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ಕೊಳೆರೋಗ/),
      expect.objectContaining({
        reply_markup: expect.objectContaining({
          keyboard: [[expect.objectContaining({ text: 'ಈ ಋತುವಿನಲ್ಲಿ ಇನ್ನೂ ಸಿಂಪಡಿಸಿಲ್ಲ' })]]
        })
      })
    );

    // Invalid spray date -> Kannada error; Kannada button -> completes in Kannada
    await handleSprayDateInput(bot, farmer, '2099-01-01');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ದಿನಾಂಕ ಸರಿಯಾಗಿಲ್ಲ/)
    );

    await handleSprayDateInput(bot, farmer, 'ಈ ಋತುವಿನಲ್ಲಿ ಇನ್ನೂ ಸಿಂಪಡಿಸಿಲ್ಲ');
    expect(farmer.registrationState).toBe('COMPLETED');
    expect(farmer.notSprayedThisSeason).toBe(true);
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿದೆ/),
      expect.any(Object)
    );

    // Subsequent commands (/status, /help) stay in Kannada
    await commandHandler.handleStatus(bot, '555002');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ರೈತರ ಹೆಸರು: ಮಂಜುನಾಥ್/)
    );

    // Existing registered farmer keeps saved language on /start and can switch via /language
    await commandHandler.handleStart(bot, '555002');
    expect(farmer.preferredLanguage).toBe('kn');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/ಮತ್ತೆ ಸ್ವಾಗತ/)
    );

    await handleLanguageSelection(bot, farmer, 'en');
    expect(farmer.preferredLanguage).toBe('en');
    expect(farmer.registrationState).toBe('COMPLETED');
    expect(bot.sendMessage).toHaveBeenLastCalledWith(
      '555002',
      expect.stringMatching(/updated to English/i),
      expect.any(Object)
    );
  });

  test('defaults to Kannada only when language preference is genuinely missing', () => {
    expect(getTemplates(null).bot.languageUpdated).toMatch(/ಕನ್ನಡ/);
    expect(getTemplates({ preferredLanguage: null }).bot.languageUpdated).toMatch(/ಕನ್ನಡ/);
    expect(getTemplates({ preferredLanguage: undefined }).bot.languageUpdated).toMatch(/ಕನ್ನಡ/);
    expect(getTemplates({ preferredLanguage: 'en' }).bot.languageUpdated).toMatch(/English/);
    expect(getTemplates({ preferredLanguage: 'kn' }).bot.languageUpdated).toMatch(/ಕನ್ನಡ/);
  });

  test('admin login succeeds with valid credentials and rejects protected routes without token', async () => {
    const app = createApp();

    // Protected route rejects unauthenticated requests
    const unauthRes = await request(app).get('/api/farmers');
    expect(unauthRes.status).toBe(401);

    // Mock Admin lookup and password check
    const fakeAdmin = {
      _id: '507f1f77bcf86cd799439099',
      name: 'District Officer',
      email: 'admin@sprayalert.in',
      role: 'ADMIN',
      lastLoginAt: null,
      comparePassword: jest.fn().mockResolvedValue(true),
      save: jest.fn().mockResolvedValue(true),
      toJSON() {
        return {
          _id: this._id,
          name: this.name,
          email: this.email,
          role: this.role
        };
      }
    };

    jest.spyOn(Admin, 'findOne').mockResolvedValue(fakeAdmin);

    const loginRes = await request(app)
      .post('/api/admin/login')
      .send({ email: 'admin@sprayalert.in', password: 'StrongPassword123!' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.token).toBeTruthy();

    // Verify JWT works on /api/admin/me
    const selectMock = jest.fn().mockResolvedValue(fakeAdmin);
    jest.spyOn(Admin, 'findById').mockReturnValue({ select: selectMock });

    const meRes = await request(app)
      .get('/api/admin/me')
      .set('Authorization', `Bearer ${loginRes.body.data.token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe('admin@sprayalert.in');
  });

  test('blocks manual retry exactly at windowStart and after windowStart (even if expiresAt is windowEnd)', async () => {
    const app = createApp();
    const token = jwt.sign(
      { sub: '507f1f77bcf86cd799439099', role: 'ADMIN' },
      process.env.JWT_SECRET
    );

    jest.spyOn(Admin, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: '507f1f77bcf86cd799439099', role: 'ADMIN' })
    });

    const fixedNow = new Date('2026-07-15T06:00:00+05:30');
    // Fake only Date so supertest/Express/HTTP timers continue running normally.
    jest.useFakeTimers({
      now: fixedNow,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout'
      ]
    });

    try {
      const exactAtStart = {
        _id: '507f1f77bcf86cd799439012',
        alertType: 'DRY_WINDOW',
        forecastWindow: {
          start: new Date('2026-07-15T06:00:00+05:30'),
          end: new Date('2026-07-15T12:00:00+05:30')
        },
        deliveryStatus: 'FAILED',
        isRetryableFailure: true,
        expiresAt: new Date('2026-07-15T06:00:00+05:30'),
        isExpired: (now) => isAlertExpired(exactAtStart, now),
        save: jest.fn().mockResolvedValue(true)
      };
      jest.spyOn(Alert, 'findById').mockResolvedValueOnce(exactAtStart);

      const exactRes = await request(app)
        .post('/api/alerts/507f1f77bcf86cd799439012/retry')
        .set('Authorization', `Bearer ${token}`);

      expect(exactRes.status).toBe(400);
      expect(exactRes.body.message).toMatch(/expired/i);
      expect(exactAtStart.deliveryStatus).toBe('FAILED');
      expect(exactAtStart.isRetryableFailure).toBe(false);

      const afterStartLegacyExpiry = {
        _id: '507f1f77bcf86cd799439013',
        alertType: 'DRY_WINDOW',
        forecastWindow: {
          start: new Date('2026-07-15T05:30:00+05:30'),
          end: new Date('2026-07-15T11:30:00+05:30')
        },
        deliveryStatus: 'FAILED',
        isRetryableFailure: true,
        expiresAt: new Date('2026-07-15T11:30:00+05:30'), // legacy windowEnd
        isExpired: (now) => isAlertExpired(afterStartLegacyExpiry, now),
        save: jest.fn().mockResolvedValue(true)
      };
      jest.spyOn(Alert, 'findById').mockResolvedValueOnce(afterStartLegacyExpiry);

      const afterRes = await request(app)
        .post('/api/alerts/507f1f77bcf86cd799439013/retry')
        .set('Authorization', `Bearer ${token}`);

      expect(afterRes.status).toBe(400);
      expect(afterRes.body.message).toMatch(/expired/i);
      expect(afterStartLegacyExpiry.deliveryStatus).toBe('FAILED');
      expect(afterStartLegacyExpiry.isRetryableFailure).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('allows manual retry before windowStart', async () => {
    const app = createApp();
    const token = jwt.sign(
      { sub: '507f1f77bcf86cd799439099', role: 'ADMIN' },
      process.env.JWT_SECRET
    );

    jest.spyOn(Admin, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: '507f1f77bcf86cd799439099', role: 'ADMIN' })
    });

    const enqueueSpy = jest.spyOn(alertQueue, 'enqueueAlertDelivery').mockResolvedValue({ id: 'job-1' });
    const futureAlert = {
      _id: '507f1f77bcf86cd799439014',
      alertType: 'DRY_WINDOW',
      forecastWindow: {
        start: new Date(Date.now() + 2 * 60 * 60 * 1000),
        end: new Date(Date.now() + 8 * 60 * 60 * 1000)
      },
      deliveryStatus: 'FAILED',
      isRetryableFailure: true,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      isExpired: (now) => isAlertExpired(futureAlert, now),
      save: jest.fn().mockResolvedValue(true)
    };
    jest.spyOn(Alert, 'findById').mockResolvedValue(futureAlert);

    const res = await request(app)
      .post('/api/alerts/507f1f77bcf86cd799439014/retry')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(futureAlert.deliveryStatus).toBe('PENDING');
    expect(enqueueSpy).toHaveBeenCalledWith(futureAlert._id, { manualRetry: true });
  });

  test('enforces unique MongoDB index definitions for dry-window alerts and 3-day rate limit', () => {
    const alertIndexes = Alert.schema.indexes();
    const dryWindowUnique = alertIndexes.find(
      ([fields, opts]) =>
        fields.farmerId === 1 &&
        fields.sprayCycle === 1 &&
        fields.windowDate === 1 &&
        opts &&
        opts.unique === true &&
        opts.partialFilterExpression &&
        opts.partialFilterExpression.alertType === 'DRY_WINDOW'
    );
    expect(dryWindowUnique).toBeTruthy();

    const rateLimitIndexes = DryWindowRateLimit.schema.indexes();
    const rateLimitUnique = rateLimitIndexes.find(
      ([fields, opts]) =>
        fields.farmerId === 1 &&
        fields.sprayCycle === 1 &&
        opts &&
        opts.unique === true
    );
    expect(rateLimitUnique).toBeTruthy();
  });
});
