const { createAdminMasterController, apiResponse } = require('../common');
const service = require('./service');
const { exportToExcel } = require('../../../common/utils/excel.util');

const baseController = createAdminMasterController(service, 'serviceItem', 'Service item', 'serviceItems');

const TEMPLATE_COLUMNS = [
  { header: 'Service Item Name', key: 'name', width: 30 },
  { header: 'Model', key: 'model', width: 22 },
  { header: 'Category Group', key: 'categoryGroup', width: 25 },
  { header: 'Base Price', key: 'basePrice', width: 18 },
  { header: 'Est. Duration (Mins)', key: 'estimatedMinutes', width: 22 },
  { header: 'Description', key: 'description', width: 35 },
  { header: 'Status (ACTIVE/INACTIVE)', key: 'status', width: 25 }
];

const EXPORT_COLUMNS = [
  { header: 'ID', key: 'id', width: 10 },
  ...TEMPLATE_COLUMNS
];

baseController.importItems = async (req, res, next) => {
  try {
    const fileBuffer = req.file ? req.file.buffer : null;
    const result = await service.importServiceItems(fileBuffer, req.user?.userId);
    return apiResponse(res, {
      statusCode: 200,
      message: `Import completed: ${result.createdCount} added, ${result.updatedCount} updated, ${result.unchangedCount} unchanged, ${result.skippedCount} skipped`,
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

baseController.downloadTemplate = async (req, res, next) => {
  try {
    return await exportToExcel(res, 'service_items_import_template', 'Template', TEMPLATE_COLUMNS, []);
  } catch (error) {
    return next(error);
  }
};

baseController.exportItems = async (req, res, next) => {
  try {
    const rows = await service.exportServiceItems(req.query);
    return await exportToExcel(res, 'service_items_export', 'Service Items', EXPORT_COLUMNS, rows);
  } catch (error) {
    return next(error);
  }
};

baseController.deleteItem = async (req, res, next) => {
  try {
    const result = await service.deleteServiceItem(req.params.id, req.user?.userId);
    return apiResponse(res, {
      statusCode: 200,
      message: `Service item "${result.name}" deleted successfully`,
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

baseController.bulkDeleteItems = async (req, res, next) => {
  try {
    const result = await service.bulkDeleteServiceItems(req.body.ids, req.user?.userId);
    return apiResponse(res, {
      statusCode: 200,
      message: `Bulk delete completed: ${result.deletedCount} deleted, ${result.skippedCount} skipped`,
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = baseController;

