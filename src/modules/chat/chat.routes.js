const router = require('express').Router();
const controller = require('./chat.controller');
const { authenticate } = require('../../common/middleware/auth.middleware');
const { validateTwilioWebhook } = require('../../common/middleware/twilioWebhook.middleware');

router.post('/twilio/status', validateTwilioWebhook, controller.twilioStatusWebhook);

router.use(authenticate);

router.get('/recent-chats', controller.getRecentChats);
router.get('/job-card/:id', controller.getChat);
router.post('/job-card/:id/messages', controller.sendReply);
router.post('/job-card/:id/read', controller.markRead);

module.exports = router;
