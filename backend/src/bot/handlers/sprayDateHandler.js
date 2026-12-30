const en = require('../../templates/en');
const kn = require('../../templates/kn');
const {
  DEFAULT_TIMEZONE,
  IST_OFFSET_MINUTES,
  makeLocalDate,
  toLocalDateKey
} = require('../../utils/dateUtils');
const { getTemplates } = require('./registrationHandler');

const NOT_SPRAYED_LABELS = new Set([
  en.bot.notSprayedThisSeasonButton.toLowerCase(),
  kn.bot.notSprayedThisSeasonButton.toLowerCase(),
  'not sprayed yet',
  'not sprayed',
  'none'
]);

function parseSprayDateInput(text, now = new Date()) {
  const trimmed = (text || '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Verify calendar validity (e.g. reject 2026-02-30)
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const localDate = makeLocalDate(year, month, day, 8, 0, IST_OFFSET_MINUTES);
  const todayKey = toLocalDateKey(now, DEFAULT_TIMEZONE);
  const enteredKey = `${match[1]}-${match[2]}-${match[3]}`;
  if (enteredKey > todayKey) {
    return null;
  }

  return { date: localDate, dateKey: enteredKey };
}

async function handleSprayDateInput(bot, farmer, text) {
  const tpl = getTemplates(farmer);
  const normalized = (text || '').trim().toLowerCase();
  const isUpdatingOnly = farmer.registrationState === 'UPDATING_SPRAY_DATE';

  if (NOT_SPRAYED_LABELS.has(normalized)) {
    farmer.lastConfirmedSprayDate = null;
    farmer.notSprayedThisSeason = true;

    if (isUpdatingOnly) {
      farmer.registrationState = 'COMPLETED';
      await farmer.save();
      await bot.sendMessage(farmer.telegramChatId, tpl.bot.sprayDateResetSeason, {
        reply_markup: { remove_keyboard: true }
      });
    } else {
      farmer.registrationState = 'COMPLETED';
      farmer.subscriptionStatus = 'ACTIVE';
      farmer.registrationDate = farmer.registrationDate || new Date();
      await farmer.save();
      await bot.sendMessage(farmer.telegramChatId, tpl.bot.registrationComplete, {
        reply_markup: { remove_keyboard: true }
      });
    }
    return;
  }

  const parsed = parseSprayDateInput(text);
  if (!parsed) {
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.invalidDate);
    return;
  }

  farmer.lastConfirmedSprayDate = parsed.date;
  farmer.notSprayedThisSeason = false;

  if (isUpdatingOnly) {
    farmer.registrationState = 'COMPLETED';
    await farmer.save();
    await bot.sendMessage(
      farmer.telegramChatId,
      tpl.bot.sprayDateUpdated(parsed.dateKey),
      { reply_markup: { remove_keyboard: true } }
    );
  } else {
    farmer.registrationState = 'COMPLETED';
    farmer.subscriptionStatus = 'ACTIVE';
    farmer.registrationDate = farmer.registrationDate || new Date();
    await farmer.save();
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.registrationComplete, {
      reply_markup: { remove_keyboard: true }
    });
  }
}

module.exports = {
  parseSprayDateInput,
  handleSprayDateInput
};
