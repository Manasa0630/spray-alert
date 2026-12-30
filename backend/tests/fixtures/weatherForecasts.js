/**
 * Mock hourly weather forecast fixtures for unit testing the rules engine.
 * Timestamps use local Asia/Kolkata wall-time format matching Open-Meteo output.
 */

function makeHourlySeries(dateStr, startHour, endHour, overrides = {}) {
  const entries = [];
  for (let h = startHour; h <= endHour; h += 1) {
    const hh = String(h).padStart(2, '0');
    const custom = overrides[h] || {};
    entries.push({
      time: `${dateStr}T${hh}:00`,
      precipitationProbability: custom.prob !== undefined ? custom.prob : 10,
      precipitationMm: custom.mm !== undefined ? custom.mm : 0.0
    });
  }
  return entries;
}

const BASE_CURRENT_DATE = new Date('2026-07-15T05:00:00+05:30');
const FRESH_FETCHED_AT = new Date('2026-07-15T04:30:00+05:30');
const STALE_FETCHED_AT = new Date('2026-07-15T00:00:00+05:30'); // 5h old (> 3h max)

module.exports = {
  BASE_CURRENT_DATE,
  FRESH_FETCHED_AT,
  STALE_FETCHED_AT,
  makeHourlySeries,

  // 6 consecutive dry daylight hours (06:00 - 11:00 -> window ends 12:00)
  sixConsecutiveDryHours: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: [
      ...makeHourlySeries('2026-07-15', 6, 11, {}),
      ...makeHourlySeries('2026-07-15', 12, 18, {
        12: { prob: 80, mm: 3.5 },
        13: { prob: 90, mm: 5.0 },
        14: { prob: 85, mm: 4.2 },
        15: { prob: 75, mm: 2.1 },
        16: { prob: 70, mm: 1.5 },
        17: { prob: 60, mm: 0.8 },
        18: { prob: 60, mm: 1.0 }
      })
    ]
  },

  // Only 5 consecutive dry daylight hours (06:00 - 10:00), rain at 11:00
  fiveConsecutiveDryHours: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: [
      ...makeHourlySeries('2026-07-15', 6, 10, {}),
      ...makeHourlySeries('2026-07-15', 11, 18, {
        11: { prob: 40, mm: 0.5 },
        12: { prob: 60, mm: 1.2 },
        13: { prob: 55, mm: 0.8 },
        14: { prob: 70, mm: 2.0 },
        15: { prob: 80, mm: 3.0 },
        16: { prob: 75, mm: 2.2 },
        17: { prob: 65, mm: 1.1 },
        18: { prob: 50, mm: 0.7 }
      })
    ]
  },

  // Scattered dry hours totaling 8 dry hours, never 6 in a row
  scatteredDryHours: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: [
      ...makeHourlySeries('2026-07-15', 6, 17, {
        9: { prob: 50, mm: 0.5 },
        13: { prob: 50, mm: 0.5 }
      })
    ]
  },

  // Heavy monsoon rain all day
  allRainy: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: makeHourlySeries('2026-07-15', 6, 18, {
      6: { prob: 80, mm: 2.0 },
      7: { prob: 85, mm: 3.0 },
      8: { prob: 90, mm: 4.5 },
      9: { prob: 88, mm: 3.2 },
      10: { prob: 80, mm: 2.1 },
      11: { prob: 75, mm: 1.5 },
      12: { prob: 82, mm: 2.8 },
      13: { prob: 90, mm: 4.0 },
      14: { prob: 95, mm: 6.0 },
      15: { prob: 90, mm: 5.0 },
      16: { prob: 85, mm: 3.5 },
      17: { prob: 80, mm: 2.0 },
      18: { prob: 75, mm: 1.5 }
    })
  },

  // Probability exceeds 20% even though rainfall mm is 0.0
  probabilityExceeded: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: makeHourlySeries('2026-07-15', 6, 17, {
      6: { prob: 25, mm: 0.0 },
      7: { prob: 25, mm: 0.0 },
      8: { prob: 25, mm: 0.0 },
      9: { prob: 25, mm: 0.0 },
      10: { prob: 25, mm: 0.0 },
      11: { prob: 25, mm: 0.0 },
      12: { prob: 25, mm: 0.0 },
      13: { prob: 25, mm: 0.0 },
      14: { prob: 25, mm: 0.0 },
      15: { prob: 25, mm: 0.0 },
      16: { prob: 25, mm: 0.0 },
      17: { prob: 25, mm: 0.0 }
    })
  },

  // Rainfall mm exceeds 0.2 even though probability is 15%
  rainfallAmountExceeded: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: makeHourlySeries('2026-07-15', 6, 17, {
      6: { prob: 15, mm: 0.5 },
      7: { prob: 15, mm: 0.5 },
      8: { prob: 15, mm: 0.5 },
      9: { prob: 15, mm: 0.5 },
      10: { prob: 15, mm: 0.5 },
      11: { prob: 15, mm: 0.5 },
      12: { prob: 15, mm: 0.5 },
      13: { prob: 15, mm: 0.5 },
      14: { prob: 15, mm: 0.5 },
      15: { prob: 15, mm: 0.5 },
      16: { prob: 15, mm: 0.5 },
      17: { prob: 15, mm: 0.5 }
    })
  },

  // Crossing midnight: 3 dry evening hours on Day 1 + night + 3 dry morning hours on Day 2
  crossingMidnight: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: [
      ...makeHourlySeries('2026-07-15', 15, 23, {}), // 15,16,17 are daylight (3 hrs)
      ...makeHourlySeries('2026-07-16', 0, 8, {}), // 6,7,8 are daylight (3 hrs)
      ...makeHourlySeries('2026-07-16', 9, 17, {
        9: { prob: 70, mm: 2.0 },
        10: { prob: 70, mm: 2.0 },
        11: { prob: 70, mm: 2.0 },
        12: { prob: 70, mm: 2.0 },
        13: { prob: 70, mm: 2.0 },
        14: { prob: 70, mm: 2.0 },
        15: { prob: 70, mm: 2.0 },
        16: { prob: 70, mm: 2.0 },
        17: { prob: 70, mm: 2.0 }
      })
    ]
  },

  // Missing precipitation values (null) must NOT be treated as zero
  missingFieldValues: {
    fetchedAt: FRESH_FETCHED_AT,
    hourly: [
      { time: '2026-07-15T06:00', precipitationProbability: 10, precipitationMm: 0 },
      { time: '2026-07-15T07:00', precipitationProbability: 10, precipitationMm: 0 },
      { time: '2026-07-15T08:00', precipitationProbability: null, precipitationMm: 0 },
      { time: '2026-07-15T09:00', precipitationProbability: 10, precipitationMm: null },
      { time: '2026-07-15T10:00', precipitationProbability: 10, precipitationMm: 0 },
      { time: '2026-07-15T11:00', precipitationProbability: 10, precipitationMm: 0 },
      { time: '2026-07-15T12:00', precipitationProbability: 10, precipitationMm: 0 }
    ]
  },

  // Stale forecast fetched > 3 hours ago
  staleForecast: {
    fetchedAt: STALE_FETCHED_AT,
    hourly: makeHourlySeries('2026-07-15', 6, 17, {})
  }
};
