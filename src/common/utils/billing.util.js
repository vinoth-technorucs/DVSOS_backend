const createBillingError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const roundCurrency = (value) => Number((Number(value) || 0).toFixed(2));

const toOptionalNonNegativeNumber = (value, fieldName = 'Value') => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw createBillingError(400, `${fieldName} must be a non-negative number`);
  }

  return parsed;
};

const calculateBillingSummary = (billingInput = {}, computedSubtotal = 0, defaultTaxRate = 0) => {
  const billing = billingInput && typeof billingInput === 'object' ? billingInput : {};
  const fallbackSubtotal = Math.max(0, Number(computedSubtotal) || 0);
  const rawSubtotal = toOptionalNonNegativeNumber(
    billing.serviceSubtotal ?? billing.serviceCharges ?? billing.subtotal,
    'serviceSubtotal'
  );
  const serviceSubtotal = roundCurrency(rawSubtotal !== undefined ? rawSubtotal : fallbackSubtotal);

  const rawDiscount = toOptionalNonNegativeNumber(
    billing.discountAmount ?? billing.discount,
    'discountAmount'
  );
  const discountAmount = roundCurrency(rawDiscount !== undefined ? rawDiscount : 0);

  if (discountAmount > serviceSubtotal) {
    throw createBillingError(400, 'Discount amount cannot exceed the service subtotal');
  }

  const rawTaxRate = toOptionalNonNegativeNumber(billing.taxRate, 'taxRate');
  const taxRate = roundCurrency(rawTaxRate !== undefined ? rawTaxRate : Math.max(0, Number(defaultTaxRate) || 0));

  const taxableAmount = Math.max(0, roundCurrency(serviceSubtotal - discountAmount));
  const rawTaxAmount = toOptionalNonNegativeNumber(billing.taxAmount, 'taxAmount');
  const taxAmount = roundCurrency(rawTaxAmount !== undefined ? rawTaxAmount : (taxableAmount * taxRate) / 100);

  const rawFinalAmount = toOptionalNonNegativeNumber(billing.finalAmount, 'finalAmount');
  const finalAmount = roundCurrency(rawFinalAmount !== undefined ? rawFinalAmount : taxableAmount + taxAmount);

  const rawReason = billing.discountReason;
  const discountReason = rawReason === undefined || rawReason === null
    ? undefined
    : String(rawReason).trim() || null;

  return {
    serviceSubtotal,
    taxRate,
    taxAmount,
    discountAmount,
    finalAmount,
    discountReason
  };
};

module.exports = {
  roundCurrency,
  toOptionalNonNegativeNumber,
  calculateBillingSummary
};
