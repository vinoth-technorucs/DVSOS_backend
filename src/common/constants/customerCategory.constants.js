const CUSTOMER_CATEGORIES = {
  SPECIAL: 'SPECIAL',
  NORMAL: 'NORMAL',
  PROBLEMATIC: 'PROBLEMATIC'
};

const VALID_CUSTOMER_CATEGORIES = Object.values(CUSTOMER_CATEGORIES);

const CUSTOMER_CATEGORY_LABELS = {
  SPECIAL: 'Priority',
  NORMAL: 'Regular',
  PROBLEMATIC: 'Watchlist'
};

const DISCOUNT_TYPES = {
  NONE: 'NONE',
  PERCENTAGE: 'PERCENTAGE',
  FIXED: 'FIXED'
};

const VALID_DISCOUNT_TYPES = Object.values(DISCOUNT_TYPES);

const PRICING_SOURCES = {
  CATEGORY_RULE: 'CATEGORY_RULE',
  CUSTOMER_OVERRIDE: 'CUSTOMER_OVERRIDE',
  ADMIN_OVERRIDE: 'ADMIN_OVERRIDE'
};

const LOCKED_BILLING_STATUSES = ['PAYMENT_DONE', 'DELIVERED', 'REJECTED'];

const DEFAULT_TAX_SETTING_KEY = 'default_tax_rate';

const normalizeCustomerCategory = (value) => {
  const normalized = String(value || '').trim().toUpperCase();
  if (VALID_CUSTOMER_CATEGORIES.includes(normalized)) {
    return normalized;
  }
  return CUSTOMER_CATEGORIES.NORMAL;
};

const getCustomerCategoryLabel = (code) => {
  const normalized = normalizeCustomerCategory(code);
  return CUSTOMER_CATEGORY_LABELS[normalized] || 'Regular';
};

module.exports = {
  CUSTOMER_CATEGORIES,
  VALID_CUSTOMER_CATEGORIES,
  CUSTOMER_CATEGORY_LABELS,
  DISCOUNT_TYPES,
  VALID_DISCOUNT_TYPES,
  PRICING_SOURCES,
  LOCKED_BILLING_STATUSES,
  DEFAULT_TAX_SETTING_KEY,
  normalizeCustomerCategory,
  getCustomerCategoryLabel
};
