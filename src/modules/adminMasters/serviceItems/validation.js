const { createValidation, apiResponse } = require('../common');
const {
  normalizeStoredServiceItemName,
  normalizeStoredServiceItemModel
} = require('../../../common/utils/serviceItemUniqueness.util');

const validation = createValidation([
  { name: 'categoryId', type: 'int' },
  { name: 'name', type: 'string', maxLength: 100 },
  { name: 'model', type: 'string', required: false, maxLength: 100 },
  { name: 'defaultPrice', type: 'decimal' },
  { name: 'description', type: 'string', required: false, maxLength: 200 }
]);

const baseValidatePayload = validation.validatePayload;

validation.validatePayload = (req, res, next) => {
  if (req.body && typeof req.body.name === 'string') {
    req.body.name = normalizeStoredServiceItemName(req.body.name);
  }
  if (req.body && typeof req.body.model === 'string') {
    req.body.model = normalizeStoredServiceItemModel(req.body.model);
  }
  return baseValidatePayload(req, res, next);
};

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

validation.validateIdentifierParam = (req, res, next) => {
  const identifier = String(req.params.id || '').trim();
  const numericIdentifier = Number(identifier);
  const isValidId = Number.isInteger(numericIdentifier) && numericIdentifier > 0;
  const isValidSlug = slugRegex.test(identifier);

  if (!isValidId && !isValidSlug) {
    return validation.validateIdParam(req, res, next);
  }

  return next();
};

validation.validateBulkDeletePayload = (req, res, next) => {
  const { ids } = req.body || {};

  if (!Array.isArray(ids) || ids.length === 0) {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'ids array is required and must contain at least one service item ID',
      data: {},
      meta: {}
    });
  }

  if (ids.length > 500) {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'Cannot delete more than 500 service items at once',
      data: {},
      meta: {}
    });
  }

  const invalidId = ids.find((value) => {
    const num = Number(value);
    return !Number.isInteger(num) || num <= 0;
  });

  if (invalidId !== undefined) {
    return apiResponse(res, {
      statusCode: 400,
      success: false,
      message: 'All ids must be valid positive integers',
      data: {},
      meta: {}
    });
  }

  return next();
};

module.exports = validation;
