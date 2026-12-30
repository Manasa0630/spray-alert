const {
  DEFAULT_TIMEZONE,
  getLocalParts,
  formatLocalTimeEn,
  getDayPeriod
} = require('../utils/dateUtils');

function formatDryWindowAlert({ windowStart, windowEnd, consecutiveDryHours, isDue }) {
  const startParts = getLocalParts(windowStart, DEFAULT_TIMEZONE);
  const period = getDayPeriod(windowStart, DEFAULT_TIMEZONE);
  const startTime = formatLocalTimeEn(windowStart, DEFAULT_TIMEZONE);
  const endTime = formatLocalTimeEn(windowEnd, DEFAULT_TIMEZONE);
  const statusLine = isDue
    ? 'Your Koleroga preventive spray may be due.'
    : 'Your Koleroga preventive spray due date is approaching.';

  return [
    `${statusLine} A potentially suitable dry window is forecast for ${startParts.weekday} ${period} (${startParts.dateKey}, ${startTime}–${endTime}), with approximately ${consecutiveDryHours} consecutive dry daylight hours.`,
    'Weather forecasts can change. Please verify local conditions before spraying.'
  ].join(' ');
}

function formatNoDryWindowAlert({ isDue, nextDueDateKey, daysUntilDue }) {
  const statusLine = isDue
    ? 'Your Koleroga preventive spray may be due, but no suitable dry daylight window is currently forecast.'
    : `Your Koleroga preventive spray is due in about ${daysUntilDue} day(s) (${nextDueDateKey}), but no suitable dry daylight window is currently forecast.`;

  return [
    statusLine,
    'We will keep monitoring the forecast and alert you if a drier window appears. Weather forecasts can change—please check local conditions and consult your agricultural officer if delays continue.'
  ].join(' ');
}

function formatDryWindowInvalidatedAlert({ windowStart, windowEnd }) {
  const startParts = getLocalParts(windowStart, DEFAULT_TIMEZONE);
  const period = getDayPeriod(windowStart, DEFAULT_TIMEZONE);
  const startTime = formatLocalTimeEn(windowStart, DEFAULT_TIMEZONE);
  const endTime = formatLocalTimeEn(windowEnd, DEFAULT_TIMEZONE);

  return [
    `Weather update: the previously suggested dry window for ${startParts.weekday} ${period} (${startParts.dateKey}, ${startTime}–${endTime}) is no longer forecast to be suitable for spraying due to updated rain risk.`,
    'Please verify local conditions before spraying. We will continue monitoring forecasts.'
  ].join(' ');
}

const bot = {
  bilingualWelcome:
    'ಸ್ಪ್ರೇ ಅಲರ್ಟ್ (Spray Alert) ಗೆ ಸ್ವಾಗತ!\nದಯವಿಟ್ಟು ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.\n\nWelcome to Spray Alert!\nPlease select your preferred language:',
  welcome:
    'Welcome to Spray Alert!\nThis service sends weather-based reminders to help identify potentially suitable dry windows for Koleroga preventive sprays.\n\nPlease enter your full name:',
  askName:
    'Thank you! Please enter your full name to register:',
  alreadyRegistered: (name) =>
    `Welcome back, ${name}! Use /status to check your spray status, /sprayed to confirm a completed spray, /update to change your last spray date, /language to switch language, or /help for all commands.`,
  invalidName: 'Please enter a valid name (2–100 characters).',
  askLocation:
    'Thanks! Now please share your plantation GPS location using Telegram\'s "Share Location" button below.',
  shareLocationButton: 'Share Location',
  invalidLocation:
    'Please share a valid GPS location using Telegram\'s attachment/location button.',
  askSprayDate:
    'Got your location! When was your last confirmed Koleroga preventive spray?\nReply with a date in YYYY-MM-DD format (for example: 2026-06-15), or tap "Not sprayed yet this season".',
  notSprayedThisSeasonButton: 'Not sprayed yet this season',
  invalidDate:
    'Invalid date. Please reply in YYYY-MM-DD format (for example: 2026-06-15) and do not enter a future date.',
  askLanguage: 'Please choose your preferred language:',
  registrationComplete:
    'Registration complete! You will receive Spray Alert notifications in English.\nWeather forecasts are not guaranteed—always verify local conditions before spraying.\nUse /help anytime to see available commands.',
  languageSelected:
    'Registration complete! You will receive Spray Alert notifications in English.\nWeather forecasts are not guaranteed—always verify local conditions before spraying.\nUse /help anytime to see available commands.',
  languageUpdated: 'Your preferred language has been updated to English.',
  genericError: 'Sorry, something went wrong while processing your request. Please try again.',
  sprayDateUpdated: (dateStr) =>
    `Your last confirmed spray date has been updated to ${dateStr}. Your next cycle will be calculated from this date.`,
  sprayDateResetSeason:
    'Updated! We recorded that you have not sprayed yet this season. Your first spray window will be checked starting from the configured monsoon preparation date.',
  sprayConfirmed: (dateStr) =>
    `Confirmed! Your Koleroga spray completion is recorded for ${dateStr}.`,
  unsubscribed:
    'You have been unsubscribed from Spray Alert notifications. Send /start anytime to subscribe again.',
  notRegistered: 'You are not registered yet. Send /start to begin registration.',
  statusSummary: ({ name, language, subscriptionStatus, lastSprayLabel, nextDueLabel, coords }) =>
    [
      `Farmer: ${name}`,
      `Status: ${subscriptionStatus}`,
      `Language: ${language === 'kn' ? 'Kannada' : 'English'}`,
      `Location: ${coords}`,
      `Last confirmed spray: ${lastSprayLabel}`,
      `Next target due date: ${nextDueLabel}`
    ].join('\n'),
  help: [
    'Spray Alert Commands:',
    '/start - Register or view your profile',
    '/status - View your spray cycle status',
    '/sprayed - Confirm that you completed spraying today',
    '/update - Update your last confirmed spray date',
    '/language - Change language (English / Kannada)',
    '/unsubscribe - Stop receiving alerts',
    '/help - Show this help message'
  ].join('\n')
};

module.exports = {
  formatDryWindowAlert,
  formatDryWindowInvalidatedAlert,
  formatNoDryWindowAlert,
  bot
};
