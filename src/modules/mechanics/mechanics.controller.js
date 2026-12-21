const service = require('./mechanics.service');
const { apiResponse } = require('../../common/utils/apiResponse');

const listMechanics = async (req, res, next) => {
  try {
    const result = await service.listMechanics(req.query);
    return apiResponse(res, {
      message: 'Mechanics fetched successfully',
      data: { mechanics: result.mechanics },
      meta: result.meta
    });
  } catch (error) {
    return next(error);
  }
};

const listMechanicDropdown = async (req, res, next) => {
  try {
    const mechanics = await service.listMechanicDropdown(req.query, req.user);
    return apiResponse(res, {
      message: 'Mechanic dropdown fetched successfully',
      data: { users: mechanics, mechanics }
    });
  } catch (error) {
    return next(error);
  }
};

const getMechanicDetail = async (req, res, next) => {
  try {
    const mechanic = await service.getMechanicDetail(req.params.id, req.query);
    return apiResponse(res, {
      message: 'Mechanic details fetched successfully',
      data: { mechanic }
    });
  } catch (error) {
    return next(error);
  }
};

const createMechanic = async (req, res, next) => {
  try {
    const mechanic = await service.createMechanic(req.body, req.user);
    return apiResponse(res, {
      statusCode: 201,
      message: 'Mechanic created successfully',
      data: { mechanic }
    });
  } catch (error) {
    return next(error);
  }
};

const updateMechanic = async (req, res, next) => {
  try {
    const mechanic = await service.updateMechanic(req.params.id, req.body, req.user);
    return apiResponse(res, {
      message: 'Mechanic updated successfully',
      data: { mechanic }
    });
  } catch (error) {
    return next(error);
  }
};

const updateMechanicStatus = async (req, res, next) => {
  try {
    const mechanic = await service.updateMechanicStatus(req.params.id, req.body, req.user);
    return apiResponse(res, {
      message: 'Mechanic status updated successfully',
      data: { mechanic }
    });
  } catch (error) {
    return next(error);
  }
};

const deleteMechanic = async (req, res, next) => {
  try {
    const result = await service.deleteSingleMechanic(req.params.id, req.user);
    return apiResponse(res, {
      message: result.message,
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

const bulkDeleteMechanics = async (req, res, next) => {
  try {
    const result = await service.bulkDeleteMechanics(req.body.ids, req.user);
    return apiResponse(res, {
      message: 'Bulk delete completed',
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

const importMechanics = async (req, res, next) => {
  try {
    const summary = await service.importMechanicsFromExcel(req.file?.buffer, req.user);
    return apiResponse(res, {
      message: 'Mechanics Excel import completed',
      data: summary
    });
  } catch (error) {
    return next(error);
  }
};

const downloadTemplate = async (req, res, next) => {
  try {
    const workbook = await service.buildTemplateWorkbook();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mechanics-import-template.xlsx"');
    await workbook.xlsx.write(res);
    return res.end();
  } catch (error) {
    return next(error);
  }
};

const exportMechanics = async (req, res, next) => {
  try {
    const workbook = await service.buildExportWorkbook(req.query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mechanics-export.xlsx"');
    await workbook.xlsx.write(res);
    return res.end();
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  listMechanics,
  listMechanicDropdown,
  getMechanicDetail,
  createMechanic,
  updateMechanic,
  updateMechanicStatus,
  deleteMechanic,
  bulkDeleteMechanics,
  importMechanics,
  downloadTemplate,
  exportMechanics
};
