const multer = require('multer');
const { createAdminMasterRoutes } = require('../common');
const controller = require('./controller');
const validation = require('./validation');
const { permissionMiddleware } = require('../../../common/middleware/permission.middleware');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});
const canRead = permissionMiddleware({ menuPath: '/master-items', action: 'canRead' });
const canCreate = permissionMiddleware({ menuPath: '/master-items', action: 'canCreate' });
const canCreateOrUpdate = permissionMiddleware({ menuPath: '/master-items', actions: ['canCreate', 'canUpdate'] });
// Allow existing admins (seeded with canDelete: false, canUpdate: true) to delete service items without manual DB re-seed
const canDeleteItems = permissionMiddleware({ menuPath: '/master-items', actions: ['canDelete', 'canUpdate'] });

const router = createAdminMasterRoutes({
  controller,
  validation,
  menuPath: '/master-items'
});

router.get('/export-template', canCreate, controller.downloadTemplate);
router.get('/export', canRead, controller.exportItems);
router.post('/import', canCreateOrUpdate, upload.single('file'), controller.importItems);
router.delete('/delete/:id', canDeleteItems, validation.validateIdentifierParam, controller.deleteItem);
router.post('/bulk-delete', canDeleteItems, validation.validateBulkDeletePayload, controller.bulkDeleteItems);

module.exports = router;

