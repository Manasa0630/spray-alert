const express = require('express');
const dashboardController = require('../controllers/dashboardController');
const { requireAdminAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAdminAuth);
router.get('/overview', dashboardController.getOverview);

module.exports = router;
