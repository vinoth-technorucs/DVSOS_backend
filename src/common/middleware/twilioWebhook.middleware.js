const env = require('../../config/env');
const { validateTwilioRequest } = require('../../providers/whatsapp/whatsapp.service');

const validateTwilioWebhook = (req, res, next) => {
  if (env.nodeEnv !== 'production') {
    return next();
  }

  if (!validateTwilioRequest(req)) {
    return res.status(403).json({
      success: false,
      message: 'Invalid Twilio webhook signature'
    });
  }

  return next();
};

module.exports = {
  validateTwilioWebhook
};
