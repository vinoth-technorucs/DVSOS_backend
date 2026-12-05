const router = require('express').Router();
const additionalWorkController = require('../additionalWork/additionalWork.controller');
const { validateTwilioWebhook } = require('../../common/middleware/twilioWebhook.middleware');

router.post('/whatsapp/twilio/webhook', validateTwilioWebhook, additionalWorkController.twilioWebhook);

module.exports = router;
