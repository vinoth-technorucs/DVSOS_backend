const { apiResponse } = require('../../common/utils/apiResponse');

const ALLOWED_CATEGORIES = new Set(['mechanical', 'body-shop']);

const respondValidationError = (res, message) => {
  return apiResponse(res, {
    statusCode: 400,
    success: false,
    message,
    data: {},
    meta: {}
  });
};

const validateIdParam = (req, res, next) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return respondValidationError(res, 'Valid mechanic ID is required');
  }
  req.params.id = String(id);
  return next();
};

const validateMechanicPayload = (req, res, next) => {
  const body = req.body || {};
  const employeeCode = String(body.employeeCode || '').trim();
  const fullName = String(body.fullName || '').trim();
  const category = body.category ? String(body.category).trim().toLowerCase().replace(/[_\s]+/g, '-') : 'mechanical';

  if (!employeeCode) {
    return respondValidationError(res, 'Employee code is required');
  }
  if (!fullName) {
    return respondValidationError(res, 'Mechanic name is required');
  }
  if (!ALLOWED_CATEGORIES.has(category)) {
    return respondValidationError(res, 'Category must be mechanical or body-shop');
  }

  if (body.maxVehicleLimit !== undefined && body.maxVehicleLimit !== '' && body.maxVehicleLimit !== null) {
    const limit = Number(body.maxVehicleLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      return respondValidationError(res, 'Max vehicle limit must be an integer between 1 and 20');
    }
  }

  const nonNegativeFields = [
    ['openingMonthlyCount', 'Opening monthly count'],
    ['openingYearlyCount', 'Opening yearly count'],
    ['totalCompletedCount', 'Total completed count']
  ];

  for (const [key, label] of nonNegativeFields) {
    if (body[key] !== undefined && body[key] !== '' && body[key] !== null) {
      const value = Number(body[key]);
      if (!Number.isInteger(value) || value < 0) {
        return respondValidationError(res, `${label} must be a non-negative integer`);
      }
    }
  }

  if (body.statsYear !== undefined && body.statsYear !== '' && body.statsYear !== null) {
    const year = Number(body.statsYear);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return respondValidationError(res, 'Stats year must be a valid year between 2000 and 2100');
    }
  }

  return next();
};

const validateStatusPayload = (req, res, next) => {
  if (typeof req.body?.isActive !== 'boolean') {
    return respondValidationError(res, 'isActive must be a boolean');
  }
  return next();
};

const validateBulkDeletePayload = (req, res, next) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) {
    return respondValidationError(res, 'Select at least one mechanic to delete');
  }
  const normalized = ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
  if (normalized.length === 0) {
    return respondValidationError(res, 'Valid mechanic IDs are required');
  }
  req.body.ids = Array.from(new Set(normalized));
  return next();
};

module.exports = {
  validateIdParam,
  validateMechanicPayload,
  validateStatusPayload,
  validateBulkDeletePayload
};
