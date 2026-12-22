const { apiResponse } = require('../../common/utils/apiResponse');

const validateApprovalDecision = (req, res, next) => {
  const approvalId = Number(req.params.id);
  if (!Number.isInteger(approvalId) || approvalId <= 0) {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'Valid approval id is required',
      data: {},
      meta: {}
    });
  }

  const rawComment = req.body?.comments ?? req.body?.customerResponse ?? req.body?.reason;
  if (rawComment !== undefined && rawComment !== null && typeof rawComment !== 'string') {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'Comments must be a string',
      data: {},
      meta: {}
    });
  }

  if (typeof rawComment === 'string' && rawComment.trim().length > 1000) {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'Comments must not exceed 1000 characters',
      data: {},
      meta: {}
    });
  }

  return next();
};

module.exports = {
  validateApprovalDecision
};
