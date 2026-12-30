const {
  evaluateSprayDue,
  findDryWindow,
  evaluateSprayDecision,
  isWindowStillDry
} = require('../src/rules/sprayRulesEngine');
const fixtures = require('./fixtures/weatherForecasts');

describe('Spray Rules Engine', () => {
  // 1. Spray is not yet due (outside 7-day lookahead)
  test('1. spray is not yet due when outside 7-day lookahead window', () => {
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-07-05T08:00:00+05:30'), // 10 days ago
      currentDate: fixtures.BASE_CURRENT_DATE, // 2026-07-15
      forecast: fixtures.sixConsecutiveDryHours
    });

    expect(decision.sprayDue).toBe(false);
    expect(decision.isInLookahead).toBe(false);
    expect(decision.daysUntilDue).toBe(30);
    expect(decision.shouldNotify).toBe(false);
    expect(decision.alertType).toBeNull();
  });

  // 2. Spray becomes due after 40 days
  test('2. spray becomes due after 40 days', () => {
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'), // exactly 40 days ago
      currentDate: fixtures.BASE_CURRENT_DATE, // 2026-07-15
      forecast: fixtures.sixConsecutiveDryHours
    });

    expect(decision.sprayDue).toBe(true);
    expect(decision.daysSinceLastSpray).toBe(40);
    expect(decision.daysUntilDue).toBe(0);
    expect(decision.suitableWindowFound).toBe(true);
    expect(decision.shouldNotify).toBe(true);
    expect(decision.alertType).toBe('DRY_WINDOW');
  });

  // Override rule: Lookahead starts 7 days before due date
  test('starts searching for dry windows 7 days before due date', () => {
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-12T08:00:00+05:30'), // 33 days ago -> 7 days until due
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.sixConsecutiveDryHours
    });

    expect(decision.sprayDue).toBe(false);
    expect(decision.isInLookahead).toBe(true);
    expect(decision.daysUntilDue).toBe(7);
    expect(decision.suitableWindowFound).toBe(true);
    expect(decision.shouldNotify).toBe(true);
    expect(decision.alertType).toBe('DRY_WINDOW');
  });

  // 3. Spray is due but rain is forecast -> NO_DRY_WINDOW advisory
  test('3. spray is due but rain is forecast returns NO_DRY_WINDOW alert', () => {
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.allRainy
    });

    expect(decision.sprayDue).toBe(true);
    expect(decision.suitableWindowFound).toBe(false);
    expect(decision.forecastValid).toBe(true);
    expect(decision.shouldNotify).toBe(true);
    expect(decision.alertType).toBe('NO_DRY_WINDOW');
    expect(decision.expiresAt).toBeInstanceOf(Date);
    expect(decision.reasons.join(' ')).toMatch(/No window of 6 consecutive dry daylight hours/);
  });

  // Override rule: NO_DRY_WINDOW cooldown of 3 days
  test('suppresses NO_DRY_WINDOW reminder within 3 days and allows after 3 days', () => {
    const suppressed = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.allRainy,
      lastNoWindowAlertAt: new Date('2026-07-13T05:00:00+05:30') // 2 days ago
    });
    expect(suppressed.shouldNotify).toBe(false);
    expect(suppressed.alertType).toBeNull();
    expect(suppressed.reasons.join(' ')).toMatch(/cooldown/);

    const allowed = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.allRainy,
      lastNoWindowAlertAt: new Date('2026-07-12T04:00:00+05:30') // >3 days ago
    });
    expect(allowed.shouldNotify).toBe(true);
    expect(allowed.alertType).toBe('NO_DRY_WINDOW');
  });

  // 4. Six consecutive dry daylight hours exist
  test('4. detects six consecutive dry daylight hours and sets DRY_WINDOW expiry at windowStart', () => {
    const result = findDryWindow({
      forecast: fixtures.sixConsecutiveDryHours,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(true);
    expect(result.consecutiveDryHours).toBe(6);
    expect(result.windowDate).toBe('2026-07-15');
    expect(result.windowStart.toISOString()).toBe(new Date('2026-07-15T06:00:00+05:30').toISOString());
    expect(result.windowEnd.toISOString()).toBe(new Date('2026-07-15T12:00:00+05:30').toISOString());

    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.sixConsecutiveDryHours
    });
    expect(decision.alertType).toBe('DRY_WINDOW');
    expect(decision.expiresAt.toISOString()).toBe(
      new Date('2026-07-15T06:00:00+05:30').toISOString()
    );
  });

  test('isWindowStillDry detects when a previously notified dry window turns rainy', () => {
    const windowStart = new Date('2026-07-15T06:00:00+05:30');
    const windowEnd = new Date('2026-07-15T12:00:00+05:30');

    expect(
      isWindowStillDry({
        windowStart,
        windowEnd,
        forecast: fixtures.sixConsecutiveDryHours,
        currentDate: fixtures.BASE_CURRENT_DATE
      }).stillDry
    ).toBe(true);

    expect(
      isWindowStillDry({
        windowStart,
        windowEnd,
        forecast: fixtures.allRainy,
        currentDate: fixtures.BASE_CURRENT_DATE
      }).stillDry
    ).toBe(false);

    expect(
      isWindowStillDry({
        windowStart,
        windowEnd,
        forecast: fixtures.staleForecast,
        currentDate: fixtures.BASE_CURRENT_DATE
      })
    ).toMatchObject({ forecastValid: false, forecastStale: true, stillDry: null });

    // Incomplete forecast (even if one hour is rainy and another is null/missing) -> stillDry: null
    expect(
      isWindowStillDry({
        windowStart,
        windowEnd,
        forecast: {
          fetchedAt: fixtures.FRESH_FETCHED_AT,
          hourly: [
            { time: '2026-07-15T06:00', precipitationProbability: 85, precipitationMm: 4.0 },
            { time: '2026-07-15T07:00', precipitationProbability: 10, precipitationMm: 0.0 },
            { time: '2026-07-15T08:00', precipitationProbability: null, precipitationMm: 0.0 },
            { time: '2026-07-15T09:00', precipitationProbability: 10, precipitationMm: 0.0 },
            { time: '2026-07-15T10:00', precipitationProbability: 10, precipitationMm: 0.0 },
            { time: '2026-07-15T11:00', precipitationProbability: 10, precipitationMm: 0.0 }
          ]
        },
        currentDate: fixtures.BASE_CURRENT_DATE
      })
    ).toMatchObject({ forecastValid: true, forecastStale: false, stillDry: null });
  });

  // 5. Only five consecutive dry hours exist
  test('5. rejects when only five consecutive dry daylight hours exist', () => {
    const result = findDryWindow({
      forecast: fixtures.fiveConsecutiveDryHours,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.maxConsecutiveDryHoursSeen).toBe(5);
  });

  // 6. Dry hours are scattered rather than consecutive
  test('6. rejects scattered dry hours that are not consecutive', () => {
    const result = findDryWindow({
      forecast: fixtures.scatteredDryHours,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.maxConsecutiveDryHoursSeen).toBeLessThan(6);
  });

  // 7. Rain probability exceeds configured threshold
  test('7. rejects window when rain probability exceeds threshold even with 0 mm rain', () => {
    const result = findDryWindow({
      forecast: fixtures.probabilityExceeded,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/rain probability threshold/);
  });

  // 8. Predicted rainfall exceeds configured threshold
  test('8. rejects window when predicted rainfall exceeds threshold even with low probability', () => {
    const result = findDryWindow({
      forecast: fixtures.rainfallAmountExceeded,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/predicted rainfall threshold/);
  });

  // 9. Forecast data is missing (null forecast, empty array, or null precipitation fields)
  test('9. treats missing forecast and null precipitation fields as invalid, never zero', () => {
    const missingObj = findDryWindow({
      forecast: null,
      currentDate: fixtures.BASE_CURRENT_DATE
    });
    expect(missingObj.suitableWindowFound).toBe(false);
    expect(missingObj.forecastValid).toBe(false);

    const emptyHourly = findDryWindow({
      forecast: { fetchedAt: fixtures.FRESH_FETCHED_AT, hourly: [] },
      currentDate: fixtures.BASE_CURRENT_DATE
    });
    expect(emptyHourly.suitableWindowFound).toBe(false);
    expect(emptyHourly.forecastValid).toBe(false);

    const nullFields = findDryWindow({
      forecast: fixtures.missingFieldValues,
      currentDate: fixtures.BASE_CURRENT_DATE
    });
    expect(nullFields.suitableWindowFound).toBe(false);
    expect(nullFields.invalidHourCount).toBe(2);
    expect(nullFields.reasons.join(' ')).toMatch(/missing or invalid precipitation data/);

    // Decision must not emit NO_DRY_WINDOW when forecast is invalid/missing
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: null
    });
    expect(decision.shouldNotify).toBe(false);
    expect(decision.alertType).toBeNull();
  });

  // 10. Forecast data is stale (> 3 hours old)
  test('10. rejects stale forecast data fetched more than 3 hours ago', () => {
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE,
      forecast: fixtures.staleForecast
    });

    expect(decision.suitableWindowFound).toBe(false);
    expect(decision.forecastStale).toBe(true);
    expect(decision.forecastValid).toBe(false);
    expect(decision.shouldNotify).toBe(false);
    expect(decision.reasons.join(' ')).toMatch(/stale/);
  });

  // 11. Forecast timestamps cross midnight
  test('11. does not stitch dry evening hours across midnight with next morning hours', () => {
    const result = findDryWindow({
      forecast: fixtures.crossingMidnight,
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.maxConsecutiveDryHoursSeen).toBe(3);
  });

  // 12. Spray date is updated and the next cycle changes
  test('12. updating last confirmed spray date resets next due date and sprayCycle', () => {
    const before = evaluateSprayDue({
      lastConfirmedSprayDate: new Date('2026-06-05T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE
    });
    const after = evaluateSprayDue({
      lastConfirmedSprayDate: new Date('2026-07-15T08:00:00+05:30'),
      currentDate: fixtures.BASE_CURRENT_DATE
    });

    expect(before.isDue).toBe(true);
    expect(before.sprayCycle).toBe('2026-06-05');
    expect(before.nextDueDateKey).toBe('2026-07-15');

    expect(after.isDue).toBe(false);
    expect(after.sprayCycle).toBe('2026-07-15');
    expect(after.nextDueDateKey).toBe('2026-08-24');
  });

  // 13. Outside configured monsoon period
  test('13. does not trigger spray alerts outside configured monsoon period', () => {
    const winterDate = new Date('2026-12-10T07:00:00+05:30');
    const decision = evaluateSprayDecision({
      lastConfirmedSprayDate: new Date('2026-09-01T08:00:00+05:30'),
      currentDate: winterDate,
      forecast: {
        fetchedAt: new Date('2026-12-10T06:30:00+05:30'),
        hourly: fixtures.makeHourlySeries('2026-12-10', 8, 17, {})
      }
    });

    expect(decision.inMonsoonPeriod).toBe(false);
    expect(decision.sprayDue).toBe(false);
    expect(decision.shouldNotify).toBe(false);
    expect(decision.reasons.join(' ')).toMatch(/outside the configured monsoon period/);
  });

  // Override: Not sprayed yet this season uses configurable monsoon prep date
  test('handles "not sprayed yet this season" using monsoon preparation date', () => {
    const beforePrep = evaluateSprayDue({
      lastConfirmedSprayDate: null,
      currentDate: new Date('2026-05-20T07:00:00+05:30') // 5 days before May 25 prep date
    });
    expect(beforePrep.notSprayedThisSeason).toBe(true);
    expect(beforePrep.nextDueDateKey).toBe('2026-05-25');
    expect(beforePrep.isInLookahead).toBe(true);
    expect(beforePrep.isDue).toBe(false);
    expect(beforePrep.sprayCycle).toBe('2026-pre-monsoon');

    const onPrep = evaluateSprayDue({
      lastConfirmedSprayDate: null,
      currentDate: new Date('2026-05-26T07:00:00+05:30')
    });
    expect(onPrep.isDue).toBe(true);
    expect(onPrep.sprayCycle).toBe('2026-pre-monsoon');
  });

  // Only future daylight hours are considered
  test('ignores past hours before currentDate', () => {
    const result = findDryWindow({
      forecast: fixtures.sixConsecutiveDryHours, // dry 06:00-11:00 only
      currentDate: new Date('2026-07-15T07:30:00+05:30') // only 08,09,10,11 left (4 hrs)
    });

    expect(result.suitableWindowFound).toBe(false);
    expect(result.maxConsecutiveDryHoursSeen).toBe(4);
  });
});
