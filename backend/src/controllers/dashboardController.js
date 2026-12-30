const farmerService = require('../services/farmerService');
const Alert = require('../models/Alert');

async function getOverview(req, res, next) {
  try {
    const [farmerStats, totalAlerts, sentAlerts, pendingAlerts, failedAlerts] =
      await Promise.all([
        farmerService.getFarmerStats(),
        Alert.countDocuments({}),
        Alert.countDocuments({ deliveryStatus: 'SENT' }),
        Alert.countDocuments({ deliveryStatus: 'PENDING' }),
        Alert.countDocuments({ deliveryStatus: 'FAILED' })
      ]);

    return res.json({
      success: true,
      data: {
        ...farmerStats,
        totalAlerts,
        sentAlerts,
        pendingAlerts,
        failedAlerts
      }
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getOverview };
