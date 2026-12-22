const { isAdminUser } = require('../../common/utils/customerPricing.util');
const { getCustomerCategoryLabel, normalizeCustomerCategory, VALID_CUSTOMER_CATEGORIES } = require('../../common/constants/customerCategory.constants');
const customerRepository = require('./customer.repository');
const prisma = require('../../config/db');
const { createAuditLog, buildChangeDetails } = require('../../common/utils/audit.util');
const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const resolveCustomerByIdentifier = async (identifier) => {
  const parsedId = Number(identifier);
  const customer = Number.isInteger(parsedId) && parsedId > 0
    ? await customerRepository.findCustomerById(parsedId)
    : await customerRepository.findCustomerBySlug(String(identifier || '').trim());

  if (!customer) {
    throw createHttpError(404, 'Customer not found');
  }

  return customer;
};

const listCustomers = async (query) => {
  const page = parseInt(query.page, 10) || 1;
  const limit = parseInt(query.limit, 10) || 10;
  const search = query.search || '';

  let isActive;
  if (query.status === 'active') isActive = true;
  if (query.status === 'inactive') isActive = false;

  const locationId = query.locationId ? parseInt(query.locationId, 10) : undefined;
  const category = query.category && VALID_CUSTOMER_CATEGORIES.includes(String(query.category).toUpperCase())
    ? String(query.category).toUpperCase()
    : undefined;

  const { customers, total } = await customerRepository.listCustomers({
    page,
    limit,
    search,
    isActive,
    locationId,
    category
  });

  const mappedCustomers = customers.map(c => {
    const { _count, ...rest } = c;
    const categoryCode = normalizeCustomerCategory(rest.customerCategory);
    return {
      ...rest,
      customerCategory: categoryCode,
      customerCategoryLabel: getCustomerCategoryLabel(categoryCode),
      visits: _count?.jobCards || 0
    };
  });

  return {
    customers: mappedCustomers,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  };
};

const getCustomerById = async (id, user = null) => {
  const customer = await resolveCustomerByIdentifier(id);
  const categoryCode = normalizeCustomerCategory(customer.customerCategory);
  const admin = isAdminUser(user);
  const override = customer.discountOverride;

  return {
    ...customer,
    customerCategory: categoryCode,
    customerCategoryLabel: getCustomerCategoryLabel(categoryCode),
    discountOverride: override
      ? {
        id: override.id,
        discountType: override.discountType,
        discountValue: Number(override.discountValue || 0),
        maxDiscountAmount: override.maxDiscountAmount !== null && override.maxDiscountAmount !== undefined ? Number(override.maxDiscountAmount) : null,
        ...(admin ? { priceMultiplier: override.priceMultiplier !== null && override.priceMultiplier !== undefined ? Number(override.priceMultiplier) : null } : {}),
        reason: override.reason || null,
        isActive: override.isActive
      }
      : null
  };
};

const updateCustomer = async (id, payload, userOrId) => {
  const user = typeof userOrId === 'object' && userOrId !== null ? userOrId : { userId: userOrId };
  const modifiedBy = user.userId;
  const admin = isAdminUser(user);
  const customer = await resolveCustomerByIdentifier(id);

  const hasCategoryPayload = payload.customerCategory !== undefined || payload.categoryNotes !== undefined;
  if (hasCategoryPayload && !admin) {
    throw createHttpError(403, 'Only Admin can update customer category or category notes');
  }

  if (payload.emailId) {
    const existingEmail = await customerRepository.findCustomerByEmail(payload.emailId, customer.id);
    if (existingEmail) {
      throw createHttpError(409, 'Email address is already in use by another customer');
    }
  }

  if (payload.mobileNo) {
    const existingMobile = await customerRepository.findCustomerByMobile(payload.mobileNo, customer.id);
    if (existingMobile) {
      throw createHttpError(409, 'Mobile number is already in use by another customer');
    }
  }

  const dataToUpdate = {
    fullName: payload.fullName,
    mobileNo: payload.mobileNo,
    alternateMobileNo: payload.alternateMobileNo,
    emailId: payload.emailId,
    address: payload.address,
    modifiedById: modifiedBy
  };

  if (payload.locationId) {
    dataToUpdate.locationId = parseInt(payload.locationId, 10);
  }

  if (admin && payload.customerCategory !== undefined) {
    const normalized = String(payload.customerCategory).trim().toUpperCase();
    if (!VALID_CUSTOMER_CATEGORIES.includes(normalized)) {
      throw createHttpError(400, `customerCategory must be one of: ${VALID_CUSTOMER_CATEGORIES.join(', ')}`);
    }
    dataToUpdate.customerCategory = normalized;
  }

  if (admin && payload.categoryNotes !== undefined) {
    dataToUpdate.categoryNotes = String(payload.categoryNotes || '').trim() || null;
  }

  return prisma.$transaction(async (tx) => {
    const updatedCustomer = await customerRepository.updateCustomer(customer.id, dataToUpdate, tx);

    await createAuditLog(tx, {
      moduleCode: 'customers',
      moduleName: 'Customers',
      tableName: 'customers',
      recordId: updatedCustomer.id,
      actionType: 'UPDATE',
      performedByUserId: modifiedBy,
      recordName: updatedCustomer.fullName,
      comments: 'Customer details updated',
      locationId: updatedCustomer.locationId,
      details: buildChangeDetails(customer, updatedCustomer, Object.keys(dataToUpdate))
    });

    return updatedCustomer;
  });
};

const updateCustomerStatus = async (id, isActive, modifiedBy) => {
  const customer = await resolveCustomerByIdentifier(id);

  if (customer.isActive === isActive) {
    throw createHttpError(400, `Customer is already ${isActive ? 'active' : 'inactive'}`);
  }

  return prisma.$transaction(async (tx) => {
    const updatedCustomer = await customerRepository.updateCustomer(customer.id, {
      isActive,
      modifiedById: modifiedBy
    }, tx);

    await createAuditLog(tx, {
      moduleCode: 'customers',
      moduleName: 'Customers',
      tableName: 'customers',
      recordId: updatedCustomer.id,
      actionType: isActive ? 'ACTIVATE' : 'DEACTIVATE',
      performedByUserId: modifiedBy,
      recordName: updatedCustomer.fullName,
      comments: isActive ? 'Customer activated' : 'Customer deactivated',
      locationId: updatedCustomer.locationId,
      details: buildChangeDetails(customer, updatedCustomer, ['isActive', 'modifiedById'])
    });

    return updatedCustomer;
  });
};

module.exports = {
  listCustomers,
  getCustomerById,
  updateCustomer,
  updateCustomerStatus
};
