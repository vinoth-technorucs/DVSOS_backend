const { apiResponse } = require('../../common/utils/apiResponse');

const sendValidationError = (res, message) => {
  return apiResponse(res, {
    statusCode: 400,
    success: false,
    message,
    data: {},
    meta: {}
  });
};

const validateAssignAdvisor = (req, res, next) => {
  const gateEntryId = Number(req.params && req.params.id);
  const advisorId = Number(req.body && req.body.advisorId);

  if (!Number.isInteger(gateEntryId) || gateEntryId <= 0) {
    return sendValidationError(res, 'Valid gate entry id is required');
  }

  if (!Number.isInteger(advisorId) || advisorId <= 0) {
    return sendValidationError(res, 'Valid advisorId is required');
  }

  return next();
};

module.exports = {
  validateAssignAdvisor
};
