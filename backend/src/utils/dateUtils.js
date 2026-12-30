/**
 * Timezone-aware date utilities focused on Asia/Kolkata (IST, UTC+05:30).
 * Keeps rules engine and scheduling logic independent of server OS timezone.
 */

const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MINUTES = 330;
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function getLocalParts(value, timezone = DEFAULT_TIMEZONE) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${value}`);
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
    hour12: false
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const pad = (n) => String(n).padStart(2, '0');

  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
    weekday: map.weekday
  };
}

function toLocalDateKey(value, timezone = DEFAULT_TIMEZONE) {
  return getLocalParts(value, timezone).dateKey;
}

function parseForecastTimestamp(raw, offsetMinutes = IST_OFFSET_MINUTES) {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }

  const str = raw.trim();
  const hasZone = /([zZ]|[+-]\d{2}:\d{2})$/.test(str);
  if (hasZone) {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const match = str.match(
    /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (!match) {
    return null;
  }

  const [, y, m, d, hh, mm, ss = '0'] = match;
  const utcMs =
    Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)) -
    offsetMinutes * 60 * 1000;
  return new Date(utcMs);
}

function makeLocalDate(year, month, day, hour = 0, minute = 0, offsetMinutes = IST_OFFSET_MINUTES) {
  const utcMs =
    Date.UTC(year, month - 1, day, hour, minute, 0) - offsetMinutes * 60 * 1000;
  return new Date(utcMs);
}

function localDayNumber(value, timezone = DEFAULT_TIMEZONE) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
  }
  const parts = getLocalParts(value, timezone);
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

function diffCalendarDays(dateA, dateB, timezone = DEFAULT_TIMEZONE) {
  return localDayNumber(dateA, timezone) - localDayNumber(dateB, timezone);
}

function addLocalDays(value, days, timezone = DEFAULT_TIMEZONE, offsetMinutes = IST_OFFSET_MINUTES) {
  let y;
  let m;
  let d;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    [y, m, d] = value.trim().split('-').map(Number);
  } else {
    const parts = getLocalParts(value, timezone);
    y = parts.year;
    m = parts.month;
    d = parts.day;
  }
  const target = new Date(Date.UTC(y, m - 1, d + days));
  return makeLocalDate(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    target.getUTCDate(),
    0,
    0,
    offsetMinutes
  );
}

function isWithinSeasonWindow(value, season, timezone = DEFAULT_TIMEZONE) {
  const { month, day } = getLocalParts(value, timezone);
  const current = month * 100 + day;
  const start = season.START_MONTH * 100 + season.START_DAY;
  const end = season.END_MONTH * 100 + season.END_DAY;
  if (start <= end) {
    return current >= start && current <= end;
  }
  return current >= start || current <= end;
}

function formatLocalDateTimeEn(value, timezone = DEFAULT_TIMEZONE) {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone,
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date);
}

function formatLocalTimeEn(value, timezone = DEFAULT_TIMEZONE) {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date);
}

function getDayPeriod(value, timezone = DEFAULT_TIMEZONE) {
  const { hour } = getLocalParts(value, timezone);
  if (hour < 12) return 'morning';
  if (hour < 16) return 'afternoon';
  return 'evening';
}

module.exports = {
  DEFAULT_TIMEZONE,
  IST_OFFSET_MINUTES,
  MS_PER_HOUR,
  MS_PER_DAY,
  getLocalParts,
  toLocalDateKey,
  parseForecastTimestamp,
  makeLocalDate,
  localDayNumber,
  diffCalendarDays,
  addLocalDays,
  isWithinSeasonWindow,
  formatLocalDateTimeEn,
  formatLocalTimeEn,
  getDayPeriod
};
