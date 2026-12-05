const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const {
  DEFAULT_JSON_PATH,
  parseCliArgs,
  describeConnectionTarget
} = require('./dumpSchema');

const BATCH_CONCURRENCY = 10;

const runInBatches = async (items, fn) => {
  for (let i = 0; i < items.length; i += BATCH_CONCURRENCY) {
    const batch = items.slice(i, i + BATCH_CONCURRENCY);
    await Promise.all(batch.map(fn));
  }
};

const normKey = (value) => (value === null || value === undefined ? '' : String(value).toLowerCase());

const toDateOrUndefined = (value) => (value ? new Date(value) : undefined);

const toDateOnlyOrNull = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`) : null);

const createIdResolver = () => {
  const maps = {
    states: new Map(),
    districts: new Map(),
    serviceCenters: new Map(),
    locations: new Map(),
    roles: new Map(),
    users: new Map(),
    menus: new Map(),
    modules: new Map(),
    statusMasters: new Map(),
    serviceCategories: new Map(),
    stageTimeLimits: new Map()
  };

  const set = (tableKey, oldId, newId) => {
    maps[tableKey].set(Number(oldId), Number(newId));
  };

  const get = (tableKey, oldId, required = false) => {
    if (oldId === null || oldId === undefined) return null;
    const resolved = maps[tableKey].get(Number(oldId));
    if (resolved === undefined && required) {
      throw new Error(`Missing mapped ID for ${tableKey} (source id=${oldId})`);
    }
    return resolved ?? null;
  };

  return { set, get };
};

const syncByLookup = async ({
  rows,
  existingRows,
  getKey,
  getExistingKey = getKey,
  getSourceKey = getKey,
  createData,
  updateData,
  modelClient,
  onSynced
}) => {
  const existingMap = new Map();
  for (const existing of existingRows) {
    existingMap.set(getExistingKey(existing), existing);
  }

  let created = 0;
  let updated = 0;

  await runInBatches(rows, async (row) => {
    const key = getSourceKey(row);
    const match = existingMap.get(key);
    let saved;

    if (match) {
      saved = await modelClient.update({
        where: { id: match.id },
        data: updateData(row)
      });
      updated += 1;
    } else {
      saved = await modelClient.create({
        data: createData(row)
      });
      created += 1;
    }

    if (onSynced) {
      onSynced(row, saved);
    }
  });

  return { created, updated };
};

const pushDump = async (options = {}) => {
  const envPath = options.envPath || path.resolve(__dirname, '../../.env');
  require('dotenv').config({ path: envPath });

  const jsonPath = path.resolve(options.filePath || DEFAULT_JSON_PATH);
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Dump file not found: ${jsonPath}`);
  }

  const dump = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const tables = dump.tables || {};
  const targetUrl = options.targetUrl || process.env.TARGET_DATABASE_URL || process.env.DATABASE_URL;

  if (!targetUrl) {
    throw new Error('TARGET_DATABASE_URL or DATABASE_URL is required to push dump');
  }

  const targetLabel = describeConnectionTarget(targetUrl);
  const sourceLabel = dump.metadata && dump.metadata.source ? dump.metadata.source : 'unknown';

  console.log(`Dump file: ${jsonPath}`);
  console.log(`Dump exported from: ${sourceLabel} at ${dump.metadata?.exportedAt || 'unknown'}`);
  console.log(`Target database: ${targetLabel}`);

  if (options.dryRun) {
    console.log('Dry-run mode enabled. Row counts to push:');
    for (const [key, list] of Object.entries(tables)) {
      console.log(`  ${key}: ${Array.isArray(list) ? list.length : 0}`);
    }
    return { dryRun: true, target: targetLabel };
  }

  if (targetLabel === sourceLabel && !options.force) {
    throw new Error(
      `Target database (${targetLabel}) matches the dump source. Pass --force if you intentionally want to push back to the source database.`
    );
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: targetUrl } }
  });

  const ids = createIdResolver();
  const summary = {};

  try {
    summary.states = await syncByLookup({
      rows: tables.states || [],
      existingRows: await prisma.state.findMany({ select: { id: true, stateCode: true } }),
      getKey: (r) => normKey(r.stateCode),
      modelClient: prisma.state,
      createData: (r) => ({
        stateName: r.stateName,
        stateCode: r.stateCode,
        slug: r.slug,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        stateName: r.stateName,
        slug: r.slug,
        isActive: r.isActive
      }),
      onSynced: (src, saved) => ids.set('states', src.id, saved.id)
    });

    summary.districts = await syncByLookup({
      rows: tables.districts || [],
      existingRows: await prisma.district.findMany({ select: { id: true, stateId: true, districtName: true } }),
      getExistingKey: (r) => `${r.stateId}::${normKey(r.districtName)}`,
      getSourceKey: (r) => `${ids.get('states', r.stateId, true)}::${normKey(r.districtName)}`,
      modelClient: prisma.district,
      createData: (r) => ({
        stateId: ids.get('states', r.stateId, true),
        districtName: r.districtName,
        slug: r.slug,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        slug: r.slug,
        isActive: r.isActive
      }),
      onSynced: (src, saved) => ids.set('districts', src.id, saved.id)
    });

    summary.serviceCenters = await syncByLookup({
      rows: tables.serviceCenters || [],
      existingRows: await prisma.serviceCenter.findMany({ select: { id: true, serviceCenterCode: true } }),
      getKey: (r) => normKey(r.serviceCenterCode),
      modelClient: prisma.serviceCenter,
      createData: (r) => ({
        serviceCenterCode: r.serviceCenterCode,
        serviceCenterName: r.serviceCenterName,
        gstNumber: r.gstNumber,
        contactPhone: r.contactPhone,
        contactEmail: r.contactEmail,
        logoUrl: r.logoUrl,
        websiteUrl: r.websiteUrl,
        tax: r.tax,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        serviceCenterName: r.serviceCenterName,
        gstNumber: r.gstNumber,
        contactPhone: r.contactPhone,
        contactEmail: r.contactEmail,
        logoUrl: r.logoUrl,
        websiteUrl: r.websiteUrl,
        tax: r.tax,
        isActive: r.isActive
      }),
      onSynced: (src, saved) => ids.set('serviceCenters', src.id, saved.id)
    });

    summary.locations = await syncByLookup({
      rows: tables.locations || [],
      existingRows: await prisma.location.findMany({ select: { id: true, locationCode: true } }),
      getKey: (r) => normKey(r.locationCode),
      modelClient: prisma.location,
      createData: (r) => ({
        serviceCenterId: ids.get('serviceCenters', r.serviceCenterId, true),
        stateId: ids.get('states', r.stateId, true),
        districtId: ids.get('districts', r.districtId, true),
        locationHeadUserId: null,
        locationCode: r.locationCode,
        locationName: r.locationName,
        slug: r.slug,
        locationType: r.locationType,
        address: r.address,
        city: r.city,
        pincode: r.pincode,
        latitude: r.latitude,
        longitude: r.longitude,
        contactPhone: r.contactPhone,
        contactEmail: r.contactEmail,
        isActive: r.isActive,
        kioskKey: r.kioskKey,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        serviceCenterId: ids.get('serviceCenters', r.serviceCenterId, true),
        stateId: ids.get('states', r.stateId, true),
        districtId: ids.get('districts', r.districtId, true),
        locationName: r.locationName,
        slug: r.slug,
        locationType: r.locationType,
        address: r.address,
        city: r.city,
        pincode: r.pincode,
        latitude: r.latitude,
        longitude: r.longitude,
        contactPhone: r.contactPhone,
        contactEmail: r.contactEmail,
        isActive: r.isActive,
        kioskKey: r.kioskKey
      }),
      onSynced: (src, saved) => ids.set('locations', src.id, saved.id)
    });

    summary.roles = await syncByLookup({
      rows: tables.roles || [],
      existingRows: await prisma.role.findMany({ select: { id: true, slug: true } }),
      getKey: (r) => normKey(r.slug),
      modelClient: prisma.role,
      createData: (r) => ({
        name: r.name,
        slug: r.slug,
        description: r.description,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        name: r.name,
        description: r.description,
        isActive: r.isActive
      }),
      onSynced: (src, saved) => ids.set('roles', src.id, saved.id)
    });

    summary.users = await syncByLookup({
      rows: tables.users || [],
      existingRows: await prisma.user.findMany({ select: { id: true, emailId: true } }),
      getKey: (r) => normKey(r.emailId),
      modelClient: prisma.user,
      createData: (r) => ({
        fullName: r.fullName,
        emailId: r.emailId,
        mobileNo: r.mobileNo,
        dob: toDateOnlyOrNull(r.dob),
        slug: r.slug,
        licenceNumber: r.licenceNumber,
        emergencyContact: r.emergencyContact,
        gender: r.gender,
        address: r.address,
        passwordHash: r.passwordHash,
        employeeCode: r.employeeCode,
        isActive: r.isActive,
        lastLoginAt: null,
        roleId: ids.get('roles', r.roleId, true),
        locationId: ids.get('locations', r.locationId),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        fullName: r.fullName,
        mobileNo: r.mobileNo,
        dob: toDateOnlyOrNull(r.dob),
        slug: r.slug,
        licenceNumber: r.licenceNumber,
        emergencyContact: r.emergencyContact,
        gender: r.gender,
        address: r.address,
        passwordHash: r.passwordHash,
        employeeCode: r.employeeCode,
        isActive: r.isActive,
        lastLoginAt: null,
        roleId: ids.get('roles', r.roleId, true),
        locationId: ids.get('locations', r.locationId)
      }),
      onSynced: (src, saved) => ids.set('users', src.id, saved.id)
    });

    await runInBatches(
      (tables.users || []).filter((r) => r.createdById || r.modifiedById),
      (r) =>
        prisma.user.update({
          where: { id: ids.get('users', r.id, true) },
          data: {
            createdById: ids.get('users', r.createdById),
            modifiedById: ids.get('users', r.modifiedById)
          }
        })
    );

    await runInBatches(
      (tables.serviceCenters || []).filter((r) => r.createdById || r.modifiedById),
      (r) =>
        prisma.serviceCenter.update({
          where: { id: ids.get('serviceCenters', r.id, true) },
          data: {
            createdById: ids.get('users', r.createdById),
            modifiedById: ids.get('users', r.modifiedById)
          }
        })
    );

    await runInBatches(
      (tables.locations || []).filter((r) => r.locationHeadUserId || r.createdById || r.modifiedById),
      (r) =>
        prisma.location.update({
          where: { id: ids.get('locations', r.id, true) },
          data: {
            locationHeadUserId: ids.get('users', r.locationHeadUserId),
            createdById: ids.get('users', r.createdById),
            modifiedById: ids.get('users', r.modifiedById)
          }
        })
    );

    await runInBatches(
      (tables.roles || []).filter((r) => r.createdById || r.modifiedById),
      (r) =>
        prisma.role.update({
          where: { id: ids.get('roles', r.id, true) },
          data: {
            createdById: ids.get('users', r.createdById),
            modifiedById: ids.get('users', r.modifiedById)
          }
        })
    );

    summary.menus = await syncByLookup({
      rows: tables.menus || [],
      existingRows: await prisma.menu.findMany({ select: { id: true, module: true, path: true } }),
      getKey: (r) => `${normKey(r.module)}::${normKey(r.path)}`,
      modelClient: prisma.menu,
      createData: (r) => ({
        module: r.module,
        parentId: null,
        name: r.name,
        path: r.path,
        icon: r.icon,
        sequence: r.sequence,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        name: r.name,
        icon: r.icon,
        sequence: r.sequence,
        isActive: r.isActive
      }),
      onSynced: (src, saved) => ids.set('menus', src.id, saved.id)
    });

    await runInBatches(
      (tables.menus || []).filter((r) => r.parentId !== null && r.parentId !== undefined),
      (r) =>
        prisma.menu.update({
          where: { id: ids.get('menus', r.id, true) },
          data: { parentId: ids.get('menus', r.parentId, true) }
        })
    );

    summary.roleMenuPermissions = await syncByLookup({
      rows: tables.roleMenuPermissions || [],
      existingRows: await prisma.roleMenuPermission.findMany({ select: { id: true, roleId: true, menuId: true } }),
      getExistingKey: (r) => `${r.roleId}::${r.menuId}`,
      getSourceKey: (r) => `${ids.get('roles', r.roleId, true)}::${ids.get('menus', r.menuId, true)}`,
      modelClient: prisma.roleMenuPermission,
      createData: (r) => ({
        roleId: ids.get('roles', r.roleId, true),
        menuId: ids.get('menus', r.menuId, true),
        canRead: r.canRead,
        canCreate: r.canCreate,
        canUpdate: r.canUpdate,
        canDelete: r.canDelete,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        canRead: r.canRead,
        canCreate: r.canCreate,
        canUpdate: r.canUpdate,
        canDelete: r.canDelete
      })
    });

    summary.modules = await syncByLookup({
      rows: tables.modules || [],
      existingRows: await prisma.module.findMany({ select: { id: true, moduleCode: true } }),
      getKey: (r) => normKey(r.moduleCode),
      modelClient: prisma.module,
      createData: (r) => ({
        moduleCode: r.moduleCode,
        moduleName: r.moduleName,
        slug: r.slug,
        description: r.description,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        moduleName: r.moduleName,
        slug: r.slug,
        description: r.description,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      }),
      onSynced: (src, saved) => ids.set('modules', src.id, saved.id)
    });

    summary.statusMasters = await syncByLookup({
      rows: tables.statusMasters || [],
      existingRows: await prisma.statusMaster.findMany({ select: { id: true, moduleId: true, statusCode: true } }),
      getExistingKey: (r) => `${r.moduleId}::${normKey(r.statusCode)}`,
      getSourceKey: (r) => `${ids.get('modules', r.moduleId, true)}::${normKey(r.statusCode)}`,
      modelClient: prisma.statusMaster,
      createData: (r) => ({
        moduleId: ids.get('modules', r.moduleId, true),
        statusCode: r.statusCode,
        statusName: r.statusName,
        slug: r.slug,
        description: r.description,
        sortOrder: r.sortOrder,
        isFinal: r.isFinal,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        statusName: r.statusName,
        slug: r.slug,
        description: r.description,
        sortOrder: r.sortOrder,
        isFinal: r.isFinal,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      }),
      onSynced: (src, saved) => ids.set('statusMasters', src.id, saved.id)
    });

    summary.bays = await syncByLookup({
      rows: tables.bays || [],
      existingRows: await prisma.bay.findMany({ select: { id: true, locationId: true, bayCode: true } }),
      getExistingKey: (r) => `${r.locationId}::${normKey(r.bayCode)}`,
      getSourceKey: (r) => `${ids.get('locations', r.locationId, true)}::${normKey(r.bayCode)}`,
      modelClient: prisma.bay,
      createData: (r) => ({
        locationId: ids.get('locations', r.locationId, true),
        bayCode: r.bayCode,
        bayName: r.bayName,
        bayType: r.bayType,
        statusId: ids.get('statusMasters', r.statusId, true),
        currentWorkAssignmentId: null,
        isActive: r.isActive,
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        bayName: r.bayName,
        bayType: r.bayType,
        statusId: ids.get('statusMasters', r.statusId, true),
        currentWorkAssignmentId: null,
        isActive: r.isActive
      })
    });

    summary.serviceCenterSettings = await syncByLookup({
      rows: tables.serviceCenterSettings || [],
      existingRows: await prisma.serviceCenterSetting.findMany({
        select: { id: true, serviceCenterId: true, locationId: true, settingKey: true }
      }),
      getExistingKey: (r) => `${r.serviceCenterId ?? 'null'}::${r.locationId ?? 'null'}::${normKey(r.settingKey)}`,
      getSourceKey: (r) => {
        const scId = ids.get('serviceCenters', r.serviceCenterId) ?? 'null';
        const locId = ids.get('locations', r.locationId) ?? 'null';
        return `${scId}::${locId}::${normKey(r.settingKey)}`;
      },
      modelClient: prisma.serviceCenterSetting,
      createData: (r) => ({
        serviceCenterId: ids.get('serviceCenters', r.serviceCenterId),
        locationId: ids.get('locations', r.locationId),
        settingKey: r.settingKey,
        settingValue: r.settingValue,
        valueType: r.valueType,
        description: r.description,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        settingValue: r.settingValue,
        valueType: r.valueType,
        description: r.description,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      })
    });

    summary.vehicleBrands = await syncByLookup({
      rows: tables.vehicleBrands || [],
      existingRows: await prisma.vehicleBrand.findMany({ select: { id: true, slug: true } }),
      getKey: (r) => normKey(r.slug),
      modelClient: prisma.vehicleBrand,
      createData: (r) => ({
        name: r.name,
        slug: r.slug,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        name: r.name,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      })
    });

    summary.serviceCategories = await syncByLookup({
      rows: tables.serviceCategories || [],
      existingRows: await prisma.serviceCategory.findMany({ select: { id: true, slug: true } }),
      getKey: (r) => normKey(r.slug),
      modelClient: prisma.serviceCategory,
      createData: (r) => ({
        name: r.name,
        slug: r.slug,
        description: r.description,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        name: r.name,
        description: r.description,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      }),
      onSynced: (src, saved) => ids.set('serviceCategories', src.id, saved.id)
    });

    summary.serviceItems = await syncByLookup({
      rows: tables.serviceItems || [],
      existingRows: await prisma.serviceItem.findMany({ select: { id: true, slug: true } }),
      getKey: (r) => normKey(r.slug),
      modelClient: prisma.serviceItem,
      createData: (r) => ({
        categoryId: ids.get('serviceCategories', r.categoryId, true),
        name: r.name,
        slug: r.slug,
        description: r.description,
        defaultPrice: r.defaultPrice,
        estimatedMinutes: r.estimatedMinutes,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        categoryId: ids.get('serviceCategories', r.categoryId, true),
        name: r.name,
        description: r.description,
        defaultPrice: r.defaultPrice,
        estimatedMinutes: r.estimatedMinutes,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      })
    });

    summary.stageTimeLimits = await syncByLookup({
      rows: tables.stageTimeLimits || [],
      existingRows: await prisma.stageTimeLimit.findMany({
        select: { id: true, locationId: true, moduleId: true, statusId: true }
      }),
      getExistingKey: (r) => `${r.locationId ?? 'null'}::${r.moduleId}::${r.statusId}`,
      getSourceKey: (r) => {
        const locId = ids.get('locations', r.locationId) ?? 'null';
        const modId = ids.get('modules', r.moduleId, true);
        const stId = ids.get('statusMasters', r.statusId, true);
        return `${locId}::${modId}::${stId}`;
      },
      modelClient: prisma.stageTimeLimit,
      createData: (r) => ({
        locationId: ids.get('locations', r.locationId),
        moduleId: ids.get('modules', r.moduleId, true),
        statusId: ids.get('statusMasters', r.statusId, true),
        stageCode: r.stageCode,
        allowedMinutes: r.allowedMinutes,
        repeatIntervalMinutes: r.repeatIntervalMinutes,
        isActive: r.isActive,
        createdById: ids.get('users', r.createdById),
        modifiedById: ids.get('users', r.modifiedById),
        createdAt: toDateOrUndefined(r.createdAt)
      }),
      updateData: (r) => ({
        stageCode: r.stageCode,
        allowedMinutes: r.allowedMinutes,
        repeatIntervalMinutes: r.repeatIntervalMinutes,
        isActive: r.isActive,
        modifiedById: ids.get('users', r.modifiedById)
      }),
      onSynced: (src, saved) => ids.set('stageTimeLimits', src.id, saved.id)
    });

    summary.stageTimeLimitRecipients = await syncByLookup({
      rows: tables.stageTimeLimitRecipients || [],
      existingRows: await prisma.stageTimeLimitRecipient.findMany({
        select: { id: true, stageTimeLimitId: true, roleId: true, userId: true }
      }),
      getExistingKey: (r) => `${r.stageTimeLimitId}::${r.roleId ?? 'null'}::${r.userId ?? 'null'}`,
      getSourceKey: (r) => {
        const limitId = ids.get('stageTimeLimits', r.stageTimeLimitId, true);
        const roleId = ids.get('roles', r.roleId) ?? 'null';
        const userId = ids.get('users', r.userId) ?? 'null';
        return `${limitId}::${roleId}::${userId}`;
      },
      modelClient: prisma.stageTimeLimitRecipient,
      createData: (r) => ({
        stageTimeLimitId: ids.get('stageTimeLimits', r.stageTimeLimitId, true),
        roleId: ids.get('roles', r.roleId),
        userId: ids.get('users', r.userId)
      }),
      updateData: (r) => ({
        roleId: ids.get('roles', r.roleId),
        userId: ids.get('users', r.userId)
      })
    });

    console.log('Push complete. Summary:');
    for (const [tableKey, counts] of Object.entries(summary)) {
      console.log(`  ${tableKey}: created=${counts.created}, updated=${counts.updated}`);
    }

    return summary;
  } finally {
    await prisma.$disconnect();
  }
};

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  pushDump({
    envPath: args.env,
    filePath: args.file,
    targetUrl: args['target-url'],
    dryRun: Boolean(args['dry-run']),
    force: Boolean(args.force)
  }).catch((error) => {
    console.error('Push dump failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  pushDump
};
