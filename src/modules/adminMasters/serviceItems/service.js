const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const {
  createAdminMasterService,
  createHttpError,
  parsePositiveInt,
  parseBooleanFilter,
  ensureForeignKey,
  resolveSlug,
  prisma
} = require('../common');
const { createAuditLog, buildChangeDetails } = require('../../../common/utils/audit.util');
const {
  normalizeStoredServiceItemName,
  normalizeStoredServiceItemModel,
  buildServiceItemUniqueKey,
  buildDuplicateServiceItemMessage,
  createDuplicateServiceItemError,
  findDuplicateServiceItem
} = require('../../../common/utils/serviceItemUniqueness.util');

const serviceItemSelect = {
  id: true,
  categoryId: true,
  name: true,
  model: true,
  slug: true,
  description: true,
  defaultPrice: true,
  estimatedMinutes: true,
  isActive: true,
  createdById: true,
  modifiedById: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  }
};

const baseService = createAdminMasterService({
  model: 'serviceItem',
  identifierField: 'slug',
  tableName: 'service_items',
  label: 'Service item',
  select: serviceItemSelect,
  fields: [
    { name: 'categoryId', type: 'int', required: true },
    { name: 'name', type: 'string', required: true },
    { name: 'model', type: 'string' },
    { name: 'description', type: 'string' },
    { name: 'defaultPrice', type: 'decimal', required: true },
    { name: 'estimatedMinutes', type: 'optionalInt' },
    { name: 'isActive', type: 'boolean' }
  ],
  hasIsActive: true,
  hasCreatedById: true,
  hasModifiedById: true,
  slugFrom: (data) => [data.name, data.model].filter(Boolean).join(' '),
  searchFields: ['name', 'model', 'slug', 'description', 'category.name'],
  filterFields: ['categoryId', 'model'],
  validateRelations: async (data) => {
    await ensureForeignKey({ model: 'serviceCategory', id: data.categoryId, label: 'categoryId' });
  },
  validateUnique: async (data, excludeId, currentRecord) => {
    const candidateName = data.name !== undefined ? data.name : currentRecord?.name;
    const candidateModel = Object.prototype.hasOwnProperty.call(data, 'model')
      ? data.model
      : currentRecord?.model;

    const duplicate = await findDuplicateServiceItem(prisma, {
      name: candidateName,
      model: candidateModel,
      excludeId
    });

    if (duplicate) {
      throw createDuplicateServiceItemError(candidateName, candidateModel);
    }
  },
  recordName: (serviceItem) => serviceItem.name
});

const ALLOWED_CATEGORY_SLUGS = new Set(['mechanical', 'body-shop', 'water-wash']);

const normalizeString = (str) => String(str || '').replace(/[\s\-_]/g, '').toLowerCase();

const normalizeHeaderKey = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const HEADER_ALIASES = {
  id: ['id', 'serviceitemid', 'itemid'],
  name: ['serviceitemname', 'name', 'itemname', 'serviceitem'],
  model: ['model', 'vehiclemodel', 'truckmodel', 'modelname'],
  categoryName: ['categorygroup', 'category', 'categoryname'],
  price: ['baseprice', 'defaultprice', 'price', 'amount'],
  estimatedMinutes: ['estdurationmins', 'estimatedminutes', 'estimateddurationmins', 'estimatedduration', 'durationmins', 'duration'],
  description: ['description', 'desc', 'details'],
  status: ['statusactiveinactive', 'status', 'isactive', 'active']
};

const extractCellText = (row, columnIndex) => {
  if (!columnIndex) return '';
  const cell = row.getCell(columnIndex);
  if (!cell || cell.value === null || cell.value === undefined) return '';
  if (typeof cell.value === 'object') {
    if (cell.value.text !== undefined) return String(cell.value.text).trim();
    if (cell.value.result !== undefined) return String(cell.value.result).trim();
  }
  return String(cell.value).trim();
};

const resolveColumnMap = (headerRow) => {
  const columnMap = {
    id: null,
    name: null,
    model: null,
    categoryName: null,
    price: null,
    estimatedMinutes: null,
    description: null,
    status: null
  };

  headerRow.eachCell((cell, colNumber) => {
    const normalized = normalizeHeaderKey(
      typeof cell.value === 'object' && cell.value?.text ? cell.value.text : cell.value
    );
    if (!normalized) return;

    Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
      if (!columnMap[field] && aliases.includes(normalized)) {
        columnMap[field] = colNumber;
      }
    });
  });

  if (!columnMap.name || !columnMap.categoryName) {
    return {
      id: null,
      name: 1,
      categoryName: 2,
      price: 3,
      estimatedMinutes: 4,
      description: 5,
      status: 6
    };
  }

  return columnMap;
};

const parseStatusValue = (rawStatus) => {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  if (!normalized) return { specified: false, value: undefined, valid: true };
  if (['active', 'true', '1', 'yes'].includes(normalized)) return { specified: true, value: true, valid: true };
  if (['inactive', 'false', '0', 'no'].includes(normalized)) return { specified: true, value: false, valid: true };
  return { specified: true, value: undefined, valid: false };
};

const parseOptionalDuration = (rawValue) => {
  if (!rawValue) return { value: null, valid: true };
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 2147483647) {
    return { value: null, valid: false };
  }
  return { value: parsed, valid: true };
};

const parseSpreadsheetRows = async (fileBuffer) => {
  if (!fileBuffer) {
    throw createHttpError(400, 'No file provided for import');
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(fileBuffer);
  } catch (xlsxError) {
    try {
      await workbook.csv.read(Readable.from(fileBuffer));
    } catch (csvError) {
      throw createHttpError(400, 'Invalid file format. Please upload a valid .xlsx or .csv file.');
    }
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw createHttpError(400, 'Worksheet not found in file');
  }

  const headerRow = worksheet.getRow(1);
  const colMap = resolveColumnMap(headerRow);
  const rows = [];

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const idRaw = extractCellText(row, colMap.id);
    const name = extractCellText(row, colMap.name);
    const modelRaw = extractCellText(row, colMap.model);
    const categoryName = extractCellText(row, colMap.categoryName);
    const priceRaw = extractCellText(row, colMap.price);
    const estimatedTimeRaw = extractCellText(row, colMap.estimatedMinutes);
    const descriptionRaw = extractCellText(row, colMap.description);
    const statusRaw = extractCellText(row, colMap.status);

    const hasAnyValue = [idRaw, name, modelRaw, categoryName, priceRaw, estimatedTimeRaw, descriptionRaw, statusRaw]
      .some((val) => val !== '');

    if (!hasAnyValue) return;

    rows.push({
      rowNumber,
      idRaw,
      name: normalizeStoredServiceItemName(name),
      model: normalizeStoredServiceItemModel(modelRaw),
      categoryName,
      priceRaw,
      estimatedTimeRaw,
      description: descriptionRaw || null,
      statusRaw
    });
  });

  if (rows.length === 0) {
    throw createHttpError(400, 'No valid service item rows found in Excel file');
  }

  return rows;
};

baseService.exportServiceItems = async (query = {}) => {
  const search = query.search ? String(query.search).trim() : '';
  const isActive = parseBooleanFilter(query.isActive);
  const categoryId = parsePositiveInt(query.categoryId, undefined);

  const where = {};
  if (typeof isActive === 'boolean') {
    where.isActive = isActive;
  }
  if (categoryId) {
    where.categoryId = categoryId;
  }
  if (search) {
    where.OR = [
      { name: { contains: search } },
      { model: { contains: search } },
      { slug: { contains: search } },
      { description: { contains: search } },
      { category: { is: { name: { contains: search } } } }
    ];
  }

  const items = await prisma.serviceItem.findMany({
    where,
    select: serviceItemSelect,
    orderBy: [{ categoryId: 'asc' }, { id: 'asc' }]
  });

  return items.map((item) => ({
    id: item.id,
    name: item.name,
    model: item.model || '',
    categoryGroup: item.category?.name || '',
    basePrice: Number(item.defaultPrice || 0),
    estimatedMinutes: item.estimatedMinutes ?? '',
    description: item.description || '',
    status: item.isActive === false ? 'INACTIVE' : 'ACTIVE'
  }));
};

baseService.importServiceItems = async (fileBuffer, actorUserId) => {
  const rows = await parseSpreadsheetRows(fileBuffer);

  const [allCategories, allItems] = await Promise.all([
    prisma.serviceCategory.findMany({}),
    prisma.serviceItem.findMany({})
  ]);

  const byId = new Map();
  const byNameAndModel = new Map();

  const indexItem = (item) => {
    byId.set(item.id, item);
    byNameAndModel.set(buildServiceItemUniqueKey(item.name, item.model), item);
  };

  const unindexItem = (item) => {
    if (!item) return;
    byNameAndModel.delete(buildServiceItemUniqueKey(item.name, item.model));
  };

  allItems.forEach(indexItem);

  const validCategoryNames = allCategories
    .filter((c) => c.isActive !== false && ALLOWED_CATEGORY_SLUGS.has(c.slug))
    .map((c) => c.name)
    .join(', ');

  let createdCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let skippedCount = 0;
  const errors = [];
  const seenRowIds = new Set();
  const seenNameModelKeys = new Set();

  for (const row of rows) {
    try {
      if (!row.name || !row.categoryName) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Service Item Name and Category Group are required. Skipped.`);
        continue;
      }

      if (row.name.length > 150) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Service Item Name cannot exceed 150 characters. Skipped.`);
        continue;
      }

      const rawCategoryNorm = normalizeString(row.categoryName);
      let category = allCategories.find(
        (c) => normalizeString(c.name) === rawCategoryNorm || normalizeString(c.slug) === rawCategoryNorm
      );

      if (category && !ALLOWED_CATEGORY_SLUGS.has(category.slug)) {
        category = undefined;
      }

      if (!category) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Invalid Category Group "${row.categoryName}". Allowed: ${validCategoryNames || 'Mechanical, Body Shop, Water Wash'}. Skipped.`);
        continue;
      }

      const parsedPrice = Number.parseFloat(row.priceRaw);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 99999999.99) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Invalid Base Price "${row.priceRaw}". Must be greater than 0. Skipped.`);
        continue;
      }

      const durationResult = parseOptionalDuration(row.estimatedTimeRaw);
      if (!durationResult.valid) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Invalid Est. Duration "${row.estimatedTimeRaw}". Must be a positive whole number. Skipped.`);
        continue;
      }

      const statusResult = parseStatusValue(row.statusRaw);
      if (!statusResult.valid) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Invalid Status "${row.statusRaw}". Use ACTIVE or INACTIVE. Skipped.`);
        continue;
      }

      if (row.model && row.model.length > 100) {
        skippedCount++;
        errors.push(`Row ${row.rowNumber}: Model cannot exceed 100 characters. Skipped.`);
        continue;
      }

      const formattedPrice = parsedPrice.toFixed(2);
      const nameModelKey = buildServiceItemUniqueKey(row.name, row.model);

      let targetItem = null;
      if (row.idRaw) {
        const parsedId = Number(row.idRaw);
        if (!Number.isInteger(parsedId) || parsedId <= 0) {
          skippedCount++;
          errors.push(`Row ${row.rowNumber}: Invalid ID "${row.idRaw}". Skipped.`);
          continue;
        }
        if (seenRowIds.has(parsedId)) {
          skippedCount++;
          errors.push(`Row ${row.rowNumber}: Duplicate ID ${parsedId} in uploaded file. Skipped.`);
          continue;
        }
        targetItem = byId.get(parsedId) || null;
        if (!targetItem) {
          skippedCount++;
          errors.push(`Row ${row.rowNumber}: Service item ID ${parsedId} not found. Skipped.`);
          continue;
        }
        seenRowIds.add(parsedId);
      } else {
        if (seenNameModelKeys.has(nameModelKey)) {
          skippedCount++;
          errors.push(`Row ${row.rowNumber}: Duplicate in uploaded file - ${buildDuplicateServiceItemMessage(row.name, row.model)}. Skipped.`);
          continue;
        }
        targetItem = byNameAndModel.get(nameModelKey) || null;
      }

      seenNameModelKeys.add(nameModelKey);

      if (targetItem) {
        const conflict = byNameAndModel.get(nameModelKey);
        if (conflict && conflict.id !== targetItem.id) {
          skippedCount++;
          errors.push(`Row ${row.rowNumber}: ${buildDuplicateServiceItemMessage(row.name, row.model)}. Skipped.`);
          continue;
        }

        const nextIsActive = statusResult.specified ? statusResult.value : targetItem.isActive;
        const priceChanged = Math.abs(Number(targetItem.defaultPrice || 0) - parsedPrice) >= 0.005;
        const nameChanged = targetItem.name !== row.name;
        const modelChanged = (targetItem.model || null) !== (row.model || null);
        const categoryChanged = targetItem.categoryId !== category.id;
        const durationChanged = (targetItem.estimatedMinutes ?? null) !== durationResult.value;
        const descriptionChanged = (targetItem.description || null) !== row.description;
        const statusChanged = Boolean(targetItem.isActive) !== Boolean(nextIsActive);

        if (!priceChanged && !nameChanged && !modelChanged && !categoryChanged && !durationChanged && !descriptionChanged && !statusChanged) {
          unchangedCount++;
          continue;
        }

        const slugSource = [row.name, row.model].filter(Boolean).join(' ');
        const nextSlug = (nameChanged || modelChanged)
          ? await resolveSlug({ model: 'serviceItem', source: slugSource, excludeId: targetItem.id })
          : targetItem.slug;

        const updateData = {
          categoryId: category.id,
          name: row.name,
          model: row.model || null,
          slug: nextSlug,
          description: row.description,
          defaultPrice: formattedPrice,
          estimatedMinutes: durationResult.value,
          isActive: nextIsActive,
          modifiedById: actorUserId || null
        };

        const updatedRecord = await prisma.$transaction(async (tx) => {
          const updated = await tx.serviceItem.update({
            where: { id: targetItem.id },
            data: updateData
          });

          if (actorUserId) {
            await createAuditLog(tx, {
              tableName: 'service_items',
              recordId: updated.id,
              actionType: 'UPDATE',
              performedByUserId: actorUserId,
              recordName: updated.name,
              comments: 'Service item updated via Excel upload',
              details: buildChangeDetails(targetItem, updated, Object.keys(updateData))
            });
          }

          return updated;
        });

        unindexItem(targetItem);
        indexItem(updatedRecord);
        updatedCount++;
      } else {
        const nextIsActive = statusResult.specified ? statusResult.value : true;
        const slugSource = [row.name, row.model].filter(Boolean).join(' ');
        const itemSlug = await resolveSlug({ model: 'serviceItem', source: slugSource });
        const createData = {
          categoryId: category.id,
          name: row.name,
          model: row.model || null,
          slug: itemSlug,
          description: row.description,
          defaultPrice: formattedPrice,
          estimatedMinutes: durationResult.value,
          isActive: nextIsActive,
          createdById: actorUserId || null
        };

        const createdRecord = await prisma.$transaction(async (tx) => {
          const created = await tx.serviceItem.create({ data: createData });

          if (actorUserId) {
            await createAuditLog(tx, {
              tableName: 'service_items',
              recordId: created.id,
              actionType: 'CREATE',
              performedByUserId: actorUserId,
              recordName: created.name,
              comments: 'Service item imported via Excel upload',
              details: Object.entries(createData).map(([fieldName, newValue]) => ({
                fieldName,
                oldValue: null,
                newValue,
                dataType: typeof newValue
              }))
            });
          }

          return created;
        });

        indexItem(createdRecord);
        createdCount++;
      }
    } catch (err) {
      skippedCount++;
      errors.push(`Row ${row.rowNumber}: Failed to process "${row.name || row.idRaw}" - ${err.message}`);
    }
  }

  return {
    totalRows: rows.length,
    createdCount,
    importedCount: createdCount,
    updatedCount,
    unchangedCount,
    skippedCount,
    errors
  };
};

const findServiceItemByIdentifier = async (identifier) => {
  const parsedId = Number(identifier);
  const isNumericId = Number.isInteger(parsedId) && parsedId > 0;
  const where = isNumericId ? { id: parsedId } : { slug: String(identifier || '').trim() };

  const record = await prisma.serviceItem.findFirst({
    where,
    select: { id: true, name: true, slug: true, defaultPrice: true }
  });

  if (!record) {
    throw createHttpError(404, 'Service item not found');
  }

  return record;
};

baseService.deleteServiceItem = async (identifier, actorUserId) => {
  const record = await findServiceItemByIdentifier(identifier);

  const usageCount = await prisma.jobCardService.count({
    where: { serviceItemId: record.id }
  });

  if (usageCount > 0) {
    throw createHttpError(
      409,
      `Service item "${record.name}" is used in ${usageCount} job card record(s) and cannot be deleted. Deactivate it using the status switch instead.`
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.serviceItem.delete({ where: { id: record.id } });

    if (actorUserId) {
      await createAuditLog(tx, {
        tableName: 'service_items',
        recordId: record.id,
        actionType: 'DELETE',
        performedByUserId: actorUserId,
        recordName: record.name,
        comments: 'Service item deleted',
        details: [
          {
            fieldName: 'name',
            oldValue: record.name,
            newValue: null,
            dataType: 'string'
          }
        ]
      });
    }
  });

  return {
    deletedId: record.id,
    name: record.name
  };
};

baseService.bulkDeleteServiceItems = async (ids, actorUserId) => {
  const uniqueIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
  const existingItems = await prisma.serviceItem.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, name: true }
  });

  const itemMap = new Map(existingItems.map((item) => [item.id, item]));
  const foundIds = existingItems.map((item) => item.id);

  const usageCounts = foundIds.length > 0
    ? await prisma.jobCardService.groupBy({
        by: ['serviceItemId'],
        where: { serviceItemId: { in: foundIds } },
        _count: { _all: true }
      })
    : [];

  const usageMap = new Map(usageCounts.map((row) => [row.serviceItemId, row._count._all]));

  const deletableItems = [];
  const skipped = [];

  for (const id of uniqueIds) {
    const item = itemMap.get(id);
    if (!item) {
      skipped.push({ id, name: null, reason: 'Service item not found' });
      continue;
    }

    const usage = usageMap.get(id) || 0;
    if (usage > 0) {
      skipped.push({
        id: item.id,
        name: item.name,
        reason: `Used in ${usage} job card record(s); deactivate instead`
      });
      continue;
    }

    deletableItems.push(item);
  }

  const deletedIds = deletableItems.map((item) => item.id);

  if (deletedIds.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.serviceItem.deleteMany({
        where: { id: { in: deletedIds } }
      });

      if (actorUserId) {
        for (const item of deletableItems) {
          await createAuditLog(tx, {
            tableName: 'service_items',
            recordId: item.id,
            actionType: 'DELETE',
            performedByUserId: actorUserId,
            recordName: item.name,
            comments: 'Service item bulk deleted',
            details: [
              {
                fieldName: 'name',
                oldValue: item.name,
                newValue: null,
                dataType: 'string'
              }
            ]
          });
        }
      }
    });
  }

  return {
    deletedCount: deletedIds.length,
    deletedIds,
    skippedCount: skipped.length,
    skipped
  };
};

module.exports = baseService;


