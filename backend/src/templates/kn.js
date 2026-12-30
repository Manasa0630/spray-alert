const {
  DEFAULT_TIMEZONE,
  getLocalParts,
  formatLocalTimeEn,
  getDayPeriod
} = require('../utils/dateUtils');

const WEEKDAYS_KN = {
  Sunday: 'ಭಾನುವಾರ',
  Monday: 'ಸೋಮವಾರ',
  Tuesday: 'ಮಂಗಳವಾರ',
  Wednesday: 'ಬುಧವಾರ',
  Thursday: 'ಗುರುವಾರ',
  Friday: 'ಶುಕ್ರವಾರ',
  Saturday: 'ಶನಿವಾರ'
};

const PERIODS_KN = {
  morning: 'ಬೆಳಿಗ್ಗೆ',
  afternoon: 'ಮಧ್ಯಾಹ್ನ',
  evening: 'ಸಂಜೆ'
};

function formatDryWindowAlert({ windowStart, windowEnd, consecutiveDryHours, isDue }) {
  const startParts = getLocalParts(windowStart, DEFAULT_TIMEZONE);
  const weekdayKn = WEEKDAYS_KN[startParts.weekday] || startParts.weekday;
  const periodKn = PERIODS_KN[getDayPeriod(windowStart, DEFAULT_TIMEZONE)] || '';
  const startTime = formatLocalTimeEn(windowStart, DEFAULT_TIMEZONE);
  const endTime = formatLocalTimeEn(windowEnd, DEFAULT_TIMEZONE);
  const statusLine = isDue
    ? 'ನಿಮ್ಮ ಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಸಿಂಪಡಣೆ ಬಾಕಿ ಇರಬಹುದು.'
    : 'ನಿಮ್ಮ ಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಸಿಂಪಡಣೆಯ ದಿನಾಂಕ ಹತ್ತಿರದಲ್ಲಿದೆ.';

  return [
    `${statusLine} ${weekdayKn} ${periodKn} (${startParts.dateKey}, ${startTime}–${endTime}) ಸುಮಾರು ${consecutiveDryHours} ಗಂಟೆಗಳ ಕಾಲ ಮಳೆ ಕಡಿಮೆ ಇರುವ ಸಮಯದ ಮುನ್ಸೂಚನೆ ಇದೆ.`,
    'ಹವಾಮಾನ ಬದಲಾಗಬಹುದು. ಸಿಂಪಡಿಸುವ ಮೊದಲು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ.'
  ].join(' ');
}

function formatNoDryWindowAlert({ isDue, nextDueDateKey, daysUntilDue }) {
  const statusLine = isDue
    ? 'ನಿಮ್ಮ ಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಸಿಂಪಡಣೆ ಬಾಕಿ ಇರಬಹುದು, ಆದರೆ ಸದ್ಯಕ್ಕೆ ಮಳೆ ರಹಿತ ಸೂಕ್ತ ಸಮಯದ ಮುನ್ಸೂಚನೆ ಇಲ್ಲ.'
    : `ನಿಮ್ಮ ಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಸಿಂಪಡಣೆ ಇನ್ನು ಸುಮಾರು ${daysUntilDue} ದಿನಗಳಲ್ಲಿ (${nextDueDateKey}) ಬಾಕಿಯಾಗಲಿದೆ, ಆದರೆ ಸದ್ಯಕ್ಕೆ ಮಳೆ ರಹಿತ ಸೂಕ್ತ ಸಮಯದ ಮುನ್ಸೂಚನೆ ಇಲ್ಲ.`;

  return [
    statusLine,
    'ನಾವು ಹವಾಮಾನ ಮುನ್ಸೂಚನೆಯನ್ನು ಗಮನಿಸುತ್ತಿರುತ್ತೇವೆ ಮತ್ತು ಸೂಕ್ತ ಸಮಯ ಕಂಡುಬಂದಾಗ ತಿಳಿಸುತ್ತೇವೆ. ಹವಾಮಾನ ಬದಲಾಗಬಹುದು; ದಯವಿಟ್ಟು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ.'
  ].join(' ');
}

function formatDryWindowInvalidatedAlert({ windowStart, windowEnd }) {
  const startParts = getLocalParts(windowStart, DEFAULT_TIMEZONE);
  const weekdayKn = WEEKDAYS_KN[startParts.weekday] || startParts.weekday;
  const periodKn = PERIODS_KN[getDayPeriod(windowStart, DEFAULT_TIMEZONE)] || '';
  const startTime = formatLocalTimeEn(windowStart, DEFAULT_TIMEZONE);
  const endTime = formatLocalTimeEn(windowEnd, DEFAULT_TIMEZONE);

  return [
    `ಹವಾಮಾನ ಬದಲಾವಣೆ: ಈ ಹಿಂದೆ ಸೂಚಿಸಲಾದ ${weekdayKn} ${periodKn} (${startParts.dateKey}, ${startTime}–${endTime}) ಅವಧಿ ನವೀಕೃತ ಮಳೆ ಮುನ್ಸೂಚನೆಯಿಂದ ಸಿಂಪಡಣೆಗೆ ಈಗ ಸೂಕ್ತವಾಗಿಲ್ಲ.`,
    'ಸಿಂಪಡಿಸುವ ಮೊದಲು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ. ನಾವು ಮುನ್ಸೂಚನೆಯನ್ನು ಗಮನಿಸುತ್ತಿರುತ್ತೇವೆ.'
  ].join(' ');
}

const bot = {
  bilingualWelcome:
    'ಸ್ಪ್ರೇ ಅಲರ್ಟ್ (Spray Alert) ಗೆ ಸ್ವಾಗತ!\nದಯವಿಟ್ಟು ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.\n\nWelcome to Spray Alert!\nPlease select your preferred language:',
  welcome:
    'ಸ್ಪ್ರೇ ಅಲರ್ಟ್ (Spray Alert) ಗೆ ಸ್ವಾಗತ!\nಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಔಷಧಿ ಸಿಂಪಡಣೆಗೆ ಮಳೆ ಕಡಿಮೆ ಇರುವ ಸಮಯವನ್ನು ತಿಳಿಯಲು ಈ ಸೇವೆ ಸಹಾಯ ಮಾಡುತ್ತದೆ.\n\nದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ಬರೆದು ಕಳುಹಿಸಿ:',
  askName:
    'ಧನ್ಯವಾದಗಳು! ನೋಂದಣಿಗಾಗಿ ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ಬರೆದು ಕಳುಹಿಸಿ:',
  alreadyRegistered: (name) =>
    `ಮತ್ತೆ ಸ್ವಾಗತ, ${name}! ನಿಮ್ಮ ಸಿಂಪಡಣೆ ಸ್ಥಿತಿಯನ್ನು ನೋಡಲು /status, ಇಂದು ಸಿಂಪಡಿಸಿದ್ದರೆ /sprayed, ದಿನಾಂಕ ಬದಲಾಯಿಸಲು /update, ಭಾಷೆ ಬದಲಾಯಿಸಲು /language, ಅಥವಾ ಸಹಾಯಕ್ಕೆ /help ಕಳುಹಿಸಿ.`,
  invalidName: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಹೆಸರನ್ನು ಬರೆದು ಕಳುಹಿಸಿ (2–100 ಅಕ್ಷರಗಳು).',
  askLocation:
    'ಧನ್ಯವಾದಗಳು! ಈಗ ಕೆಳಗಿನ "ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ" ಬಟನ್ ಒತ್ತಿ ನಿಮ್ಮ ತೋಟದ ಸ್ಥಳವನ್ನು ಕಳುಹಿಸಿ.',
  shareLocationButton: 'ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ',
  invalidLocation:
    'ದಯವಿಟ್ಟು ಟೆಲಿಗ್ರಾಮ್‌ನ ಲೊಕೇಶನ್ ಬಟನ್ ಬಳಸಿ ನಿಮ್ಮ ತೋಟದ ಸರಿಯಾದ GPS ಸ್ಥಳವನ್ನು ಕಳುಹಿಸಿ.',
  askSprayDate:
    'ನಿಮ್ಮ ತೋಟದ ಸ್ಥಳ ಸಿಕ್ಕಿದೆ! ಕೊನೆಯ ಬಾರಿ ಕೊಳೆರೋಗ ತಡೆಗಟ್ಟುವ ಔಷಧಿ ಸಿಂಪಡಿಸಿದ ದಿನಾಂಕ ಯಾವಾಗ?\nYYYY-MM-DD ರೂಪದಲ್ಲಿ ದಿನಾಂಕ ಬರೆದು ಕಳುಹಿಸಿ (ಉದಾ: 2026-06-15), ಅಥವಾ ಕೆಳಗಿನ "ಈ ಋತುವಿನಲ್ಲಿ ಇನ್ನೂ ಸಿಂಪಡಿಸಿಲ್ಲ" ಬಟನ್ ಒತ್ತಿ.',
  notSprayedThisSeasonButton: 'ಈ ಋತುವಿನಲ್ಲಿ ಇನ್ನೂ ಸಿಂಪಡಿಸಿಲ್ಲ',
  invalidDate:
    'ದಿನಾಂಕ ಸರಿಯಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು YYYY-MM-DD ರೂಪದಲ್ಲಿ ಹಿಂದಿನ ಅಥವಾ ಇಂದಿನ ದಿನಾಂಕ ಬರೆದು ಕಳುಹಿಸಿ (ಉದಾ: 2026-06-15).',
  askLanguage: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ:',
  registrationComplete:
    'ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿದೆ! ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ ಕನ್ನಡದಲ್ಲಿ ಸಂದೇಶಗಳು ಬರುತ್ತವೆ.\nಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬದಲಾಗಬಹುದು — ಸಿಂಪಡಿಸುವ ಮೊದಲು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿಯನ್ನು ನೋಡಿಕೊಳ್ಳಿ.\nಸಹಾಯಕ್ಕೆ /help ಕಳುಹಿಸಿ.',
  languageSelected:
    'ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿದೆ! ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ ಕನ್ನಡದಲ್ಲಿ ಸಂದೇಶಗಳು ಬರುತ್ತವೆ.\nಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬದಲಾಗಬಹುದು — ಸಿಂಪಡಿಸುವ ಮೊದಲು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿಯನ್ನು ನೋಡಿಕೊಳ್ಳಿ.\nಸಹಾಯಕ್ಕೆ /help ಕಳುಹಿಸಿ.',
  languageUpdated: 'ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಕನ್ನಡಕ್ಕೆ ಬದಲಾಯಿಸಲಾಗಿದೆ.',
  genericError: 'ಕ್ಷಮಿಸಿ, ಏನೋ ತೊಂದರೆಯಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಪ್ರಯತ್ನಿಸಿ.',
  sprayDateUpdated: (dateStr) =>
    `ನಿಮ್ಮ ಕೊನೆಯ ಸಿಂಪಡಣೆ ದಿನಾಂಕವನ್ನು ${dateStr} ಎಂದು ನವೀಕರಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಚಕ್ರವನ್ನು ಈ ದಿನಾಂಕದಿಂದ ಲೆಕ್ಕಹಾಕಲಾಗುತ್ತದೆ.`,
  sprayDateResetSeason:
    'ನವೀಕರಿಸಲಾಗಿದೆ! ಈ ಋತುವಿನಲ್ಲಿ ನೀವು ಇನ್ನೂ ಸಿಂಪಡಿಸಿಲ್ಲ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ. ನಿಗದಿತ ಮುಂಗಾರು ಸಿದ್ಧತಾ ದಿನಾಂಕದಿಂದ ನಿಮ್ಮ ಮೊದಲ ಸಿಂಪಡಣೆಯ ಸಮಯವನ್ನು ಪರಿಶೀಲಿಸಲಾಗುತ್ತದೆ.',
  sprayConfirmed: (dateStr) =>
    `ದೃಢೀಕರಿಸಲಾಗಿದೆ! ನಿಮ್ಮ ಕೊಳೆರೋಗ ಸಿಂಪಡಣೆಯನ್ನು ${dateStr} ರಂದು ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ.`,
  unsubscribed:
    'ಸ್ಪ್ರೇ ಅಲರ್ಟ್ ಅಧಿಸೂಚನೆಗಳನ್ನು ನಿಲ್ಲಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಲು /start ಕಳುಹಿಸಿ.',
  notRegistered: 'ನೀವು ಇನ್ನೂ ನೋಂದಾಯಿಸಿಕೊಂಡಿಲ್ಲ. ನೋಂದಾಯಿಸಲು /start ಕಳುಹಿಸಿ.',
  statusSummary: ({ name, language, subscriptionStatus, lastSprayLabel, nextDueLabel, coords }) =>
    [
      `ರೈತರ ಹೆಸರು: ${name}`,
      `ಸ್ಥಿತಿ: ${subscriptionStatus}`,
      `ಭಾಷೆ: ${language === 'kn' ? 'ಕನ್ನಡ' : 'English'}`,
      `ಸ್ಥಳ: ${coords}`,
      `ಕೊನೆಯ ಸಿಂಪಡಣೆ: ${lastSprayLabel}`,
      `ಮುಂದಿನ ನಿರೀಕ್ಷಿತ ದಿನಾಂಕ: ${nextDueLabel}`
    ].join('\n'),
  help: [
    'ಸ್ಪ್ರೇ ಅಲರ್ಟ್ ಆಜ್ಞೆಗಳು:',
    '/start - ನೋಂದಣಿ ಅಥವಾ ಪ್ರೊಫೈಲ್',
    '/status - ಸಿಂಪಡಣೆ ಸ್ಥಿತಿಯನ್ನು ನೋಡಿ',
    '/sprayed - ಇಂದು ಸಿಂಪಡಣೆ ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ದೃಢೀಕರಿಸಿ',
    '/update - ಕೊನೆಯ ಸಿಂಪಡಣೆ ದಿನಾಂಕ ಬದಲಾಯಿಸಿ',
    '/language - ಭಾಷೆ ಬದಲಾಯಿಸಿ (English / ಕನ್ನಡ)',
    '/unsubscribe - ಅಧಿಸೂಚನೆಗಳನ್ನು ನಿಲ್ಲಿಸಿ',
    '/help - ಸಹಾಯ ಸಂದೇಶ'
  ].join('\n')
};

module.exports = {
  formatDryWindowAlert,
  formatDryWindowInvalidatedAlert,
  formatNoDryWindowAlert,
  bot
};
