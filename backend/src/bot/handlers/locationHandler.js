const { getTemplates, getSprayDateKeyboard } = require('./registrationHandler');

function isValidCoordinate(lat, lon) {
  return (
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lon === 'number' &&
    Number.isFinite(lon) &&
    lon >= -180 &&
    lon <= 180
  );
}

async function handleLocationInput(bot, farmer, location) {
  const tpl = getTemplates(farmer);

  if (!location || !isValidCoordinate(location.latitude, location.longitude)) {
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.invalidLocation);
    return;
  }

  farmer.latitude = Number(location.latitude.toFixed(6));
  farmer.longitude = Number(location.longitude.toFixed(6));
  farmer.registrationState = 'AWAITING_SPRAY_DATE';
  await farmer.save();

  await bot.sendMessage(
    farmer.telegramChatId,
    tpl.bot.askSprayDate,
    getSprayDateKeyboard(farmer)
  );
}

module.exports = {
  isValidCoordinate,
  handleLocationInput
};
