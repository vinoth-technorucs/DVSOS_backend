const prisma = require('../../config/db');
const repo = require('./customerPricing.repository');
const { createAuditLog, buildChangeDetails } = require('../../common/utils/audit.util');
const {
  VALID_CUSTOMER_CATEGORIES,
  getCustomerCategoryLabel,
  normalizeCustomerCategory,
  PRICING_SOURCES
} = require('../../common/constants/customerCategory.constants');
const {
  isAdminUser,
  isBillingLockedStatus,
  getDefaultTaxRate,
  resolveCustomerPricing,
  calculateAuthoritativeBilling,
  formatDiscountSummary,
  sanitizePricingMetaForRole
} = require('../../common/utils/customerPricing.util');
const { roundCurrency } = require('../../common/utils/billing.util');

const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const formatCategoryRule = (rule, user) => {
  const admin = isAdminUser(user);
  const base = {
    id: rule.id,
    categoryCode: rule.categoryCode,
    displayName: rule.displayName || getCustomerCategoryLabel(rule.categoryCode),
    discountType: rule.discountType,
    discountValue: Number(rule.discountValue || 0),
    maxDiscountAmount: rule.maxDiscountAmount !== null && rule.maxDiscountAmount !== undefined ? Number(rule.maxDiscountAmount) : null,
    discountSummary: formatDiscountSummary(rule.discountType, rule.discountValue, rule.maxDiscountAmount),
    description: rule.description || null,
    isActive: rule.isActive,
    updatedAt: rule.updatedAt
  };

  if (admin) {
    base.priceMultiplier = Number(rule.priceMultiplier ?? 1);
  }

  return base;
};

const formatCustomerDiscount = (discount) => {
  const categoryCode = normalizeCustomerCategory(discount.customer?.customerCategory);
  return {
    id: discount.id,
    customerId: discount.customerId,
    customer: discount.customer
      ? {
        ...discount.customer,
        customerCategory: categoryCode,
        customerCategoryLabel: getCustomerCategoryLabel(categoryCode)
      }
      : null,
    discountType: discount.discountType,
    discountValue: Number(discount.discountValue || 0),
    maxDiscountAmount: discount.maxDiscountAmount !== null && discount.maxDiscountAmount !== undefined ? Number(discount.maxDiscountAmount) : null,
    discountSummary: formatDiscountSummary(discount.discountType, discount.discountValue, discount.maxDiscountAmount),
    priceMultiplier: discount.priceMultiplier !== null && discount.priceMultiplier !== undefined ? Number(discount.priceMultiplier) : null,
    reason: discount.reason || null,
    isActive: discount.isActive,
    createdBy: discount.createdBy || null,
    modifiedBy: discount.modifiedBy || null,
    createdAt: discount.createdAt,
    updatedAt: discount.updatedAt
  };
};

const getCategoryRules = async (user) => {
  const rules = await repo.listCategoryRules();
  return rules.map((r) => formatCategoryRule(r, user));
};

const updateCategoryRule = async (categoryCode, payload, user) => {
  const normalizedCode = normalizeCustomerCategory(categoryCode);
  const existing = await repo.findCategoryRuleByCode(normalizedCode);

  const data = {
    displayName: payload.displayName ? String(payload.displayName).trim() : (existing?.displayName || getCustomerCategoryLabel(normalizedCode)),
    discountType: String(payload.discountType || 'NONE').toUpperCase(),
    discountValue: roundCurrency(Number(payload.discountValue || 0)),
    maxDiscountAmount: payload.maxDiscountAmount !== undefined && payload.maxDiscountAmount !== null && payload.maxDiscountAmount !== ''
      ? roundCurrency(Number(payload.maxDiscountAmount))
      : null,
    priceMultiplier: payload.priceMultiplier !== undefined && payload.priceMultiplier !== null && payload.priceMultiplier !== ''
      ? Number(Number(payload.priceMultiplier).toFixed(2))
      : Number(existing?.priceMultiplier ?? 1),
    description: payload.description !== undefined ? (String(payload.description || '').trim() || null) : (existing?.description || null),
    isActive: payload.isActive !== undefined ? payload.isActive : (existing?.isActive ?? true),
    modifiedById: user?.userId || null,
    ...(!existing ? { createdById: user?.userId || null } : {})
  };

  if (data.discountType === 'NONE') {
    data.discountValue = 0;
    data.maxDiscountAmount = null;
  }

  return prisma.$transaction(async (tx) => {
    const saved = await repo.upsertCategoryRule(normalizedCode, data, tx);

    await createAuditLog(tx, {
      moduleCode: 'customer-pricing',
      moduleName: 'Customer Pricing & Discounts',
      tableName: 'customer_category_rules',
      recordId: saved.id,
      actionType: existing ? 'UPDATE' : 'CREATE',
      performedByUserId: user?.userId,
      recordName: saved.displayName,
      comments: `Category pricing rule ${existing ? 'updated' : 'created'} for ${saved.categoryCode}`,
      details: existing ? buildChangeDetails(existing, saved, Object.keys(data)) : []
    });

    return formatCategoryRule(saved, user);
  });
};

const listCustomerDiscounts = async (query) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const search = String(query.search || '').trim();
  const category = query.category && VALID_CUSTOMER_CATEGORIES.includes(String(query.category).toUpperCase())
    ? String(query.category).toUpperCase()
    : '';

  let isActive;
  if (query.status === 'active') isActive = true;
  if (query.status === 'inactive') isActive = false;

  const { discounts, total } = await repo.listCustomerDiscounts({ page, limit, search, category, isActive });

  return {
    discounts: discounts.map(formatCustomerDiscount),
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  };
};

const getCustomerPricingProfile = async (customerId, user) => {
  const profile = await resolveCustomerPricing(prisma, customerId, user?.locationId || null);
  if (!profile.customerId) {
    throw createHttpError(404, 'Customer not found');
  }

  if (isAdminUser(user)) {
    return {
      ...profile,
      discountSummary: formatDiscountSummary(profile.discountType, profile.discountValue, profile.maxDiscountAmount)
    };
  }

  return {
    customerId: profile.customerId,
    customerCategory: profile.customerCategory,
    displayName: profile.displayName,
    discountType: profile.discountType,
    discountValue: profile.discountValue,
    discountSummary: formatDiscountSummary(profile.discountType, profile.discountValue, profile.maxDiscountAmount),
    discountReason: profile.discountReason,
    defaultTaxRate: profile.defaultTaxRate,
    hasOverride: profile.hasOverride
  };
};

const createCustomerDiscount = async (payload, user) => {
  const customerId = Number(payload.customerId);
  const customer = await repo.findCustomerBasicById(customerId);
  if (!customer) {
    throw createHttpError(404, 'Customer not found');
  }

  const existing = await repo.findCustomerDiscountByCustomerId(customerId);
  if (existing) {
    throw createHttpError(409, 'A customer-specific discount already exists for this customer. Please edit it instead.');
  }

  const discountType = String(payload.discountType || 'NONE').toUpperCase();
  const data = {
    customerId,
    discountType,
    discountValue: discountType === 'NONE' ? 0 : roundCurrency(Number(payload.discountValue || 0)),
    maxDiscountAmount: discountType === 'PERCENTAGE' && payload.maxDiscountAmount !== undefined && payload.maxDiscountAmount !== null && payload.maxDiscountAmount !== ''
      ? roundCurrency(Number(payload.maxDiscountAmount))
      : null,
    priceMultiplier: payload.priceMultiplier !== undefined && payload.priceMultiplier !== null && payload.priceMultiplier !== ''
      ? Number(Number(payload.priceMultiplier).toFixed(2))
      : null,
    reason: String(payload.reason || '').trim() || null,
    isActive: payload.isActive !== undefined ? payload.isActive : true,
    createdById: user?.userId || null,
    modifiedById: user?.userId || null
  };

  return prisma.$transaction(async (tx) => {
    if (payload.customerCategory && VALID_CUSTOMER_CATEGORIES.includes(String(payload.customerCategory).toUpperCase())) {
      await repo.updateCustomerCategory(customerId, {
        customerCategory: String(payload.customerCategory).toUpperCase(),
        modifiedById: user?.userId || null
      }, tx);
    }

    const created = await repo.createCustomerDiscount(data, tx);

    await createAuditLog(tx, {
      moduleCode: 'customer-pricing',
      moduleName: 'Customer Pricing & Discounts',
      tableName: 'customer_discounts',
      recordId: created.id,
      actionType: 'CREATE',
      performedByUserId: user?.userId,
      recordName: customer.fullName,
      locationId: customer.locationId,
      comments: `Customer-specific discount created for ${customer.fullName}`
    });

    return formatCustomerDiscount(created);
  });
};

const updateCustomerDiscount = async (id, payload, user) => {
  const existing = await repo.findCustomerDiscountById(id);
  if (!existing) {
    throw createHttpError(404, 'Customer discount override not found');
  }

  const discountType = String(payload.discountType || existing.discountType || 'NONE').toUpperCase();
  const data = {
    discountType,
    discountValue: discountType === 'NONE' ? 0 : roundCurrency(Number(payload.discountValue ?? existing.discountValue ?? 0)),
    maxDiscountAmount: discountType === 'PERCENTAGE'
      ? (payload.maxDiscountAmount !== undefined
        ? (payload.maxDiscountAmount === null || payload.maxDiscountAmount === '' ? null : roundCurrency(Number(payload.maxDiscountAmount)))
        : existing.maxDiscountAmount)
      : null,
    priceMultiplier: payload.priceMultiplier !== undefined
      ? (payload.priceMultiplier === null || payload.priceMultiplier === '' ? null : Number(Number(payload.priceMultiplier).toFixed(2)))
      : existing.priceMultiplier,
    reason: payload.reason !== undefined ? (String(payload.reason || '').trim() || null) : existing.reason,
    isActive: payload.isActive !== undefined ? payload.isActive : existing.isActive,
    modifiedById: user?.userId || null
  };

  return prisma.$transaction(async (tx) => {
    if (payload.customerCategory && VALID_CUSTOMER_CATEGORIES.includes(String(payload.customerCategory).toUpperCase())) {
      await repo.updateCustomerCategory(existing.customerId, {
        customerCategory: String(payload.customerCategory).toUpperCase(),
        modifiedById: user?.userId || null
      }, tx);
    }

    const updated = await repo.updateCustomerDiscount(existing.id, data, tx);

    await createAuditLog(tx, {
      moduleCode: 'customer-pricing',
      moduleName: 'Customer Pricing & Discounts',
      tableName: 'customer_discounts',
      recordId: updated.id,
      actionType: 'UPDATE',
      performedByUserId: user?.userId,
      recordName: existing.customer?.fullName || `Customer #${existing.customerId}`,
      locationId: existing.customer?.locationId || null,
      comments: 'Customer-specific discount updated',
      details: buildChangeDetails(existing, updated, Object.keys(data))
    });

    return formatCustomerDiscount(updated);
  });
};

const deleteCustomerDiscount = async (id, user) => {
  const existing = await repo.findCustomerDiscountById(id);
  if (!existing) {
    throw createHttpError(404, 'Customer discount override not found');
  }

  return prisma.$transaction(async (tx) => {
    await repo.deleteCustomerDiscount(existing.id, tx);

    await createAuditLog(tx, {
      moduleCode: 'customer-pricing',
      moduleName: 'Customer Pricing & Discounts',
      tableName: 'customer_discounts',
      recordId: existing.id,
      actionType: 'DELETE',
      performedByUserId: user?.userId,
      recordName: existing.customer?.fullName || `Customer #${existing.customerId}`,
      locationId: existing.customer?.locationId || null,
      comments: 'Customer-specific discount override deleted'
    });

    return { id: existing.id, deleted: true };
  });
};

const assignCustomerCategory = async (customerId, payload, user) => {
  const existing = await repo.findCustomerBasicById(customerId);
  if (!existing) {
    throw createHttpError(404, 'Customer not found');
  }

  const nextCategory = normalizeCustomerCategory(payload.customerCategory);
  const data = {
    customerCategory: nextCategory,
    categoryNotes: payload.categoryNotes !== undefined
      ? (String(payload.categoryNotes || '').trim() || null)
      : existing.categoryNotes,
    modifiedById: user?.userId || null
  };

  return prisma.$transaction(async (tx) => {
    const updated = await repo.updateCustomerCategory(customerId, data, tx);

    await createAuditLog(tx, {
      moduleCode: 'customers',
      moduleName: 'Customers',
      tableName: 'customers',
      recordId: updated.id,
      actionType: 'UPDATE',
      performedByUserId: user?.userId,
      recordName: updated.fullName,
      locationId: updated.locationId,
      comments: `Customer category updated to ${getCustomerCategoryLabel(nextCategory)}`,
      details: buildChangeDetails(existing, updated, ['customerCategory', 'categoryNotes'])
    });

    return {
      ...updated,
      customerCategoryLabel: getCustomerCategoryLabel(updated.customerCategory)
    };
  });
};

const getTaxSettings = async (locationId = null) => {
  const taxRate = await getDefaultTaxRate(prisma, locationId);
  const setting = await repo.findTaxSetting(locationId);
  return {
    taxRate,
    locationId: locationId ? Number(locationId) : null,
    updatedAt: setting?.updatedAt || null
  };
};

const updateTaxSettings = async (payload, user) => {
  const taxRate = roundCurrency(Number(payload.taxRate));
  const locationId = payload.locationId ? Number(payload.locationId) : null;

  return prisma.$transaction(async (tx) => {
    const saved = await repo.upsertTaxSetting({
      taxRate,
      locationId,
      userId: user?.userId || null
    }, tx);

    await createAuditLog(tx, {
      moduleCode: 'customer-pricing',
      moduleName: 'Customer Pricing & Discounts',
      tableName: 'service_center_settings',
      recordId: saved.id,
      actionType: 'UPDATE',
      performedByUserId: user?.userId,
      recordName: 'default_tax_rate',
      locationId,
      comments: `Default tax rate updated to ${taxRate}%`
    });

    return {
      taxRate,
      locationId,
      updatedAt: saved.updatedAt
    };
  });
};

const previewJobCardPricing = async (payload, user) => {
  const customerId = Number(payload.customerId);
  const admin = isAdminUser(user);
  const locationId = payload.locationId ? Number(payload.locationId) : (user?.locationId || null);

  if (payload.jobCardId) {
    const existingJc = await repo.findJobCardForPreview(payload.jobCardId);
    if (existingJc && isBillingLockedStatus(existingJc.currentStatus?.statusCode)) {
      const services = existingJc.services.map((s) => ({
        id: s.id,
        serviceItemId: s.serviceItemId,
        serviceName: s.serviceName,
        price: Number(s.price),
        ...(admin ? { basePrice: Number(s.basePrice ?? s.price) } : {}),
        quantity: s.quantity,
        lineTotal: roundCurrency(Number(s.price) * s.quantity),
        isAdditional: s.isAdditional,
        isExcludedFromBill: s.serviceStatus?.statusCode === 'REJECTED' || s.approvalStatus?.statusCode === 'REJECTED'
      }));
      const serviceSubtotal = Number(existingJc.serviceSubtotal ?? 0);
      const discountAmount = Number(existingJc.discountAmount ?? 0);
      const taxRate = Number(existingJc.taxRate ?? 0);
      const taxAmount = Number(existingJc.taxAmount ?? 0);
      const finalAmount = Number(existingJc.finalAmount ?? existingJc.totalEstimate ?? 0);

      return {
        isSnapshotLocked: true,
        services,
        serviceSubtotal,
        discountType: existingJc.discountType || 'NONE',
        discountValue: Number(existingJc.discountValue ?? 0),
        discountAmount,
        discountReason: existingJc.discountReason || null,
        taxableAmount: Math.max(0, roundCurrency(serviceSubtotal - discountAmount)),
        taxRate,
        taxAmount,
        finalAmount,
        pricingMeta: sanitizePricingMetaForRole({
          customerCategory: existingJc.customerCategoryCode || 'NORMAL',
          customerCategoryLabel: getCustomerCategoryLabel(existingJc.customerCategoryCode || 'NORMAL'),
          priceMultiplier: Number(existingJc.priceMultiplier ?? 1),
          discountType: existingJc.discountType || 'NONE',
          discountValue: Number(existingJc.discountValue ?? 0),
          discountAmount,
          discountReason: existingJc.discountReason || null,
          appliedPricingSource: existingJc.appliedPricingSource || PRICING_SOURCES.CATEGORY_RULE,
          isBillingLockedForRole: !admin
        }, user)
      };
    }
  }

  const profile = await resolveCustomerPricing(prisma, customerId, locationId);
  const rawItems = Array.isArray(payload.serviceItems) ? payload.serviceItems : [];
  const itemIds = rawItems
    .map((i) => Number(i.serviceItemId ?? i.id))
    .filter((id) => Number.isInteger(id) && id > 0);
  const dbItems = await repo.findServiceItemsByIds(Array.from(new Set(itemIds)));
  const dbItemMap = new Map(dbItems.map((item) => [item.id, item]));

  const normalizedServices = rawItems.map((item) => {
    const serviceItemId = Number(item.serviceItemId ?? item.id);
    const dbItem = dbItemMap.get(serviceItemId);
    const basePrice = item.basePrice !== undefined && item.basePrice !== null
      ? Number(item.basePrice)
      : Number(dbItem?.defaultPrice ?? item.defaultPrice ?? item.price ?? 0);

    return {
      jobCardServiceId: item.jobCardServiceId || null,
      serviceItemId,
      serviceName: item.serviceName || item.name || dbItem?.name || 'Service',
      basePrice,
      price: admin && item.price !== undefined && item.price !== null ? Number(item.price) : undefined,
      quantity: Math.max(1, Number(item.quantity || 1) || 1),
      isExcludedFromBill: Boolean(item.isExcludedFromBill)
    };
  });

  const includeTax = payload.includeTax !== false;
  const computed = calculateAuthoritativeBilling({
    services: normalizedServices,
    pricingProfile: profile,
    taxRate: includeTax ? profile.defaultTaxRate : 0,
    adminOverrides: admin ? (payload.adminOverrides || null) : null,
    allowAdminOverrides: admin
  });

  return {
    isSnapshotLocked: false,
    includeTax,
    defaultTaxRate: profile.defaultTaxRate,
    services: computed.services.map((s) => ({
      jobCardServiceId: s.jobCardServiceId,
      serviceItemId: s.serviceItemId,
      serviceName: s.serviceName,
      quantity: s.quantity,
      price: s.price,
      lineTotal: s.lineTotal,
      isExcludedFromBill: s.isExcludedFromBill,
      ...(admin ? { basePrice: s.basePrice, baseLineTotal: s.baseLineTotal } : {})
    })),
    ...(admin ? { baseSubtotal: computed.baseSubtotal } : {}),
    serviceSubtotal: computed.serviceSubtotal,
    discountType: computed.discountType,
    discountValue: computed.discountValue,
    discountAmount: computed.discountAmount,
    discountReason: computed.discountReason,
    discountSummary: formatDiscountSummary(computed.discountType, computed.discountValue, computed.maxDiscountAmount),
    taxableAmount: computed.taxableAmount,
    taxRate: computed.taxRate,
    taxAmount: computed.taxAmount,
    finalAmount: computed.finalAmount,
    pricingMeta: sanitizePricingMetaForRole({
      customerCategory: computed.customerCategoryCode,
      customerCategoryLabel: computed.customerCategoryLabel,
      priceMultiplier: computed.priceMultiplier,
      discountType: computed.discountType,
      discountValue: computed.discountValue,
      discountAmount: computed.discountAmount,
      discountReason: computed.discountReason,
      appliedPricingSource: computed.appliedPricingSource,
      hasOverride: profile.hasOverride,
      isBillingLockedForRole: !admin
    }, user)
  };
};

const getFinancialSummary = async (query) => {
  const filters = {
    startDate: query.startDate || undefined,
    endDate: query.endDate || undefined,
    locationId: query.locationId || undefined,
    category: query.category && VALID_CUSTOMER_CATEGORIES.includes(String(query.category).toUpperCase())
      ? String(query.category).toUpperCase()
      : undefined,
    status: query.status || undefined
  };

  const rows = await repo.getInvoicesForSummary(filters);

  let grossSubtotal = 0;
  let totalDiscounts = 0;
  let totalTax = 0;
  let netRevenue = 0;
  let collectedAmount = 0;
  let pendingAmount = 0;
  let paidCount = 0;
  let pendingCount = 0;

  const categoryMap = {
    SPECIAL: { categoryCode: 'SPECIAL', displayName: 'Priority', invoiceCount: 0, grossSubtotal: 0, totalDiscounts: 0, totalTax: 0, netRevenue: 0 },
    NORMAL: { categoryCode: 'NORMAL', displayName: 'Regular', invoiceCount: 0, grossSubtotal: 0, totalDiscounts: 0, totalTax: 0, netRevenue: 0 },
    PROBLEMATIC: { categoryCode: 'PROBLEMATIC', displayName: 'Watchlist', invoiceCount: 0, grossSubtotal: 0, totalDiscounts: 0, totalTax: 0, netRevenue: 0 }
  };

  for (const row of rows) {
    const subtotal = Number(row.serviceSubtotal ?? row.totalEstimate ?? 0);
    const discount = Number(row.discountAmount ?? 0);
    const tax = Number(row.taxAmount ?? 0);
    const finalAmt = Number(row.finalAmount ?? row.totalEstimate ?? 0);
    const isPaid = Boolean(row.paymentDoneAt);
    const cat = normalizeCustomerCategory(row.customerCategoryCode || row.customer?.customerCategory);

    grossSubtotal += subtotal;
    totalDiscounts += discount;
    totalTax += tax;
    netRevenue += finalAmt;

    if (isPaid) {
      collectedAmount += Number(row.paidAmount ?? finalAmt);
      paidCount += 1;
    } else if (row.currentStatus?.statusCode !== 'REJECTED') {
      pendingAmount += finalAmt;
      pendingCount += 1;
    }

    const bucket = categoryMap[cat];
    bucket.invoiceCount += 1;
    bucket.grossSubtotal = roundCurrency(bucket.grossSubtotal + subtotal);
    bucket.totalDiscounts = roundCurrency(bucket.totalDiscounts + discount);
    bucket.totalTax = roundCurrency(bucket.totalTax + tax);
    bucket.netRevenue = roundCurrency(bucket.netRevenue + finalAmt);
  }

  return {
    totals: {
      invoiceCount: rows.length,
      paidCount,
      pendingCount,
      grossSubtotal: roundCurrency(grossSubtotal),
      totalDiscounts: roundCurrency(totalDiscounts),
      taxableAmount: roundCurrency(Math.max(0, grossSubtotal - totalDiscounts)),
      totalTax: roundCurrency(totalTax),
      netRevenue: roundCurrency(netRevenue),
      collectedAmount: roundCurrency(collectedAmount),
      pendingAmount: roundCurrency(pendingAmount)
    },
    categoryBreakdown: Object.values(categoryMap)
  };
};

const getInvoices = async (query) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const filters = {
    startDate: query.startDate || undefined,
    endDate: query.endDate || undefined,
    locationId: query.locationId || undefined,
    category: query.category && VALID_CUSTOMER_CATEGORIES.includes(String(query.category).toUpperCase())
      ? String(query.category).toUpperCase()
      : undefined,
    status: query.status || undefined,
    search: String(query.search || '').trim() || undefined
  };

  const { jobCards, total } = await repo.getInvoiceList(filters, { page, limit });

  const invoices = jobCards.map((jc) => {
    const categoryCode = normalizeCustomerCategory(jc.customerCategoryCode || jc.customer?.customerCategory);
    const serviceSubtotal = Number(jc.serviceSubtotal ?? jc.totalEstimate ?? 0);
    const discountAmount = Number(jc.discountAmount ?? 0);
    const taxRate = Number(jc.taxRate ?? 0);
    const taxAmount = Number(jc.taxAmount ?? 0);
    const finalAmount = Number(jc.finalAmount ?? jc.totalEstimate ?? 0);

    return {
      id: jc.id,
      jobCardNo: jc.jobCardNo,
      slug: jc.slug,
      createdAt: jc.createdAt,
      paymentDoneAt: jc.paymentDoneAt,
      paymentMode: jc.paymentMode,
      paidAmount: jc.paidAmount !== null && jc.paidAmount !== undefined ? Number(jc.paidAmount) : null,
      statusCode: jc.currentStatus?.statusCode || null,
      statusName: jc.currentStatus?.statusName || null,
      location: jc.location,
      customer: {
        id: jc.customer?.id,
        slug: jc.customer?.slug,
        fullName: jc.customer?.fullName || '',
        mobileNo: jc.customer?.mobileNo || '',
        customerCategory: categoryCode,
        customerCategoryLabel: getCustomerCategoryLabel(categoryCode)
      },
      vehicle: {
        registrationNo: jc.vehicle?.registrationNo || '',
        makeModel: [jc.vehicle?.brand?.name, jc.vehicle?.model].filter(Boolean).join(' ')
      },
      serviceSubtotal: roundCurrency(serviceSubtotal),
      discountType: jc.discountType || 'NONE',
      discountValue: Number(jc.discountValue ?? 0),
      discountAmount: roundCurrency(discountAmount),
      taxableAmount: roundCurrency(Math.max(0, serviceSubtotal - discountAmount)),
      taxRate: roundCurrency(taxRate),
      taxAmount: roundCurrency(taxAmount),
      finalAmount: roundCurrency(finalAmount),
      priceMultiplier: Number(jc.priceMultiplier ?? 1),
      appliedPricingSource: jc.appliedPricingSource || PRICING_SOURCES.CATEGORY_RULE
    };
  });

  return {
    invoices,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  };
};

const getInvoiceBreakdown = async (jobCardId) => {
  const jc = await repo.findInvoiceBreakdownByJobCardId(jobCardId);
  if (!jc) {
    throw createHttpError(404, 'Invoice / Job card not found');
  }

  const categoryCode = normalizeCustomerCategory(jc.customerCategoryCode || jc.customer?.customerCategory);
  const items = (jc.services || []).map((s) => {
    const basePrice = Number(s.basePrice ?? s.serviceItem?.defaultPrice ?? s.price ?? 0);
    const price = Number(s.price ?? 0);
    const quantity = Number(s.quantity || 1);
    const isRejected = s.serviceStatus?.statusCode === 'REJECTED' || s.approvalStatus?.statusCode === 'REJECTED';

    return {
      id: s.id,
      serviceName: s.serviceName,
      categoryName: s.serviceItem?.category?.name || null,
      quantity,
      basePrice: roundCurrency(basePrice),
      unitPrice: roundCurrency(price),
      multiplierApplied: basePrice > 0 ? Number((price / basePrice).toFixed(2)) : 1,
      baseLineTotal: roundCurrency(basePrice * quantity),
      lineTotal: roundCurrency(price * quantity),
      isAdditional: s.isAdditional,
      statusCode: s.serviceStatus?.statusCode || null,
      statusName: s.serviceStatus?.statusName || null,
      isExcludedFromBill: isRejected
    };
  });

  const billableItems = items.filter((i) => !i.isExcludedFromBill);
  const baseSubtotal = roundCurrency(billableItems.reduce((sum, i) => sum + i.baseLineTotal, 0));
  const serviceSubtotal = roundCurrency(Number(jc.serviceSubtotal ?? billableItems.reduce((sum, i) => sum + i.lineTotal, 0)));
  const discountAmount = roundCurrency(Number(jc.discountAmount ?? 0));
  const taxableAmount = roundCurrency(Math.max(0, serviceSubtotal - discountAmount));
  const taxRate = roundCurrency(Number(jc.taxRate ?? 0));
  const taxAmount = roundCurrency(Number(jc.taxAmount ?? 0));
  const finalAmount = roundCurrency(Number(jc.finalAmount ?? jc.totalEstimate ?? taxableAmount + taxAmount));

  return {
    id: jc.id,
    jobCardNo: jc.jobCardNo,
    slug: jc.slug,
    createdAt: jc.createdAt,
    updatedAt: jc.updatedAt,
    location: jc.location,
    statusCode: jc.currentStatus?.statusCode || null,
    statusName: jc.currentStatus?.statusName || null,
    paymentMode: jc.paymentMode || null,
    paidAmount: jc.paidAmount !== null && jc.paidAmount !== undefined ? Number(jc.paidAmount) : null,
    paymentDoneAt: jc.paymentDoneAt || null,
    customer: {
      id: jc.customer?.id,
      slug: jc.customer?.slug,
      customerCode: jc.customer?.customerCode,
      fullName: jc.customer?.fullName || '',
      mobileNo: jc.customer?.mobileNo || '',
      emailId: jc.customer?.emailId || '',
      customerCategory: categoryCode,
      customerCategoryLabel: getCustomerCategoryLabel(categoryCode),
      categoryNotes: jc.customer?.categoryNotes || null
    },
    vehicle: {
      registrationNo: jc.vehicle?.registrationNo || '',
      makeModel: [jc.vehicle?.brand?.name, jc.vehicle?.model, jc.vehicle?.variant].filter(Boolean).join(' ')
    },
    items,
    summary: {
      baseSubtotal,
      priceMultiplier: Number(jc.priceMultiplier ?? 1),
      serviceSubtotal,
      discountType: jc.discountType || 'NONE',
      discountValue: Number(jc.discountValue ?? 0),
      discountAmount,
      discountReason: jc.discountReason || null,
      taxableAmount,
      taxRate,
      taxAmount,
      finalAmount,
      appliedPricingSource: jc.appliedPricingSource || PRICING_SOURCES.CATEGORY_RULE
    }
  };
};

module.exports = {
  getCategoryRules,
  updateCategoryRule,
  listCustomerDiscounts,
  getCustomerPricingProfile,
  createCustomerDiscount,
  updateCustomerDiscount,
  deleteCustomerDiscount,
  assignCustomerCategory,
  getTaxSettings,
  updateTaxSettings,
  previewJobCardPricing,
  getFinancialSummary,
  getInvoices,
  getInvoiceBreakdown
};
