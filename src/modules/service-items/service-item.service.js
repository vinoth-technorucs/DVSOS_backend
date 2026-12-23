const serviceItemRepository = require('./service-item.repository');
const { generateSlug, generateUniqueSlug } = require('../../common/utils/slug.util');
const {
  normalizeStoredServiceItemName,
  normalizeStoredServiceItemModel,
  createDuplicateServiceItemError
} = require('../../common/utils/serviceItemUniqueness.util');
const prisma = require('../../config/db');
const { createAuditLog, buildChangeDetails } = require('../../common/utils/audit.util');
const { parsePositiveInt, parseLimit } = require('../../common/utils/pagination.util');
const {
  isAdminUser,
  resolveCustomerPricing,
  applyMultiplierToPrice,
  sanitizePricingMetaForRole
} = require('../../common/utils/customerPricing.util');

// Removed VIEW_ACTIVE_ONLY_ROLES per user request

const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const CRM_DEFAULT_LIMIT = 1000;
const CRM_MAX_LIMIT = 1000;

const parseBooleanFilter = (value) => {
  if (value === 'all') return undefined;
  if (value === undefined || value === '') return true;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return true;
};

const parseOptionalPositiveInt = (value) => {
  if (value === undefined || value === '') {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};



const toServiceItemResource = (serviceItem, pricingProfile = null, isAdmin = false) => {
  const catalogPrice = Number(serviceItem.defaultPrice);
  const adjustedPrice = pricingProfile
    ? applyMultiplierToPrice(catalogPrice, pricingProfile.priceMultiplier)
    : catalogPrice;

  return {
    id: serviceItem.id,
    categoryId: serviceItem.categoryId,
    name: serviceItem.name,
    model: serviceItem.model || null,
    slug: serviceItem.slug,
    description: serviceItem.description,
    basePrice: adjustedPrice,
    ...(isAdmin && pricingProfile ? {
      catalogPrice,
      priceMultiplier: pricingProfile.priceMultiplier
    } : {}),
    estimatedMinutes: serviceItem.estimatedMinutes,
    isActive: serviceItem.isActive,
    createdAt: serviceItem.createdAt,
    updatedAt: serviceItem.updatedAt,
    category: serviceItem.category
      ? {
        id: serviceItem.category.id,
        name: serviceItem.category.name,
        slug: serviceItem.category.slug
      }
      : null
  };
};

const resolvePricingContextForQuery = async (query = {}, user = null) => {
  let customerId = parseOptionalPositiveInt(query.customerId);
  let locationId = user?.locationId ? Number(user.locationId) : null;

  if (!customerId && query.gateEntryId) {
    const gateEntryId = parseOptionalPositiveInt(query.gateEntryId);
    if (gateEntryId) {
      const entry = await prisma.gateEntry.findUnique({
        where: { id: gateEntryId },
        select: { customerId: true, locationId: true }
      });
      if (entry) {
        customerId = entry.customerId;
        locationId = entry.locationId || locationId;
      }
    }
  }

  if (!customerId && query.jobCardId) {
    const jobCardId = parseOptionalPositiveInt(query.jobCardId);
    if (jobCardId) {
      const jc = await prisma.jobCard.findUnique({
        where: { id: jobCardId },
        select: { customerId: true, locationId: true }
      });
      if (jc) {
        customerId = jc.customerId;
        locationId = jc.locationId || locationId;
      }
    }
  }

  if (!customerId) {
    return null;
  }

  return resolveCustomerPricing(prisma, customerId, locationId);
};

const ensureServiceItemExists = async (id, options = {}) => {
  const serviceItem = await serviceItemRepository.findServiceItemById(id, options);

  if (!serviceItem) {
    throw createHttpError(404, 'Service item not found');
  }

  return serviceItem;
};

const ensureServiceItemExistsByIdentifier = async (identifier, options = {}) => {
  const serviceItem = await serviceItemRepository.findServiceItemByIdentifier(identifier, options);

  if (!serviceItem) {
    throw createHttpError(404, 'Service item not found');
  }

  return serviceItem;
};

const ensureUniqueServiceItemSlug = async (slug, excludeId) => {
  const existingServiceItem = await serviceItemRepository.findServiceItemBySlug(slug, excludeId);

  if (existingServiceItem) {
    throw createHttpError(409, 'Service item slug already exists');
  }
};

const resolveServiceItemSlug = async ({ name, slug, excludeId }) => {
  const sourceSlug = slug ? slug : name;
  const normalizedSlug = generateSlug(sourceSlug);

  if (!normalizedSlug) {
    throw createHttpError(400, 'Valid service item slug is required');
  }

  if (slug) {
    await ensureUniqueServiceItemSlug(normalizedSlug, excludeId);
    return normalizedSlug;
  }

  return generateUniqueSlug(normalizedSlug, (slugValue) => {
    return serviceItemRepository.findServiceItemBySlug(slugValue, excludeId);
  });
};

const ensureActiveCategoryExists = async (categoryId) => {
  const category = await serviceItemRepository.findCategoryById(categoryId);

  if (!category) {
    throw createHttpError(404, 'Service category not found');
  }

  if (!category.isActive) {
    throw createHttpError(400, 'Cannot create or assign service item under inactive category');
  }

  return category;
};

const buildServiceItemData = async ({ categoryId, name, model, slug, description, basePrice, estimatedMinutes }, excludeId) => {
  const normalizedName = normalizeStoredServiceItemName(name);
  const normalizedModel = normalizeStoredServiceItemModel(model);
  const slugSource = [normalizedName, normalizedModel].filter(Boolean).join(' ');
  const normalizedSlug = await resolveServiceItemSlug({ name: slugSource, slug, excludeId });

  return {
    categoryId: Number(categoryId),
    name: normalizedName,
    model: normalizedModel,
    slug: normalizedSlug,
    description: description ? description.trim() : null,
    defaultPrice: basePrice === undefined || basePrice === null || basePrice === '' ? 0 : Number(basePrice),
    estimatedMinutes:
      estimatedMinutes === undefined || estimatedMinutes === null || estimatedMinutes === ''
        ? null
        : Number(estimatedMinutes)
  };
};

const createServiceItem = async (payload, actorUserId) => {
  const data = await buildServiceItemData(payload);

  await ensureActiveCategoryExists(data.categoryId);

  const existingWithSameName = await serviceItemRepository.findDuplicateServiceItem({
    name: data.name,
    model: data.model
  });
  if (existingWithSameName) {
    throw createDuplicateServiceItemError(data.name, data.model);
  }

  return prisma.$transaction(async (tx) => {
    const serviceItem = await serviceItemRepository.createServiceItem(data, tx);

    await createAuditLog(tx, {
      moduleCode: 'service-items',
      moduleName: 'Service Items',
      tableName: 'service_items',
      recordId: serviceItem.id,
      actionType: 'CREATE',
      performedByUserId: actorUserId,
      recordName: serviceItem.name,
      comments: 'Service item created',
      details: Object.entries(data).map(([fieldName, newValue]) => ({
        fieldName,
        oldValue: null,
        newValue,
        dataType: typeof newValue
      }))
    });

    return toServiceItemResource(serviceItem);
  });
};

const updateServiceItem = async (identifier, payload, actorUserId) => {
  const existingServiceItem = await ensureServiceItemExistsByIdentifier(identifier);
  const data = await buildServiceItemData(payload, existingServiceItem.id);

  await ensureActiveCategoryExists(data.categoryId);

  const existingWithSameName = await serviceItemRepository.findDuplicateServiceItem({
    name: data.name,
    model: data.model,
    excludeId: existingServiceItem.id
  });
  if (existingWithSameName) {
    throw createDuplicateServiceItemError(data.name, data.model);
  }

  return prisma.$transaction(async (tx) => {
    const serviceItem = await serviceItemRepository.updateServiceItem(existingServiceItem.id, data, tx);

    await createAuditLog(tx, {
      moduleCode: 'service-items',
      moduleName: 'Service Items',
      tableName: 'service_items',
      recordId: serviceItem.id,
      actionType: 'UPDATE',
      performedByUserId: actorUserId,
      recordName: serviceItem.name,
      comments: 'Service item updated',
      details: buildChangeDetails(existingServiceItem, serviceItem, Object.keys(data))
    });

    return toServiceItemResource(serviceItem);
  });
};

const listServiceItems = async (query, user, options = {}) => {
  const {
    defaultLimit = 10,
    maxLimit = null,
    forceActive = false,
    onlyActiveCategory = false
  } = options;

  const page = parsePositiveInt(query.page, 1);
  const limit = parseLimit(query.limit, defaultLimit, maxLimit);
  const search = query.search ? query.search.trim() : undefined;
  const categoryId = parseOptionalPositiveInt(query.categoryId);
  const model = query.model ? String(query.model).trim() : undefined;
  const isActive = forceActive ? true : parseBooleanFilter(query.isActive);

  const [result, pricingProfile] = await Promise.all([
    serviceItemRepository.listServiceItems({
      page,
      limit,
      search,
      categoryId,
      model,
      isActive,
      onlyActiveCategory
    }),
    resolvePricingContextForQuery(query, user)
  ]);

  const admin = isAdminUser(user);
  const { serviceItems, total } = result;

  return {
    serviceItems: serviceItems.map((item) => toServiceItemResource(item, pricingProfile, admin)),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      ...(pricingProfile ? {
        pricing: {
          ...sanitizePricingMetaForRole({
            customerCategory: pricingProfile.customerCategory,
            customerCategoryLabel: pricingProfile.displayName,
            priceMultiplier: pricingProfile.priceMultiplier,
            discountType: pricingProfile.discountType,
            discountValue: pricingProfile.discountValue,
            discountReason: pricingProfile.discountReason,
            appliedPricingSource: pricingProfile.appliedPricingSource,
            isBillingLockedForRole: !admin
          }, user),
          defaultTaxRate: pricingProfile.defaultTaxRate
        }
      } : {})
    }
  };
};

const listCrmServiceItems = (query, user) => {
  return listServiceItems(query, user, {
    defaultLimit: CRM_DEFAULT_LIMIT,
    maxLimit: CRM_MAX_LIMIT,
    forceActive: true,
    onlyActiveCategory: true
  });
};

const getServiceItemDetail = async (identifier, user) => {
  const serviceItem = await ensureServiceItemExistsByIdentifier(identifier, {});
  return toServiceItemResource(serviceItem);
};

const updateServiceItemStatus = async (id, { isActive }, actorUserId) => {
  const serviceItemId = Number(id);
  const serviceItem = await ensureServiceItemExists(serviceItemId);

  if (isActive) {
    await ensureActiveCategoryExists(serviceItem.categoryId);
  }

  return prisma.$transaction(async (tx) => {
    const updatedServiceItem = await serviceItemRepository.updateServiceItem(serviceItemId, { isActive }, tx);

    await createAuditLog(tx, {
      moduleCode: 'service-items',
      moduleName: 'Service Items',
      tableName: 'service_items',
      recordId: updatedServiceItem.id,
      actionType: isActive ? 'ACTIVATE' : 'DEACTIVATE',
      performedByUserId: actorUserId,
      recordName: updatedServiceItem.name,
      comments: isActive ? 'Service item activated' : 'Service item deactivated',
      details: buildChangeDetails(serviceItem, updatedServiceItem, ['isActive'])
    });

    return toServiceItemResource(updatedServiceItem);
  });
};

module.exports = {
  createServiceItem,
  updateServiceItem,
  listServiceItems,
  listCrmServiceItems,
  getServiceItemDetail,
  updateServiceItemStatus
};
