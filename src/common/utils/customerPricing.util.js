const {
  CUSTOMER_CATEGORIES,
  DISCOUNT_TYPES,
  PRICING_SOURCES,
  LOCKED_BILLING_STATUSES,
  DEFAULT_TAX_SETTING_KEY,
  normalizeCustomerCategory,
  getCustomerCategoryLabel
} = require('../constants/customerCategory.constants');
const { roundCurrency, computeDiscountAmount, toOptionalNonNegativeNumber } = require('./billing.util');

const normalizeRoleSlug = (roleSlug) => {
  return String(roleSlug || '').trim().toLowerCase().replace(/[-\s]+/g, '_');
};

const isAdminUser = (user) => {
  if (!user) return false;
  const roleSlug = normalizeRoleSlug(user.roleSlug || user.role?.slug || user.role);
  if (roleSlug === 'admin' || roleSlug === 'super_admin') {
    return true;
  }
  return Array.isArray(user.modules) && user.modules.includes('admin');
};

const isBillingLockedStatus = (statusCode) => {
  const code = String(statusCode || '').trim().toUpperCase();
  return LOCKED_BILLING_STATUSES.includes(code);
};

const parseNumericSetting = (rawValue) => {
  if (rawValue === undefined || rawValue === null || rawValue === '') return null;
  const cleaned = String(rawValue).replace(/[^\d.]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const getDefaultTaxRate = async (tx, locationId = null) => {
  if (locationId) {
    const locationSetting = await tx.serviceCenterSetting.findFirst({
      where: {
        locationId: Number(locationId),
        settingKey: DEFAULT_TAX_SETTING_KEY,
        isActive: true
      },
      orderBy: { id: 'desc' },
      select: { settingValue: true }
    });
    const locVal = parseNumericSetting(locationSetting?.settingValue);
    if (locVal !== null && locVal <= 100) {
      return roundCurrency(locVal);
    }
  }

  const globalSetting = await tx.serviceCenterSetting.findFirst({
    where: {
      serviceCenterId: null,
      locationId: null,
      settingKey: DEFAULT_TAX_SETTING_KEY,
      isActive: true
    },
    orderBy: { id: 'desc' },
    select: { settingValue: true }
  });
  const globalVal = parseNumericSetting(globalSetting?.settingValue);
  if (globalVal !== null && globalVal <= 100) {
    return roundCurrency(globalVal);
  }

  if (locationId) {
    const location = await tx.location.findUnique({
      where: { id: Number(locationId) },
      select: { serviceCenter: { select: { tax: true } } }
    });
    const centerTax = parseNumericSetting(location?.serviceCenter?.tax);
    if (centerTax !== null && centerTax <= 100) {
      return roundCurrency(centerTax);
    }
  }

  return 0;
};

const buildDefaultRuleFallback = (categoryCode) => {
  return {
    categoryCode,
    displayName: getCustomerCategoryLabel(categoryCode),
    discountType: DISCOUNT_TYPES.NONE,
    discountValue: 0,
    maxDiscountAmount: null,
    priceMultiplier: 1,
    description: null,
    isActive: true
  };
};

const resolveCustomerPricing = async (tx, customerId, locationId = null) => {
  const customer = await tx.customer.findUnique({
    where: { id: Number(customerId) },
    select: {
      id: true,
      fullName: true,
      locationId: true,
      customerCategory: true,
      categoryNotes: true,
      discountOverride: true
    }
  });

  const effectiveLocationId = locationId || customer?.locationId || null;
  const defaultTaxRate = await getDefaultTaxRate(tx, effectiveLocationId);

  if (!customer) {
    const fallback = buildDefaultRuleFallback(CUSTOMER_CATEGORIES.NORMAL);
    return {
      customerId: null,
      customerCategory: fallback.categoryCode,
      displayName: fallback.displayName,
      categoryNotes: null,
      discountType: DISCOUNT_TYPES.NONE,
      discountValue: 0,
      maxDiscountAmount: null,
      priceMultiplier: 1,
      discountReason: null,
      appliedPricingSource: PRICING_SOURCES.CATEGORY_RULE,
      hasOverride: false,
      overrideId: null,
      defaultTaxRate
    };
  }

  const categoryCode = normalizeCustomerCategory(customer.customerCategory);
  const categoryRule = await tx.customerCategoryRule.findUnique({
    where: { categoryCode }
  });

  const activeCategoryRule = categoryRule && categoryRule.isActive
    ? categoryRule
    : buildDefaultRuleFallback(categoryCode);

  const override = customer.discountOverride && customer.discountOverride.isActive
    ? customer.discountOverride
    : null;

  const baseMultiplier = Number(activeCategoryRule.priceMultiplier ?? 1) || 1;
  const effectiveMultiplier = override && override.priceMultiplier !== null && override.priceMultiplier !== undefined
    ? Number(override.priceMultiplier)
    : baseMultiplier;

  const discountType = override
    ? String(override.discountType || DISCOUNT_TYPES.NONE).toUpperCase()
    : String(activeCategoryRule.discountType || DISCOUNT_TYPES.NONE).toUpperCase();

  const discountValue = override
    ? Number(override.discountValue || 0)
    : Number(activeCategoryRule.discountValue || 0);

  const maxDiscountAmount = override
    ? (override.maxDiscountAmount !== null && override.maxDiscountAmount !== undefined ? Number(override.maxDiscountAmount) : null)
    : (activeCategoryRule.maxDiscountAmount !== null && activeCategoryRule.maxDiscountAmount !== undefined ? Number(activeCategoryRule.maxDiscountAmount) : null);

  const displayName = activeCategoryRule.displayName || getCustomerCategoryLabel(categoryCode);
  const discountReason = override
    ? (override.reason || `Customer override (${displayName})`)
    : (discountType !== DISCOUNT_TYPES.NONE && discountValue > 0 ? `${displayName} category discount` : null);

  return {
    customerId: customer.id,
    customerCategory: categoryCode,
    displayName,
    categoryNotes: customer.categoryNotes || null,
    discountType,
    discountValue: roundCurrency(discountValue),
    maxDiscountAmount: maxDiscountAmount !== null ? roundCurrency(maxDiscountAmount) : null,
    priceMultiplier: Number(effectiveMultiplier.toFixed(2)),
    discountReason,
    appliedPricingSource: override ? PRICING_SOURCES.CUSTOMER_OVERRIDE : PRICING_SOURCES.CATEGORY_RULE,
    hasOverride: Boolean(override),
    overrideId: override ? override.id : null,
    defaultTaxRate
  };
};

const applyMultiplierToPrice = (basePrice, priceMultiplier = 1) => {
  const safeBase = Math.max(0, Number(basePrice) || 0);
  const safeMultiplier = Math.max(0.1, Number(priceMultiplier) || 1);
  return roundCurrency(safeBase * safeMultiplier);
};

const calculateAuthoritativeBilling = ({
  services = [],
  pricingProfile = {},
  taxRate = undefined,
  adminOverrides = null,
  allowAdminOverrides = false
}) => {
  const safeMultiplier = Number(pricingProfile.priceMultiplier ?? 1) || 1;
  const effectiveTaxRateInput = allowAdminOverrides && adminOverrides?.taxRate !== undefined
    ? toOptionalNonNegativeNumber(adminOverrides.taxRate, 'taxRate')
    : undefined;
  const effectiveTaxRate = roundCurrency(
    effectiveTaxRateInput !== undefined
      ? effectiveTaxRateInput
      : (taxRate !== undefined ? Number(taxRate) : Number(pricingProfile.defaultTaxRate || 0))
  );

  let hasAdminOverride = false;

  const pricedServices = services.map((service) => {
    const rawBase = service.basePrice !== undefined && service.basePrice !== null
      ? Number(service.basePrice)
      : Number(service.defaultPrice ?? service.price ?? 0);
    const basePrice = roundCurrency(Math.max(0, rawBase));
    const autoUnitPrice = applyMultiplierToPrice(basePrice, safeMultiplier);
    const hasCustomPrice = allowAdminOverrides
      && service.price !== undefined
      && service.price !== null
      && Number(service.price) !== autoUnitPrice;

    if (hasCustomPrice) {
      hasAdminOverride = true;
    }

    const price = hasCustomPrice
      ? roundCurrency(Math.max(0, Number(service.price)))
      : autoUnitPrice;
    const quantity = Math.max(1, Number(service.quantity || 1) || 1);

    return {
      ...service,
      basePrice,
      price,
      quantity,
      lineTotal: roundCurrency(price * quantity),
      baseLineTotal: roundCurrency(basePrice * quantity)
    };
  });

  const billableServices = pricedServices.filter((s) => !s.isExcludedFromBill);
  const computedSubtotal = roundCurrency(
    billableServices.reduce((sum, s) => sum + (Number(s.price) * Number(s.quantity || 1)), 0)
  );
  const baseSubtotal = roundCurrency(
    billableServices.reduce((sum, s) => sum + (Number(s.basePrice) * Number(s.quantity || 1)), 0)
  );

  const rawOverrideSubtotal = allowAdminOverrides
    ? toOptionalNonNegativeNumber(adminOverrides?.serviceSubtotal ?? adminOverrides?.serviceCharges ?? adminOverrides?.subtotal, 'serviceSubtotal')
    : undefined;
  if (rawOverrideSubtotal !== undefined) hasAdminOverride = true;
  const serviceSubtotal = roundCurrency(rawOverrideSubtotal !== undefined ? rawOverrideSubtotal : computedSubtotal);

  const discountType = String(pricingProfile.discountType || DISCOUNT_TYPES.NONE).toUpperCase();
  const discountValue = roundCurrency(Number(pricingProfile.discountValue || 0));
  const maxDiscountAmount = pricingProfile.maxDiscountAmount !== null && pricingProfile.maxDiscountAmount !== undefined
    ? roundCurrency(Number(pricingProfile.maxDiscountAmount))
    : null;

  const autoDiscountAmount = computeDiscountAmount(serviceSubtotal, discountType, discountValue, maxDiscountAmount);
  const rawOverrideDiscount = allowAdminOverrides
    ? toOptionalNonNegativeNumber(adminOverrides?.discountAmount ?? adminOverrides?.discount, 'discountAmount')
    : undefined;
  if (rawOverrideDiscount !== undefined) hasAdminOverride = true;

  const discountAmount = roundCurrency(
    rawOverrideDiscount !== undefined
      ? Math.min(serviceSubtotal, rawOverrideDiscount)
      : autoDiscountAmount
  );

  const taxableAmount = Math.max(0, roundCurrency(serviceSubtotal - discountAmount));
  const autoTaxAmount = roundCurrency((taxableAmount * effectiveTaxRate) / 100);
  const rawOverrideTax = allowAdminOverrides
    ? toOptionalNonNegativeNumber(adminOverrides?.taxAmount, 'taxAmount')
    : undefined;
  if (rawOverrideTax !== undefined) hasAdminOverride = true;
  const taxAmount = roundCurrency(rawOverrideTax !== undefined ? rawOverrideTax : autoTaxAmount);

  const rawOverrideFinal = allowAdminOverrides
    ? toOptionalNonNegativeNumber(adminOverrides?.finalAmount, 'finalAmount')
    : undefined;
  if (rawOverrideFinal !== undefined) hasAdminOverride = true;
  const finalAmount = roundCurrency(rawOverrideFinal !== undefined ? rawOverrideFinal : taxableAmount + taxAmount);

  if (effectiveTaxRateInput !== undefined) hasAdminOverride = true;

  const discountReason = allowAdminOverrides && adminOverrides?.discountReason !== undefined
    ? (String(adminOverrides.discountReason || '').trim() || null)
    : (pricingProfile.discountReason || null);

  return {
    services: pricedServices,
    baseSubtotal,
    serviceSubtotal,
    discountType,
    discountValue,
    maxDiscountAmount,
    discountAmount,
    discountReason,
    taxableAmount,
    taxRate: effectiveTaxRate,
    taxAmount,
    finalAmount,
    priceMultiplier: Number(safeMultiplier.toFixed(2)),
    customerCategoryCode: normalizeCustomerCategory(pricingProfile.customerCategory),
    customerCategoryLabel: pricingProfile.displayName || getCustomerCategoryLabel(pricingProfile.customerCategory),
    appliedPricingSource: hasAdminOverride
      ? PRICING_SOURCES.ADMIN_OVERRIDE
      : (pricingProfile.appliedPricingSource || PRICING_SOURCES.CATEGORY_RULE)
  };
};

const formatDiscountSummary = (discountType, discountValue, maxDiscountAmount = null) => {
  const type = String(discountType || DISCOUNT_TYPES.NONE).toUpperCase();
  const value = roundCurrency(Number(discountValue || 0));
  if (type === DISCOUNT_TYPES.NONE || value <= 0) {
    return 'No discount';
  }
  if (type === DISCOUNT_TYPES.PERCENTAGE) {
    const capSuffix = maxDiscountAmount !== null && maxDiscountAmount !== undefined
      ? ` (max ₹${roundCurrency(maxDiscountAmount)})`
      : '';
    return `${value}% off${capSuffix}`;
  }
  return `₹${value} off`;
};

const sanitizePricingMetaForRole = (pricingMeta, user) => {
  if (!pricingMeta) return null;
  if (isAdminUser(user)) {
    return pricingMeta;
  }
  return {
    customerCategory: pricingMeta.customerCategory || pricingMeta.customerCategoryCode || CUSTOMER_CATEGORIES.NORMAL,
    customerCategoryLabel: pricingMeta.customerCategoryLabel || pricingMeta.displayName || getCustomerCategoryLabel(pricingMeta.customerCategory || pricingMeta.customerCategoryCode),
    discountType: pricingMeta.discountType || DISCOUNT_TYPES.NONE,
    discountValue: pricingMeta.discountValue ?? 0,
    discountAmount: pricingMeta.discountAmount ?? 0,
    discountReason: pricingMeta.discountReason || null,
    isBillingLockedForRole: true
  };
};

module.exports = {
  isAdminUser,
  isBillingLockedStatus,
  getDefaultTaxRate,
  resolveCustomerPricing,
  applyMultiplierToPrice,
  calculateAuthoritativeBilling,
  formatDiscountSummary,
  sanitizePricingMetaForRole
};
