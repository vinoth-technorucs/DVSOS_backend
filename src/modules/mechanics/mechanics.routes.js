const multer = require('multer');
const express = require('express');
const controller = require('./mechanics.controller');
const validation = require('./mechanics.validation');
const { authenticate } = require('../../common/middleware/auth.middleware');
const { apiResponse } = require('../../common/utils/apiResponse');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

const ADMIN_ROLE_SLUGS = new Set(['admin', 'super_admin', 'superadmin']);

const requireAdminOnly = (req, res, next) => {
  const roleSlug = String(req.user?.roleSlug || req.user?.role || '').trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (!ADMIN_ROLE_SLUGS.has(roleSlug)) {
    return apiResponse(res, {
      statusCode: 403,
      success: false,
      message: 'Only Admin can manage mechanics',
      data: {},
      meta: {}
    });
  }
  return next();
};

const adminMechanicRoutes = express.Router();
adminMechanicRoutes.use(authenticate, requireAdminOnly);

adminMechanicRoutes.get('/list', controller.listMechanics);
adminMechanicRoutes.get('/detail/:id', validation.validateIdParam, controller.getMechanicDetail);
adminMechanicRoutes.get('/export-template', controller.downloadTemplate);
adminMechanicRoutes.get('/export', controller.exportMechanics);
adminMechanicRoutes.post('/create', validation.validateMechanicPayload, controller.createMechanic);
adminMechanicRoutes.put('/update/:id', validation.validateIdParam, validation.validateMechanicPayload, controller.updateMechanic);
adminMechanicRoutes.patch('/status/:id', validation.validateIdParam, validation.validateStatusPayload, controller.updateMechanicStatus);
adminMechanicRoutes.post('/import', upload.single('file'), controller.importMechanics);
adminMechanicRoutes.delete('/delete/:id', validation.validateIdParam, controller.deleteMechanic);
adminMechanicRoutes.post('/bulk-delete', validation.validateBulkDeletePayload, controller.bulkDeleteMechanics);

const mechanicRoutes = express.Router();
mechanicRoutes.use(authenticate);
mechanicRoutes.get('/dropdown', controller.listMechanicDropdown);

module.exports = {
  adminMechanicRoutes,
  mechanicRoutes
};
