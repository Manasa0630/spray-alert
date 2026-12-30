const express = require('express');
const alertController = require('../controllers/alertController');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  validate,
  validateObjectId,
  alertQuerySchema
} = require('../middleware/validationMiddleware');

const router = express.Router();

router.use(requireAdminAuth);

router.get('/stats', alertController.getAlertStats);
router.get('/failed', validate(alertQuerySchema, 'query'), alertController.getFailedAlerts);
router.get('/', validate(alertQuerySchema, 'query'), alertController.getAlerts);
router.post('/:id/retry', validateObjectId('id'), alertController.retryAlert);

module.exports = router;
