const router = require('express').Router();
const additionalWorkController = require('../additionalWork/additionalWork.controller');
const { validateTwilioWebhook } = require('../../common/middleware/twilioWebhook.middleware');
const { authenticate } = require('../../common/middleware/auth.middleware');
const { isAdminUser } = require('../../common/utils/customerPricing.util');
const { apiResponse } = require('../../common/utils/apiResponse');
const { validateApprovalDecision } = require('./approval.validation');

const requireAdmin = (req, res, next) => {
  if (!isAdminUser(req.user)) {
    return apiResponse(res, {
      statusCode: 403,
      success: false,
      message: 'Only Admin can approve or reject additional work on behalf of the customer',
      data: {},
      meta: {}
    });
  }
  return next();
};

router.post('/whatsapp/twilio/webhook', validateTwilioWebhook, additionalWorkController.twilioWebhook);
router.post('/approve/:id', authenticate, requireAdmin, validateApprovalDecision, additionalWorkController.approveApproval);
router.post('/reject/:id', authenticate, requireAdmin, validateApprovalDecision, additionalWorkController.rejectApproval);

module.exports = router;
