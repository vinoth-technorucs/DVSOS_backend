const router = require('express').Router();

const controller = require('./customerPricing.controller');
const {
  validateCategoryCodeParam,
  validateCategoryRulePayload,
  validateCustomerDiscountCreate,
  validateCustomerDiscountUpdate,
  validateIdParam,
  validateCustomerIdParam,
  validateJobCardIdParam,
  validateCustomerCategoryPayload,
  validateTaxSettingPayload,
  validatePreviewPayload
} = require('./customerPricing.validation');
const { authenticate } = require('../../common/middleware/auth.middleware');
const { roleMiddleware } = require('../../common/middleware/role.middleware');

const requireAdmin = roleMiddleware(['admin']);

router.use(authenticate);

router.get('/category-rules', controller.getCategoryRules);
router.put('/category-rules/:categoryCode', requireAdmin, validateCategoryCodeParam, validateCategoryRulePayload, controller.updateCategoryRule);

router.get('/customer-discounts', requireAdmin, controller.listCustomerDiscounts);
router.get('/customer-discounts/:customerId', validateCustomerIdParam, controller.getCustomerPricingProfile);
router.post('/customer-discounts', requireAdmin, validateCustomerDiscountCreate, controller.createCustomerDiscount);
router.put('/customer-discounts/:id', requireAdmin, validateCustomerDiscountUpdate, controller.updateCustomerDiscount);
router.delete('/customer-discounts/:id', requireAdmin, validateIdParam, controller.deleteCustomerDiscount);

router.patch('/customers/:customerId/category', requireAdmin, validateCustomerIdParam, validateCustomerCategoryPayload, controller.assignCustomerCategory);

router.get('/tax-settings', controller.getTaxSettings);
router.put('/tax-settings', requireAdmin, validateTaxSettingPayload, controller.updateTaxSettings);

router.post('/preview', validatePreviewPayload, controller.previewJobCardPricing);

router.get('/financial-summary', requireAdmin, controller.getFinancialSummary);
router.get('/invoices', requireAdmin, controller.getInvoices);
router.get('/invoices/:jobCardId', requireAdmin, validateJobCardIdParam, controller.getInvoiceBreakdown);

module.exports = router;
