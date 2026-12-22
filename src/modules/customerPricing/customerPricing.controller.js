const service = require('./customerPricing.service');
const { apiResponse } = require('../../common/utils/apiResponse');

const getCategoryRules = async (req, res, next) => {
  try {
    const data = await service.getCategoryRules(req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer category rules retrieved successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const updateCategoryRule = async (req, res, next) => {
  try {
    const data = await service.updateCategoryRule(req.params.categoryCode, req.body, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer category rule updated successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const listCustomerDiscounts = async (req, res, next) => {
  try {
    const result = await service.listCustomerDiscounts(req.query);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer discounts retrieved successfully',
      data: result.discounts,
      meta: result.meta
    });
  } catch (error) {
    return next(error);
  }
};

const getCustomerPricingProfile = async (req, res, next) => {
  try {
    const data = await service.getCustomerPricingProfile(req.params.customerId, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer pricing profile retrieved successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const createCustomerDiscount = async (req, res, next) => {
  try {
    const data = await service.createCustomerDiscount(req.body, req.user);
    return apiResponse(res, {
      statusCode: 201,
      success: true,
      message: 'Customer discount created successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const updateCustomerDiscount = async (req, res, next) => {
  try {
    const data = await service.updateCustomerDiscount(req.params.id, req.body, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer discount updated successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const deleteCustomerDiscount = async (req, res, next) => {
  try {
    const data = await service.deleteCustomerDiscount(req.params.id, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer discount deleted successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const assignCustomerCategory = async (req, res, next) => {
  try {
    const data = await service.assignCustomerCategory(req.params.customerId, req.body, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Customer category updated successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const getTaxSettings = async (req, res, next) => {
  try {
    const data = await service.getTaxSettings(req.query.locationId || null);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Tax settings retrieved successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const updateTaxSettings = async (req, res, next) => {
  try {
    const data = await service.updateTaxSettings(req.body, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Tax settings updated successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const previewJobCardPricing = async (req, res, next) => {
  try {
    const data = await service.previewJobCardPricing(req.body, req.user);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Pricing preview calculated successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const getFinancialSummary = async (req, res, next) => {
  try {
    const data = await service.getFinancialSummary(req.query);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Financial summary retrieved successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
};

const getInvoices = async (req, res, next) => {
  try {
    const result = await service.getInvoices(req.query);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Invoices retrieved successfully',
      data: result.invoices,
      meta: result.meta
    });
  } catch (error) {
    return next(error);
  }
};

const getInvoiceBreakdown = async (req, res, next) => {
  try {
    const data = await service.getInvoiceBreakdown(req.params.jobCardId);
    return apiResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Invoice breakdown retrieved successfully',
      data
    });
  } catch (error) {
    return next(error);
  }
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
