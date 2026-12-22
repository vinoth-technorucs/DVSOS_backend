const { apiResponse } = require('../../common/utils/apiResponse');

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isPlainObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const CUSTOMER_APPROVAL_VALUES = new Set([
  'YES',
  'Y',
  'APPROVE',
  'APPROVED',
  'TRUE',
  'NO',
  'N',
  'REJECT',
  'REJECTED',
  'FALSE'
]);

const getServiceItemId = (item) => {
  if (!isPlainObject(item)) {
    return Number(item);
  }

  return Number(item.serviceItemId ?? item.service_item_id ?? item.id ?? item.serviceId ?? item.value);
};

const sendValidationError = (res, message) => {
  return apiResponse(res, {
    statusCode: 400,
    success: false,
    message,
    data: {},
    meta: {}
  });
};

const parseJsonField = (payload, fieldName) => {
  if (typeof payload[fieldName] !== 'string') {
    return;
  }

  const value = payload[fieldName].trim();
  if (!value) {
    return;
  }

  payload[fieldName] = JSON.parse(value);
};

const normalizeCreateJobCardPayload = (req, res, next) => {
  try {
    req.body = req.body || {};

    ['serviceItems', 'vehicleInfo', 'customerInfo', 'billing', 'photoCategories', 'deletedMediaIds'].forEach((fieldName) => {
      parseJsonField(req.body, fieldName);
    });

    return next();
  } catch (error) {
    return sendValidationError(res, 'Invalid JSON payload field');
  }
};

const validateIdParam = (req, res, next) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return sendValidationError(res, 'Valid id is required');
  }

  return next();
};

const validateServiceItemsList = (serviceItems) => {
  for (const item of serviceItems) {
    const serviceItemId = getServiceItemId(item);
    const quantity = Number(isPlainObject(item) && item.quantity !== undefined ? item.quantity : 1);

    if (!Number.isInteger(serviceItemId) || serviceItemId <= 0) {
      return 'Each service item must have a valid serviceItemId';
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      return 'Service item quantity must be a positive integer';
    }

    if (isPlainObject(item)) {
      const rawPrice = item.price ?? item.unitPrice ?? item.amount ?? item.customPrice;
      if (rawPrice !== undefined && rawPrice !== null && rawPrice !== '') {
        const priceNum = Number(rawPrice);
        if (!Number.isFinite(priceNum) || priceNum < 0) {
          return 'Service item price cannot be less than zero';
        }
      }
    }
  }

  return null;
};

const validateBillingObject = (billing) => {
  if (billing === undefined) {
    return null;
  }

  if (!isPlainObject(billing)) {
    return 'billing must be an object';
  }

  const nonNegativeFields = [
    [billing.serviceSubtotal ?? billing.serviceCharges ?? billing.subtotal, 'Service subtotal'],
    [billing.discountAmount ?? billing.discount, 'Discount amount'],
    [billing.taxRate, 'Tax rate'],
    [billing.taxAmount, 'Tax amount'],
    [billing.finalAmount, 'Final amount']
  ];

  for (const [rawValue, label] of nonNegativeFields) {
    if (rawValue !== undefined && rawValue !== null && rawValue !== '') {
      const numericValue = Number(rawValue);
      if (!Number.isFinite(numericValue) || numericValue < 0) {
        return `${label} cannot be less than zero`;
      }
    }
  }

  return null;
};

const validateCreateJobCardPayload = (req, res, next) => {
  const { gateEntryId, expectedDeliveryAt, serviceItems, vehicleInfo, customerInfo, billing, photoCategories } = req.body || {};
  const billingObject = isPlainObject(billing) ? billing : {};
  const resolvedExpectedDeliveryAt = expectedDeliveryAt ?? billingObject.expectedDeliveryAt;
  const customerApproval = req.body.customer_approval
    ?? req.body.customerApproval
    ?? billingObject.customer_approval
    ?? billingObject.customerApproval;
  const resolvedGateEntryId = Number(gateEntryId);

  if (!Number.isInteger(resolvedGateEntryId) || resolvedGateEntryId <= 0) {
    return sendValidationError(res, 'Valid gateEntryId is required');
  }

  if (!isNonEmptyString(resolvedExpectedDeliveryAt)) {
    return sendValidationError(res, 'expectedDeliveryAt is required');
  }

  const deliveryDate = new Date(resolvedExpectedDeliveryAt);
  if (Number.isNaN(deliveryDate.getTime())) {
    return sendValidationError(res, 'expectedDeliveryAt must be a valid date time');
  }

  if (!Array.isArray(serviceItems) || serviceItems.length === 0) {
    return sendValidationError(res, 'At least one service item is required');
  }

  const serviceItemsError = validateServiceItemsList(serviceItems);
  if (serviceItemsError) {
    return sendValidationError(res, serviceItemsError);
  }

  if (vehicleInfo !== undefined && !isPlainObject(vehicleInfo)) {
    return sendValidationError(res, 'vehicleInfo must be an object');
  }

  if (customerInfo !== undefined && !isPlainObject(customerInfo)) {
    return sendValidationError(res, 'customerInfo must be an object');
  }

  const billingError = validateBillingObject(billing);
  if (billingError) {
    return sendValidationError(res, billingError);
  }

  if (photoCategories !== undefined && !Array.isArray(photoCategories)) {
    return sendValidationError(res, 'photoCategories must be an array');
  }

  if (customerApproval !== undefined && customerApproval !== null && customerApproval !== '') {
    const normalizedApproval = String(customerApproval).trim().toUpperCase();
    if (!CUSTOMER_APPROVAL_VALUES.has(normalizedApproval)) {
      return sendValidationError(res, 'customer_approval must be yes or no');
    }
  }

  const { customerComplaint, comments, additionalNotes, odometerKm, includeTax } = req.body || {};
  const rawOdometer = odometerKm ?? (isPlainObject(vehicleInfo) ? (vehicleInfo.odometerKm ?? vehicleInfo.kilometer) : undefined);
  if (rawOdometer !== undefined && rawOdometer !== null && rawOdometer !== '') {
    const kmNum = Number(rawOdometer);
    if (!Number.isInteger(kmNum) || kmNum < 0) {
      return sendValidationError(res, 'Kilometer (odometerKm) must be a non-negative integer');
    }
  }

  const rawIncludeTax = includeTax ?? billingObject.includeTax;
  if (rawIncludeTax !== undefined && typeof rawIncludeTax !== 'boolean' && !['true', 'false'].includes(String(rawIncludeTax).toLowerCase())) {
    return sendValidationError(res, 'includeTax must be a boolean');
  }

  const resolvedComplaint = customerComplaint ?? comments ?? billingObject.customerComplaint;
  if (resolvedComplaint && typeof resolvedComplaint === 'string' && resolvedComplaint.length > 500) {
    return sendValidationError(res, 'Comments must not exceed 500 characters');
  }

  if (additionalNotes && typeof additionalNotes === 'string' && additionalNotes.length > 500) {
    return sendValidationError(res, 'additionalNotes must not exceed 500 characters');
  }

  if (customerInfo && typeof customerInfo.address === 'string' && customerInfo.address.length > 200) {
    return sendValidationError(res, 'customer address must not exceed 200 characters');
  }

  if (billing && typeof billing.discountReason === 'string' && billing.discountReason.length > 200) {
    return sendValidationError(res, 'discountReason must not exceed 200 characters');
  }

  return next();
};

const validateUpdateJobCardPayload = (req, res, next) => {
  const { expectedDeliveryAt, serviceItems, vehicleInfo, customerInfo, billing, photoCategories, deletedMediaIds } = req.body || {};
  const billingObject = isPlainObject(billing) ? billing : {};
  const resolvedExpectedDeliveryAt = expectedDeliveryAt ?? billingObject.expectedDeliveryAt;
  const customerApproval = req.body.customer_approval
    ?? req.body.customerApproval
    ?? billingObject.customer_approval
    ?? billingObject.customerApproval;

  if (resolvedExpectedDeliveryAt !== undefined) {
    if (!isNonEmptyString(resolvedExpectedDeliveryAt)) {
      return sendValidationError(res, 'expectedDeliveryAt must be a valid date time');
    }
    const deliveryDate = new Date(resolvedExpectedDeliveryAt);
    if (Number.isNaN(deliveryDate.getTime())) {
      return sendValidationError(res, 'expectedDeliveryAt must be a valid date time');
    }
  }

  if (serviceItems !== undefined) {
    if (!Array.isArray(serviceItems)) {
      return sendValidationError(res, 'serviceItems must be an array');
    }
    const serviceItemsError = validateServiceItemsList(serviceItems);
    if (serviceItemsError) {
      return sendValidationError(res, serviceItemsError);
    }
  }

  if (vehicleInfo !== undefined && !isPlainObject(vehicleInfo)) {
    return sendValidationError(res, 'vehicleInfo must be an object');
  }

  if (customerInfo !== undefined && !isPlainObject(customerInfo)) {
    return sendValidationError(res, 'customerInfo must be an object');
  }

  const billingError = validateBillingObject(billing);
  if (billingError) {
    return sendValidationError(res, billingError);
  }

  if (photoCategories !== undefined && !Array.isArray(photoCategories)) {
    return sendValidationError(res, 'photoCategories must be an array');
  }

  if (deletedMediaIds !== undefined) {
    if (!Array.isArray(deletedMediaIds)) {
      return sendValidationError(res, 'deletedMediaIds must be an array');
    }
    for (const mid of deletedMediaIds) {
      if (!Number.isInteger(Number(mid)) || Number(mid) <= 0) {
        return sendValidationError(res, 'Each item in deletedMediaIds must be a positive integer ID');
      }
    }
  }

  if (customerApproval !== undefined && customerApproval !== null && customerApproval !== '') {
    const normalizedApproval = String(customerApproval).trim().toUpperCase();
    if (!CUSTOMER_APPROVAL_VALUES.has(normalizedApproval)) {
      return sendValidationError(res, 'customer_approval must be yes or no');
    }
  }

  const { customerComplaint, comments, additionalNotes, odometerKm, includeTax } = req.body || {};
  const rawOdometer = odometerKm ?? (isPlainObject(vehicleInfo) ? (vehicleInfo.odometerKm ?? vehicleInfo.kilometer) : undefined);
  if (rawOdometer !== undefined && rawOdometer !== null && rawOdometer !== '') {
    const kmNum = Number(rawOdometer);
    if (!Number.isInteger(kmNum) || kmNum < 0) {
      return sendValidationError(res, 'Kilometer (odometerKm) must be a non-negative integer');
    }
  }

  const rawIncludeTax = includeTax ?? billingObject.includeTax;
  if (rawIncludeTax !== undefined && typeof rawIncludeTax !== 'boolean' && !['true', 'false'].includes(String(rawIncludeTax).toLowerCase())) {
    return sendValidationError(res, 'includeTax must be a boolean');
  }

  const resolvedComplaint = customerComplaint ?? comments ?? billingObject.customerComplaint;
  if (resolvedComplaint && typeof resolvedComplaint === 'string' && resolvedComplaint.length > 500) {
    return sendValidationError(res, 'Comments must not exceed 500 characters');
  }

  if (additionalNotes && typeof additionalNotes === 'string' && additionalNotes.length > 500) {
    return sendValidationError(res, 'additionalNotes must not exceed 500 characters');
  }

  if (customerInfo && typeof customerInfo.address === 'string' && customerInfo.address.length > 200) {
    return sendValidationError(res, 'customer address must not exceed 200 characters');
  }

  if (billing && typeof billing.discountReason === 'string' && billing.discountReason.length > 200) {
    return sendValidationError(res, 'discountReason must not exceed 200 characters');
  }

  return next();
};

module.exports = {
  normalizeCreateJobCardPayload,
  validateIdParam,
  validateCreateJobCardPayload,
  validateUpdateJobCardPayload
};
