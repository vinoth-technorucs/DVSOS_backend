const router = require('express').Router();
const additionalWorkController = require('../additionalWork/additionalWork.controller');
const { canRespondToApproval } = require('../additionalWork/additionalWork.service');
const { validateTwilioWebhook } = require('../../common/middleware/twilioWebhook.middleware');
const { authenticate } = require('../../common/middleware/auth.middleware');
const { apiResponse } = require('../../common/utils/apiResponse');
const { validateApprovalDecision } = require('./approval.validation');

const requireApprovalAuthority = (req, res, next) => {
  if (!canRespondToApproval(req.user)) {
    return apiResponse(res, {
      statusCode: 403,
      success: false,
      message: 'You are not authorized to approve or reject additional work on behalf of the customer',
      data: {},
      meta: {}
    });
  }
  return next();
};

router.post('/whatsapp/twilio/webhook', validateTwilioWebhook, additionalWorkController.twilioWebhook);
router.post('/approve/:id', authenticate, requireApprovalAuthority, validateApprovalDecision, additionalWorkController.approveApproval);
router.post('/reject/:id', authenticate, requireApprovalAuthority, validateApprovalDecision, additionalWorkController.rejectApproval);

module.exports = router;
