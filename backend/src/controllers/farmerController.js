const farmerService = require('../services/farmerService');

async function getFarmers(req, res, next) {
  try {
    const result = await farmerService.listFarmers(req.query);
    return res.json({
      success: true,
      data: result.items,
      pagination: result.pagination
    });
  } catch (err) {
    return next(err);
  }
}

async function getFarmer(req, res, next) {
  try {
    const farmer = await farmerService.getFarmerById(req.params.id);
    return res.json({
      success: true,
      data: farmer
    });
  } catch (err) {
    return next(err);
  }
}

async function patchFarmer(req, res, next) {
  try {
    const farmer = await farmerService.updateFarmer(req.params.id, req.body);
    return res.json({
      success: true,
      data: farmer
    });
  } catch (err) {
    return next(err);
  }
}

async function getStats(req, res, next) {
  try {
    const stats = await farmerService.getFarmerStats();
    return res.json({
      success: true,
      data: stats
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getFarmers,
  getFarmer,
  patchFarmer,
  getStats
};
