const { apiResponse } = require('../../common/utils/apiResponse');
const {
  VALID_CUSTOMER_CATEGORIES,
  VALID_DISCOUNT_TYPES
} = require('../../common/constants/customerCategory.constants');

const sendValidationError = (res, message) => {
  return apiResponse(res, {
    statusCode: 400,
    success: false,
    message,
    data: {},
    meta: {}
  });
};

const parsePositiveInt = (value) => {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
};

const validatePricingFields = (body = {}, { allowNullMultiplier = false } = {}) => {
  const discountType = String(body.discountType || 'NONE').trim().toUpperCase();
  if (!VALID_DISCOUNT_TYPES.includes(discountType)) {
    return `discountType must be one of: ${VALID_DISCOUNT_TYPES.join(', ')}`;
  }

  const discountValue = Number(body.discountValue ?? 0);
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    return 'discountValue must be a non-negative number';
  }
  if (discountType === 'PERCENTAGE' && discountValue > 100) {
    return 'Percentage discountValue cannot exceed 100';
  }

  if (body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== null && body.maxDiscountAmount !== '') {
    const maxCap = Number(body.maxDiscountAmount);
    if (!Number.isFinite(maxCap) || maxCap < 0) {
      return 'maxDiscountAmount must be a non-negative number';
    }
  }

  const hasMultiplier = body.priceMultiplier !== undefined && body.priceMultiplier !== null && body.priceMultiplier !== '';
  if (hasMultiplier) {
    const mult = Number(body.priceMultiplier);
    if (!Number.isFinite(mult) || mult < 0.1 || mult > 10) {
      return 'priceMultiplier must be between 0.1 and 10';
    }
  } else if (!allowNullMultiplier && body.priceMultiplier !== undefined) {
    return 'priceMultiplier must be between 0.1 and 10';
  }

  if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
    return 'isActive must be a boolean';
  }

  return null;
};

const validateCategoryCodeParam = (req, res, next) => {
  const code = String(req.params.categoryCode || '').trim().toUpperCase();
  if (!VALID_CUSTOMER_CATEGORIES.includes(code)) {
    return sendValidationError(res, `Invalid categoryCode. Must be one of: ${VALID_CUSTOMER_CATEGORIES.join(', ')}`);
  }
  req.params.categoryCode = code;
  return next();
};

const validateCategoryRulePayload = (req, res, next) => {
  const body = req.body || {};
  if (body.displayName !== undefined) {
    const name = String(body.displayName || '').trim();
    if (!name || name.length > 60) {
      return sendValidationError(res, 'displayName must be between 1 and 60 characters');
    }
  }

  if (body.description !== undefined && body.description !== null && String(body.description).length > 500) {
    return sendValidationError(res, 'description cannot exceed 500 characters');
  }

  const err = validatePricingFields(body, { allowNullMultiplier: false });
  if (err) return sendValidationError(res, err);

  return next();
};

const validateCustomerDiscountCreate = (req, res, next) => {
  const body = req.body || {};
  if (!parsePositiveInt(body.customerId)) {
    return sendValidationError(res, 'Valid customerId is required');
  }

  if (body.reason !== undefined && body.reason !== null && String(body.reason).length > 255) {
    return sendValidationError(res, 'reason cannot exceed 255 characters');
  }

  const err = validatePricingFields(body, { allowNullMultiplier: true });
  if (err) return sendValidationError(res, err);

  return next();
};

const validateCustomerDiscountUpdate = (req, res, next) => {
  if (!parsePositiveInt(req.params.id)) {
    return sendValidationError(res, 'Valid discount id is required');
  }

  const body = req.body || {};
  if (body.reason !== undefined && body.reason !== null && String(body.reason).length > 255) {
    return sendValidationError(res, 'reason cannot exceed 255 characters');
  }

  const err = validatePricingFields(body, { allowNullMultiplier: true });
  if (err) return sendValidationError(res, err);

  return next();
};

const validateIdParam = (req, res, next) => {
  if (!parsePositiveInt(req.params.id)) {
    return sendValidationError(res, 'Valid numeric id is required');
  }
  return next();
};

const validateCustomerIdParam = (req, res, next) => {
  if (!parsePositiveInt(req.params.customerId)) {
    return sendValidationError(res, 'Valid customerId is required');
  }
  return next();
};

const validateJobCardIdParam = (req, res, next) => {
  if (!parsePositiveInt(req.params.jobCardId)) {
    return sendValidationError(res, 'Valid jobCardId is required');
  }
  return next();
};

const validateCustomerCategoryPayload = (req, res, next) => {
  const body = req.body || {};
  const categoryCode = String(body.customerCategory || '').trim().toUpperCase();
  if (!VALID_CUSTOMER_CATEGORIES.includes(categoryCode)) {
    return sendValidationError(res, `customerCategory must be one of: ${VALID_CUSTOMER_CATEGORIES.join(', ')}`);
  }

  if (body.categoryNotes !== undefined && body.categoryNotes !== null && String(body.categoryNotes).length > 500) {
    return sendValidationError(res, 'categoryNotes cannot exceed 500 characters');
  }

  return next();
};

const validateTaxSettingPayload = (req, res, next) => {
  const taxRate = Number((req.body || {}).taxRate);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    return sendValidationError(res, 'taxRate must be a number between 0 and 100');
  }

  if ((req.body || {}).locationId !== undefined && (req.body || {}).locationId !== null && (req.body || {}).locationId !== '') {
    if (!parsePositiveInt(req.body.locationId)) {
      return sendValidationError(res, 'locationId must be a valid positive integer');
    }
  }

  return next();
};

const validatePreviewPayload = (req, res, next) => {
  const body = req.body || {};
  if (!parsePositiveInt(body.customerId)) {
    return sendValidationError(res, 'Valid customerId is required');
  }

  if (body.serviceItems !== undefined && !Array.isArray(body.serviceItems)) {
    return sendValidationError(res, 'serviceItems must be an array');
  }

  if (body.includeTax !== undefined && typeof body.includeTax !== 'boolean') {
    return sendValidationError(res, 'includeTax must be a boolean');
  }

  return next();
};

module.exports = {
  validateCategoryCodeParam,
  validateCategoryRulePayload,
  validateCustomerDiscountCreate,
  validateCustomerDiscountUpdate,
  validateIdParam,
  validateCustomerIdParam,
  validateJobCardIdParam,
  validateCustomerCategoryPayload,
  validateTaxSettingPayload,
  validatePreviewPayload
};
