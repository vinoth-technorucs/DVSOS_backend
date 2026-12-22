const prisma = require('../../config/db');
const { DEFAULT_TAX_SETTING_KEY } = require('../../common/constants/customerCategory.constants');

const listCategoryRules = () => {
  return prisma.customerCategoryRule.findMany({
    orderBy: { id: 'asc' }
  });
};

const findCategoryRuleByCode = (categoryCode, tx = prisma) => {
  return tx.customerCategoryRule.findUnique({
    where: { categoryCode }
  });
};

const upsertCategoryRule = (categoryCode, data, tx = prisma) => {
  return tx.customerCategoryRule.upsert({
    where: { categoryCode },
    update: data,
    create: {
      categoryCode,
      ...data
    }
  });
};

const listCustomerDiscounts = async ({ page = 1, limit = 20, search = '', category = '', isActive } = {}) => {
  const skip = (page - 1) * limit;
  const where = {};

  if (typeof isActive === 'boolean') {
    where.isActive = isActive;
  }

  const customerWhere = {};
  if (category) {
    customerWhere.customerCategory = category;
  }
  if (search) {
    customerWhere.OR = [
      { fullName: { contains: search } },
      { mobileNo: { contains: search } },
      { customerCode: { contains: search } }
    ];
  }
  if (Object.keys(customerWhere).length > 0) {
    where.customer = customerWhere;
  }

  const [discounts, total] = await prisma.$transaction([
    prisma.customerDiscount.findMany({
      where,
      skip,
      take: limit,
      orderBy: { updatedAt: 'desc' },
      include: {
        customer: {
          select: {
            id: true,
            slug: true,
            customerCode: true,
            fullName: true,
            mobileNo: true,
            customerCategory: true,
            categoryNotes: true,
            locationId: true,
            location: { select: { id: true, locationName: true } }
          }
        },
        createdBy: { select: { id: true, fullName: true } },
        modifiedBy: { select: { id: true, fullName: true } }
      }
    }),
    prisma.customerDiscount.count({ where })
  ]);

  return { discounts, total };
};

const findCustomerDiscountById = (id, tx = prisma) => {
  return tx.customerDiscount.findUnique({
    where: { id: Number(id) },
    include: {
      customer: {
        select: {
          id: true,
          slug: true,
          fullName: true,
          mobileNo: true,
          customerCategory: true,
          locationId: true
        }
      }
    }
  });
};

const findCustomerDiscountByCustomerId = (customerId, tx = prisma) => {
  return tx.customerDiscount.findUnique({
    where: { customerId: Number(customerId) },
    include: {
      customer: {
        select: {
          id: true,
          slug: true,
          fullName: true,
          mobileNo: true,
          customerCategory: true,
          categoryNotes: true,
          locationId: true
        }
      }
    }
  });
};

const createCustomerDiscount = (data, tx = prisma) => {
  return tx.customerDiscount.create({
    data,
    include: {
      customer: {
        select: {
          id: true,
          slug: true,
          customerCode: true,
          fullName: true,
          mobileNo: true,
          customerCategory: true,
          locationId: true
        }
      }
    }
  });
};

const updateCustomerDiscount = (id, data, tx = prisma) => {
  return tx.customerDiscount.update({
    where: { id: Number(id) },
    data,
    include: {
      customer: {
        select: {
          id: true,
          slug: true,
          customerCode: true,
          fullName: true,
          mobileNo: true,
          customerCategory: true,
          locationId: true
        }
      }
    }
  });
};

const deleteCustomerDiscount = (id, tx = prisma) => {
  return tx.customerDiscount.delete({
    where: { id: Number(id) }
  });
};

const findCustomerBasicById = (customerId, tx = prisma) => {
  return tx.customer.findUnique({
    where: { id: Number(customerId) },
    select: {
      id: true,
      fullName: true,
      customerCategory: true,
      categoryNotes: true,
      locationId: true
    }
  });
};

const updateCustomerCategory = (customerId, data, tx = prisma) => {
  return tx.customer.update({
    where: { id: Number(customerId) },
    data,
    select: {
      id: true,
      slug: true,
      customerCode: true,
      fullName: true,
      mobileNo: true,
      customerCategory: true,
      categoryNotes: true,
      locationId: true
    }
  });
};

const findTaxSetting = (locationId = null) => {
  return prisma.serviceCenterSetting.findFirst({
    where: {
      serviceCenterId: null,
      locationId: locationId ? Number(locationId) : null,
      settingKey: DEFAULT_TAX_SETTING_KEY
    },
    orderBy: { id: 'desc' }
  });
};

const upsertTaxSetting = async ({ taxRate, locationId = null, userId = null }, tx = prisma) => {
  const existing = await tx.serviceCenterSetting.findFirst({
    where: {
      serviceCenterId: null,
      locationId: locationId ? Number(locationId) : null,
      settingKey: DEFAULT_TAX_SETTING_KEY
    }
  });

  if (existing) {
    return tx.serviceCenterSetting.update({
      where: { id: existing.id },
      data: {
        settingValue: String(taxRate),
        isActive: true,
        modifiedById: userId
      }
    });
  }

  return tx.serviceCenterSetting.create({
    data: {
      serviceCenterId: null,
      locationId: locationId ? Number(locationId) : null,
      settingKey: DEFAULT_TAX_SETTING_KEY,
      settingValue: String(taxRate),
      valueType: 'NUMBER',
      description: 'Global default GST / tax rate percentage applied automatically to job cards',
      isActive: true,
      createdById: userId,
      modifiedById: userId
    }
  });
};

const findServiceItemsByIds = (ids) => {
  if (!ids.length) return [];
  return prisma.serviceItem.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      defaultPrice: true
    }
  });
};

const findJobCardForPreview = (jobCardId) => {
  return prisma.jobCard.findUnique({
    where: { id: Number(jobCardId) },
    include: {
      currentStatus: { select: { statusCode: true } },
      services: {
        select: {
          id: true,
          serviceItemId: true,
          serviceName: true,
          basePrice: true,
          price: true,
          quantity: true,
          isAdditional: true,
          serviceStatus: { select: { statusCode: true } },
          approvalStatus: { select: { statusCode: true } }
        }
      }
    }
  });
};

const buildInvoiceWhere = ({ startDate, endDate, locationId, category, status, search } = {}) => {
  const where = {};

  if (locationId) {
    where.locationId = Number(locationId);
  }

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      where.createdAt.gte = new Date(startDate);
    }
    if (endDate) {
      where.createdAt.lte = new Date(`${endDate}T23:59:59.999Z`);
    }
  }

  if (category) {
    where.OR = [
      { customerCategoryCode: category },
      { customerCategoryCode: null, customer: { customerCategory: category } }
    ];
  }

  if (status) {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (normalizedStatus === 'PAID') {
      where.paymentDoneAt = { not: null };
    } else if (normalizedStatus === 'UNPAID') {
      where.paymentDoneAt = null;
    } else {
      where.currentStatus = { statusCode: normalizedStatus };
    }
  }

  if (search) {
    const searchConditions = [
      { jobCardNo: { contains: search } },
      { customer: { fullName: { contains: search } } },
      { customer: { mobileNo: { contains: search } } },
      { vehicle: { registrationNo: { contains: search } } }
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: searchConditions }];
      delete where.OR;
    } else {
      where.OR = searchConditions;
    }
  }

  return where;
};

const getInvoiceList = async (filters, { page = 1, limit = 20 } = {}) => {
  const where = buildInvoiceWhere(filters);
  const skip = (page - 1) * limit;

  const [jobCards, total] = await prisma.$transaction([
    prisma.jobCard.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: {
          select: {
            id: true,
            slug: true,
            fullName: true,
            mobileNo: true,
            customerCategory: true
          }
        },
        vehicle: {
          select: {
            id: true,
            registrationNo: true,
            model: true,
            brand: { select: { name: true } }
          }
        },
        location: { select: { id: true, locationName: true } },
        currentStatus: { select: { statusCode: true, statusName: true } }
      }
    }),
    prisma.jobCard.count({ where })
  ]);

  return { jobCards, total };
};

const getInvoicesForSummary = (filters) => {
  const where = buildInvoiceWhere(filters);
  return prisma.jobCard.findMany({
    where,
    select: {
      id: true,
      serviceSubtotal: true,
      discountAmount: true,
      taxRate: true,
      taxAmount: true,
      finalAmount: true,
      totalEstimate: true,
      paidAmount: true,
      paymentDoneAt: true,
      customerCategoryCode: true,
      customer: {
        select: { customerCategory: true }
      },
      currentStatus: {
        select: { statusCode: true }
      }
    }
  });
};

const findInvoiceBreakdownByJobCardId = (jobCardId) => {
  return prisma.jobCard.findUnique({
    where: { id: Number(jobCardId) },
    include: {
      customer: {
        select: {
          id: true,
          slug: true,
          customerCode: true,
          fullName: true,
          mobileNo: true,
          emailId: true,
          customerCategory: true,
          categoryNotes: true,
          discountOverride: true
        }
      },
      vehicle: {
        select: {
          id: true,
          registrationNo: true,
          model: true,
          variant: true,
          brand: { select: { name: true } }
        }
      },
      location: { select: { id: true, locationName: true, locationCode: true } },
      currentStatus: { select: { statusCode: true, statusName: true } },
      services: {
        orderBy: { id: 'asc' },
        include: {
          serviceItem: { select: { id: true, name: true, defaultPrice: true, category: { select: { name: true } } } },
          serviceStatus: { select: { statusCode: true, statusName: true } },
          approvalStatus: { select: { statusCode: true, statusName: true } }
        }
      }
    }
  });
};

module.exports = {
  listCategoryRules,
  findCategoryRuleByCode,
  upsertCategoryRule,
  listCustomerDiscounts,
  findCustomerDiscountById,
  findCustomerDiscountByCustomerId,
  createCustomerDiscount,
  updateCustomerDiscount,
  deleteCustomerDiscount,
  findCustomerBasicById,
  updateCustomerCategory,
  findTaxSetting,
  upsertTaxSetting,
  findServiceItemsByIds,
  findJobCardForPreview,
  getInvoiceList,
  getInvoicesForSummary,
  findInvoiceBreakdownByJobCardId
};
