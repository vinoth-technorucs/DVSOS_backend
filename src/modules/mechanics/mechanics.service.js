const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const prisma = require('../../config/db');
const { getSocket } = require('../../config/socket');
const repository = require('./mechanics.repository');
const {
  MAX_MECHANIC_ACTIVE_VEHICLES,
  getMechanicActiveJobCounts,
  getMechanicPeriodVehicleCounts,
  computeCombinedMechanicStats
} = require('../../common/utils/mechanicWorkload.util');

const createHttpError = (statusCode, message, data = {}) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.data = data;
  return error;
};

const normalizeCategory = (value) => {
  const raw = String(value || '').trim().toLowerCase().replace(/[_\s]+/g, '-');
  if (raw.includes('body')) return 'body-shop';
  return 'mechanical';
};

const parseBoolean = (value, defaultValue = true) => {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  const text = String(value).trim().toLowerCase();
  if (['true', '1', 'active', 'yes', 'enabled'].includes(text)) return true;
  if (['false', '0', 'inactive', 'no', 'disabled'].includes(text)) return false;
  return defaultValue;
};

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const parseNonNegativeInt = (value, fallback = 0) => {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
};

const emitMechanicsUpdated = (locationId = null) => {
  try {
    const io = getSocket();
    if (io) {
      io.emit('mechanics-updated', { locationId });
    }
  } catch (err) {
    console.warn('Failed to emit mechanics-updated:', err?.message);
  }
};

const buildWhere = (query = {}) => {
  const where = {};
  const search = String(query.search || '').trim();
  const category = query.category && query.category !== 'all' ? normalizeCategory(query.category) : null;
  const locationId = query.locationId ? parsePositiveInt(query.locationId, null) : null;

  if (query.isActive !== undefined && query.isActive !== 'all' && query.isActive !== '') {
    where.isActive = parseBoolean(query.isActive, true);
  }
  if (category) {
    where.category = category;
  }
  if (locationId) {
    where.locationId = locationId;
  }
  if (search) {
    where.OR = [
      { fullName: { contains: search } },
      { mobileNo: { contains: search } }
    ];
  }

  return where;
};

const enrichMechanics = async (mechanics, { targetYear = new Date().getFullYear(), locationId = null } = {}) => {
  const ids = mechanics.map((m) => m.id);
  const [activeMap, periodMap] = await Promise.all([
    getMechanicActiveJobCounts(prisma, ids, { locationId, idField: 'mechanicId' }),
    getMechanicPeriodVehicleCounts(prisma, ids, { locationId, idField: 'mechanicId', targetYear })
  ]);

  return mechanics.map((mechanic) => {
    const activeJobCount = activeMap.get(mechanic.id) || 0;
    const liveCounts = periodMap.get(mechanic.id) || {};
    const stats = computeCombinedMechanicStats(mechanic, liveCounts, activeJobCount, targetYear);

    return {
      id: mechanic.id,
      locationId: mechanic.locationId,
      location: mechanic.location,
      fullName: mechanic.fullName,
      mobileNo: mechanic.mobileNo,
      mobile: mechanic.mobileNo,
      category: mechanic.category,
      isActive: mechanic.isActive,
      assignmentCount: mechanic._count?.workAssignments || 0,
      createdAt: mechanic.createdAt,
      updatedAt: mechanic.updatedAt,
      ...stats
    };
  });
};

const listMechanics = async (query = {}) => {
  const page = parsePositiveInt(query.page, 1);
  const limit = Math.min(parsePositiveInt(query.limit, 10), 100);
  const skip = (page - 1) * limit;
  const targetYear = parsePositiveInt(query.year, new Date().getFullYear());
  const where = buildWhere(query);

  const { mechanics, total } = await repository.listMechanics({ where, skip, take: limit });
  const enriched = await enrichMechanics(mechanics, { targetYear });

  return {
    mechanics: enriched,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      year: targetYear
    }
  };
};

const listMechanicDropdown = async (query = {}, actor = null) => {
  const requestedLocationId = query.locationId ? parsePositiveInt(query.locationId, null) : null;
  const locationId = actor?.locationId ? Number(actor.locationId) : requestedLocationId;
  const category = query.category ? normalizeCategory(query.category) : null;
  const search = String(query.search || '').trim();

  const where = {
    isActive: true,
    ...(locationId ? { OR: [{ locationId }, { locationId: null }] } : {}),
    ...(category ? { category } : {}),
    ...(search ? {
      AND: [
        {
          OR: [
            { fullName: { contains: search } },
            { mobileNo: { contains: search } }
          ]
        }
      ]
    } : {})
  };

  const mechanics = await repository.findAllMechanics({ where });
  const enriched = await enrichMechanics(mechanics, { locationId });

  return enriched.sort((a, b) => a.activeJobCount - b.activeJobCount || a.fullName.localeCompare(b.fullName));
};

const getMechanicDetail = async (id, query = {}) => {
  const mechanic = await repository.findMechanicById(id);
  if (!mechanic) {
    throw createHttpError(404, 'Mechanic not found');
  }
  const targetYear = parsePositiveInt(query.year, new Date().getFullYear());
  const [enriched] = await enrichMechanics([mechanic], { targetYear });
  return enriched;
};

const buildMechanicPayload = (body = {}, actorUserId = null, isUpdate = false) => {
  const currentYear = new Date().getFullYear();
  const payload = {
    fullName: String(body.fullName || '').trim(),
    mobileNo: body.mobileNo ? String(body.mobileNo).trim() : (body.mobile ? String(body.mobile).trim() : null),
    category: normalizeCategory(body.category),
    locationId: body.locationId ? parsePositiveInt(body.locationId, null) : null,
    maxVehicleLimit: parsePositiveInt(body.maxVehicleLimit, MAX_MECHANIC_ACTIVE_VEHICLES),
    statsYear: parsePositiveInt(body.statsYear, currentYear),
    openingMonthlyCount: parseNonNegativeInt(body.openingMonthlyCount, 0),
    openingYearlyCount: parseNonNegativeInt(body.openingYearlyCount, 0),
    totalCompletedCount: parseNonNegativeInt(body.totalCompletedCount, 0),
    isActive: parseBoolean(body.isActive, true)
  };

  if (isUpdate) {
    payload.modifiedById = actorUserId || null;
  } else {
    payload.createdById = actorUserId || null;
    payload.modifiedById = actorUserId || null;
  }

  return payload;
};

const createMechanic = async (body, actor) => {
  const data = buildMechanicPayload(body, actor?.userId || null, false);
  const created = await repository.createMechanic(data);
  emitMechanicsUpdated(created.locationId);
  const [enriched] = await enrichMechanics([created]);
  return enriched;
};

const updateMechanic = async (id, body, actor) => {
  const current = await repository.findMechanicById(id);
  if (!current) {
    throw createHttpError(404, 'Mechanic not found');
  }

  const data = buildMechanicPayload(body, actor?.userId || null, true);
  const updated = await repository.updateMechanic(id, data);
  emitMechanicsUpdated(updated.locationId);
  const [enriched] = await enrichMechanics([updated]);
  return enriched;
};

const updateMechanicStatus = async (id, { isActive }, actor) => {
  const current = await repository.findMechanicById(id);
  if (!current) {
    throw createHttpError(404, 'Mechanic not found');
  }

  const updated = await repository.updateMechanic(id, {
    isActive,
    modifiedById: actor?.userId || null
  });
  emitMechanicsUpdated(updated.locationId);
  const [enriched] = await enrichMechanics([updated]);
  return enriched;
};

const deleteSingleMechanic = async (id, actor) => {
  const mechanic = await repository.findMechanicById(id);
  if (!mechanic) {
    throw createHttpError(404, 'Mechanic not found');
  }

  if ((mechanic._count?.workAssignments || 0) > 0) {
    await repository.updateMechanic(id, {
      isActive: false,
      modifiedById: actor?.userId || null
    });
    emitMechanicsUpdated(mechanic.locationId);
    return {
      action: 'DEACTIVATED',
      message: `${mechanic.fullName} has work history and was deactivated to preserve annual records.`
    };
  }

  await repository.deleteMechanic(id);
  emitMechanicsUpdated(mechanic.locationId);
  return {
    action: 'DELETED',
    message: `${mechanic.fullName} deleted successfully.`
  };
};

const bulkDeleteMechanics = async (ids, actor) => {
  let deletedCount = 0;
  let deactivatedCount = 0;
  const skippedIds = [];

  for (const id of ids) {
    const mechanic = await repository.findMechanicById(id);
    if (!mechanic) {
      skippedIds.push(id);
      continue;
    }

    if ((mechanic._count?.workAssignments || 0) > 0) {
      await repository.updateMechanic(id, {
        isActive: false,
        modifiedById: actor?.userId || null
      });
      deactivatedCount++;
    } else {
      await repository.deleteMechanic(id);
      deletedCount++;
    }
  }

  emitMechanicsUpdated(null);
  return {
    deletedCount,
    deactivatedCount,
    skippedIds
  };
};

const normalizeHeaderKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const HEADER_ALIASES = {
  id: ['id', 'mechanicid'],
  fullName: ['mechanicname', 'fullname', 'name'],
  mobileNo: ['mobile', 'mobileno', 'phone', 'contactnumber', 'contact'],
  category: ['category', 'department', 'dept'],
  location: ['location', 'locationcode', 'locationname', 'branch'],
  maxVehicleLimit: ['maxvehicles', 'maxvehiclelimit', 'capacity', 'maxlimit'],
  statsYear: ['statsyear', 'year', 'annualyear'],
  openingMonthlyCount: ['openingmonthcount', 'openingmonthlycount', 'monthlycount', 'monthcount', 'monthvehicles'],
  openingYearlyCount: ['openingyearcount', 'openingyearlycount', 'yearlycount', 'yearcount', 'yearvehicles'],
  totalCompletedCount: ['totalcompletedcount', 'totalvehicles', 'totalcount', 'completedcount'],
  isActive: ['status', 'isactive', 'active']
};

const resolveColumnMap = (headerRow) => {
  const map = {};
  headerRow.eachCell((cell, colNumber) => {
    const key = normalizeHeaderKey(cell.value);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(key) && !map[field]) {
        map[field] = colNumber;
      }
    }
  });
  return map;
};

const extractCellText = (row, colNumber) => {
  if (!colNumber) return '';
  const val = row.getCell(colNumber).value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && val.text) return String(val.text).trim();
  if (typeof val === 'object' && val.result !== undefined) return String(val.result).trim();
  return String(val).trim();
};

const parseSpreadsheetRows = async (fileBuffer) => {
  if (!fileBuffer) {
    throw createHttpError(400, 'No file provided for import');
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(fileBuffer);
  } catch {
    try {
      await workbook.csv.read(Readable.from(fileBuffer));
    } catch {
      throw createHttpError(400, 'Invalid file format. Please upload a valid .xlsx or .csv file.');
    }
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw createHttpError(400, 'Worksheet not found in file');
  }

  const colMap = resolveColumnMap(worksheet.getRow(1));
  if (!colMap.fullName) {
    throw createHttpError(400, 'Excel header must include a "Mechanic Name" column.');
  }

  const rows = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const record = {};
    Object.keys(HEADER_ALIASES).forEach((field) => {
      record[field] = extractCellText(row, colMap[field]);
    });

    const hasAnyValue = Object.values(record).some((v) => v !== '');
    if (!hasAnyValue) return;

    rows.push({ rowNumber, ...record });
  });

  if (rows.length === 0) {
    throw createHttpError(400, 'No valid mechanic rows found in Excel file');
  }

  return rows;
};

const importMechanicsFromExcel = async (fileBuffer, actor) => {
  const rows = await parseSpreadsheetRows(fileBuffer);
  const locations = await repository.findLocationsForLookup();
  const locationLookup = new Map();
  locations.forEach((loc) => {
    locationLookup.set(normalizeHeaderKey(loc.locationCode), loc.id);
    locationLookup.set(normalizeHeaderKey(loc.locationName), loc.id);
    locationLookup.set(String(loc.id), loc.id);
  });

  const currentYear = new Date().getFullYear();
  let createdCount = 0;
  let updatedCount = 0;
  const errors = [];

  for (const row of rows) {
    try {
      const fullName = String(row.fullName || '').trim();
      if (!fullName) {
        throw new Error('Mechanic Name is required.');
      }

      let locationId = actor?.locationId ? Number(actor.locationId) : null;
      if (row.location) {
        const matchedLocId = locationLookup.get(normalizeHeaderKey(row.location)) || locationLookup.get(row.location);
        if (!matchedLocId) {
          throw new Error(`Location "${row.location}" not found.`);
        }
        locationId = matchedLocId;
      }

      const mobileNo = row.mobileNo ? String(row.mobileNo).trim() : null;
      const data = {
        fullName,
        mobileNo,
        category: row.category ? normalizeCategory(row.category) : 'mechanical',
        locationId,
        maxVehicleLimit: parsePositiveInt(row.maxVehicleLimit, MAX_MECHANIC_ACTIVE_VEHICLES),
        statsYear: parsePositiveInt(row.statsYear, currentYear),
        openingMonthlyCount: parseNonNegativeInt(row.openingMonthlyCount, 0),
        openingYearlyCount: parseNonNegativeInt(row.openingYearlyCount, 0),
        totalCompletedCount: parseNonNegativeInt(row.totalCompletedCount, 0),
        isActive: parseBoolean(row.isActive, true),
        modifiedById: actor?.userId || null
      };

      let existing = null;
      const parsedId = parsePositiveInt(row.id, null);
      if (parsedId) {
        existing = await repository.findMechanicById(parsedId);
      }
      if (!existing && mobileNo) {
        existing = await repository.findMechanicByMobileAndLocation(mobileNo, locationId);
      }
      if (!existing) {
        existing = await repository.findMechanicByNameAndLocation(fullName, locationId);
      }

      if (existing) {
        await repository.updateMechanic(existing.id, data);
        updatedCount++;
      } else {
        await repository.createMechanic({
          ...data,
          createdById: actor?.userId || null
        });
        createdCount++;
      }
    } catch (err) {
      errors.push({
        rowNumber: row.rowNumber,
        message: err?.message || 'Failed to process row'
      });
    }
  }

  emitMechanicsUpdated(null);

  return {
    totalRows: rows.length,
    createdCount,
    updatedCount,
    failedCount: errors.length,
    errors
  };
};

const TEMPLATE_COLUMNS = [
  { header: 'ID', key: 'id', width: 8 },
  { header: 'Mechanic Name', key: 'fullName', width: 24 },
  { header: 'Mobile', key: 'mobileNo', width: 16 },
  { header: 'Category', key: 'category', width: 15 },
  { header: 'Location', key: 'location', width: 20 },
  { header: 'Max Vehicles', key: 'maxVehicleLimit', width: 14 },
  { header: 'Stats Year', key: 'statsYear', width: 12 },
  { header: 'Opening Month Count', key: 'openingMonthlyCount', width: 20 },
  { header: 'Opening Year Count', key: 'openingYearlyCount', width: 20 },
  { header: 'Total Completed Count', key: 'totalCompletedCount', width: 22 },
  { header: 'Status', key: 'status', width: 12 }
];

const buildTemplateWorkbook = async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Mechanics');
  sheet.columns = TEMPLATE_COLUMNS;

  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    id: '',
    fullName: 'Ramesh Kumar',
    mobileNo: '9876543210',
    category: 'mechanical',
    location: '',
    maxVehicleLimit: 3,
    statsYear: new Date().getFullYear(),
    openingMonthlyCount: 0,
    openingYearlyCount: 0,
    totalCompletedCount: 0,
    status: 'Active'
  });

  const infoSheet = workbook.addWorksheet('Instructions');
  infoSheet.columns = [{ header: 'Field', width: 24 }, { header: 'Instructions', width: 65 }];
  infoSheet.getRow(1).font = { bold: true };
  infoSheet.addRow(['ID', 'Optional. Provide existing ID to update a specific mechanic directly.']);
  infoSheet.addRow(['Mechanic Name', 'Required. Only mandatory field. Used as fallback match key with Location.']);
  infoSheet.addRow(['Mobile', 'Optional. If unique within Location, used to match existing rows when ID is blank.']);
  infoSheet.addRow(['Category', 'Optional. "mechanical" or "body-shop". Defaults to "mechanical".']);
  infoSheet.addRow(['Location', 'Optional. Exact location code or name from Service Center & Location.']);
  infoSheet.addRow(['Max Vehicles', 'Optional. Active vehicle limit per mechanic (defaults to 3).']);
  infoSheet.addRow(['Stats Year', 'Optional. Year for opening counts (defaults to current year).']);
  infoSheet.addRow(['Opening Month/Year Count', 'Optional historical counts; live assignments are added automatically.']);
  infoSheet.addRow(['Total Completed Count', 'Optional career opening completed count before system tracking.']);
  infoSheet.addRow(['Status', 'Optional. "Active" or "Inactive" (defaults to "Active").']);

  return workbook;
};

const buildExportWorkbook = async (query = {}) => {
  const targetYear = parsePositiveInt(query.year, new Date().getFullYear());
  const where = buildWhere(query);
  const mechanics = await repository.findAllMechanics({ where });
  const enriched = await enrichMechanics(mechanics, { targetYear });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Mechanics ${targetYear}`);
  sheet.columns = [
    ...TEMPLATE_COLUMNS,
    { header: 'Current Active Vehicles', key: 'activeJobCount', width: 22 },
    { header: 'Live Month Count', key: 'liveMonthlyCount', width: 18 },
    { header: 'Combined Month Total', key: 'monthlyVehicleCount', width: 20 },
    { header: 'Live Year Count', key: 'liveYearlyCount', width: 18 },
    { header: 'Combined Year Total', key: 'yearlyVehicleCount', width: 20 },
    { header: 'Combined Career Completed', key: 'combinedCompleted', width: 25 }
  ];
  sheet.getRow(1).font = { bold: true };

  enriched.forEach((m) => {
    sheet.addRow({
      id: m.id,
      fullName: m.fullName,
      mobileNo: m.mobileNo || '',
      category: m.category,
      location: m.location?.locationCode || m.location?.locationName || '',
      maxVehicleLimit: m.maxVehicleLimit,
      statsYear: m.statsYear,
      openingMonthlyCount: m.openingMonthlyCount,
      openingYearlyCount: m.openingYearlyCount,
      totalCompletedCount: m.totalCompletedCount - m.liveCompletedCount,
      status: m.isActive ? 'Active' : 'Inactive',
      activeJobCount: m.activeJobCount,
      liveMonthlyCount: m.liveMonthlyCount,
      monthlyVehicleCount: m.monthlyVehicleCount,
      liveYearlyCount: m.liveYearlyCount,
      yearlyVehicleCount: m.yearlyVehicleCount,
      combinedCompleted: m.totalCompletedCount
    });
  });

  return workbook;
};

module.exports = {
  listMechanics,
  listMechanicDropdown,
  getMechanicDetail,
  createMechanic,
  updateMechanic,
  updateMechanicStatus,
  deleteSingleMechanic,
  bulkDeleteMechanics,
  importMechanicsFromExcel,
  buildTemplateWorkbook,
  buildExportWorkbook
};
