const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { PrismaClient } = require('@prisma/client');
const {
  DEFAULT_JSON_PATH,
  DEFAULT_SQL_PATH,
  DEFAULT_FULL_DUMP_SQL_PATH,
  EXCLUDED_TRANSACTIONAL_TABLES,
  TABLE_SPECS,
  TABLE_ORDER,
  parseCliArgs,
  describeConnectionTarget
} = require('./dumpSchema');

const SQL_BATCH_SIZE = 500;

const toSerializableValue = (value, type) => {
  if (value === null || value === undefined) return null;
  if (type === 'date') {
    const iso = value instanceof Date ? value.toISOString() : String(value);
    return iso.slice(0, 10);
  }
  if (type === 'datetime') {
    return value instanceof Date ? value.toISOString() : String(value);
  }
  if (type === 'decimal') {
    return typeof value === 'object' && value !== null && typeof value.toString === 'function'
      ? value.toString()
      : String(value);
  }
  if (type === 'boolean') {
    return Boolean(value);
  }
  if (type === 'int') {
    return Number(value);
  }
  return String(value);
};

const serializeTableRows = (tableKey, rows) => {
  const spec = TABLE_SPECS[tableKey];
  return rows.map((row) => {
    const serialized = {};
    for (const col of spec.columns) {
      serialized[col.field] = toSerializableValue(row[col.field], col.type);
    }
    if (tableKey === 'users') {
      serialized.lastLoginAt = null;
    }
    if (tableKey === 'bays') {
      serialized.currentWorkAssignmentId = null;
    }
    return serialized;
  });
};

const formatSqlLiteral = (value, type) => {
  if (value === null || value === undefined) return 'NULL';
  if (type === 'int') return String(Number(value));
  if (type === 'decimal') return String(value);
  if (type === 'boolean') return value ? '1' : '0';
  if (type === 'date') {
    const datePart = String(value).slice(0, 10).replace(/'/g, "''");
    return `CAST('${datePart}' AS DATE)`;
  }
  if (type === 'datetime') {
    const iso = String(value).replace(/Z$/i, '').slice(0, 23).replace(/'/g, "''");
    return `CAST('${iso}' AS DATETIME2)`;
  }
  return `N'${String(value).replace(/'/g, "''")}'`;
};

const buildInsertBlock = (tableKey, rows, overrides = {}) => {
  const spec = TABLE_SPECS[tableKey];
  if (!rows || rows.length === 0) {
    return [`-- Skipping [dbo].[${spec.sqlTable}] (0 rows)`];
  }

  const columnList = spec.columns.map((c) => `[${c.column}]`).join(', ');
  const lines = [`SET IDENTITY_INSERT [dbo].[${spec.sqlTable}] ON;`];

  for (let i = 0; i < rows.length; i += SQL_BATCH_SIZE) {
    const batch = rows.slice(i, i + SQL_BATCH_SIZE);
    const valueRows = batch.map((row) => {
      const literals = spec.columns.map((col) => {
        const val = Object.prototype.hasOwnProperty.call(overrides, col.field)
          ? overrides[col.field]
          : row[col.field];
        return formatSqlLiteral(val, col.type);
      });
      return `  (${literals.join(', ')})`;
    });
    lines.push(`INSERT INTO [dbo].[${spec.sqlTable}] (${columnList}) VALUES`);
    lines.push(`${valueRows.join(',\n')};`);
  }

  lines.push(`SET IDENTITY_INSERT [dbo].[${spec.sqlTable}] OFF;`);
  return lines;
};

const buildDeferredUpdateLines = (tableKey, rows, fields) => {
  const spec = TABLE_SPECS[tableKey];
  const colMap = new Map(spec.columns.map((c) => [c.field, c]));
  const lines = [];

  for (const row of rows) {
    const assignments = [];
    for (const field of fields) {
      if (row[field] !== null && row[field] !== undefined) {
        const col = colMap.get(field);
        assignments.push(`[${col.column}] = ${formatSqlLiteral(row[field], col.type)}`);
      }
    }
    if (assignments.length > 0) {
      lines.push(
        `UPDATE [dbo].[${spec.sqlTable}] SET ${assignments.join(', ')} WHERE [id] = ${Number(row.id)};`
      );
    }
  }

  return lines;
};

const buildSqlDump = (tablesData, metadata = {}) => {
  const sections = [
    '-- DVSOS Master & User Data Production Dump',
    `-- Generated At: ${metadata.exportedAt || new Date().toISOString()}`,
    `-- Source: ${metadata.source || 'unknown'}`,
    '',
    'SET NOCOUNT ON;',
    'SET XACT_ABORT ON;',
    '',
    'BEGIN TRY',
    '  BEGIN TRANSACTION;',
    ''
  ];

  const pushLines = (lines) => {
    for (const line of lines) {
      sections.push(line ? `  ${line}` : '');
    }
    sections.push('');
  };

  pushLines(buildInsertBlock('states', tablesData.states));
  pushLines(buildInsertBlock('districts', tablesData.districts));
  pushLines(
    buildInsertBlock('serviceCenters', tablesData.serviceCenters, {
      createdById: null,
      modifiedById: null
    })
  );
  pushLines(
    buildInsertBlock('locations', tablesData.locations, {
      locationHeadUserId: null,
      createdById: null,
      modifiedById: null
    })
  );
  pushLines(
    buildInsertBlock('roles', tablesData.roles, {
      createdById: null,
      modifiedById: null
    })
  );
  pushLines(
    buildInsertBlock('users', tablesData.users, {
      createdById: null,
      modifiedById: null,
      lastLoginAt: null
    })
  );

  const deferredUpdates = [
    ...buildDeferredUpdateLines('users', tablesData.users, ['createdById', 'modifiedById']),
    ...buildDeferredUpdateLines('serviceCenters', tablesData.serviceCenters, [
      'createdById',
      'modifiedById'
    ]),
    ...buildDeferredUpdateLines('locations', tablesData.locations, [
      'locationHeadUserId',
      'createdById',
      'modifiedById'
    ]),
    ...buildDeferredUpdateLines('roles', tablesData.roles, ['createdById', 'modifiedById'])
  ];

  if (deferredUpdates.length > 0) {
    pushLines(['-- Link deferred user foreign keys', ...deferredUpdates]);
  }

  pushLines(buildInsertBlock('menus', tablesData.menus, { parentId: null }));
  const menuParentUpdates = buildDeferredUpdateLines('menus', tablesData.menus, ['parentId']);
  if (menuParentUpdates.length > 0) {
    pushLines(['-- Link menu hierarchy parent references', ...menuParentUpdates]);
  }

  const remainingTables = [
    'roleMenuPermissions',
    'modules',
    'statusMasters',
    'bays',
    'serviceCenterSettings',
    'vehicleBrands',
    'serviceCategories',
    'serviceItems',
    'stageTimeLimits',
    'stageTimeLimitRecipients'
  ];

  for (const tableKey of remainingTables) {
    pushLines(buildInsertBlock(tableKey, tablesData[tableKey]));
  }

  sections.push('  -- Empty transactional tables (0 rows inserted):');
  for (const excludedTable of EXCLUDED_TRANSACTIONAL_TABLES) {
    sections.push(`  --   [dbo].[${excludedTable}]`);
  }
  sections.push('');

  sections.push('  COMMIT TRANSACTION;');
  sections.push('END TRY');
  sections.push('BEGIN CATCH');
  sections.push('  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;');
  sections.push('  THROW;');
  sections.push('END CATCH;');
  sections.push('');

  return sections.join('\n');
};

const extractLiveSchemaDdl = (sourceUrl) => {
  const prismaCliPath = path.resolve(__dirname, '../../node_modules/prisma/build/index.js');
  return execFileSync(
    process.execPath,
    [prismaCliPath, 'migrate', 'diff', '--from-empty', '--to-url', sourceUrl, '--script'],
    {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024
    }
  );
};

const buildFullSqlDump = (ddlSql, tablesData, metadata = {}) => {
  const populatedTables = TABLE_ORDER.map((key) => TABLE_SPECS[key].sqlTable).join(', ');
  const emptyTables = EXCLUDED_TRANSACTIONAL_TABLES.join(', ');

  const header = [
    '-- DVSOS Production Database Dump (Full Schema DDL + Master & User Data)',
    `-- Generated At: ${metadata.exportedAt || new Date().toISOString()}`,
    `-- Source: ${metadata.source || 'unknown'}`,
    `-- Populated Tables (${TABLE_ORDER.length}): ${populatedTables}`,
    `-- Empty Transactional Tables (${EXCLUDED_TRANSACTIONAL_TABLES.length}): ${emptyTables}`,
    '',
    '-- ============================================================================',
    '-- BATCH 1: Full Database Schema DDL (All Tables, Keys, Indexes, Foreign Keys)',
    '-- ============================================================================',
    ''
  ].join('\n');

  const dataBatchHeader = [
    '',
    'GO',
    '',
    '-- ============================================================================',
    '-- BATCH 2: Master Data & Role Users (Transactional Tables Left Empty)',
    '-- ============================================================================',
    ''
  ].join('\n');

  const dataSql = buildSqlDump(tablesData, metadata);
  return `${header}${ddlSql.trim()}\n${dataBatchHeader}${dataSql}`;
};

const inspectLiveDatabaseTables = async (prisma) => {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT TABLE_SCHEMA, TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_TYPE = 'BASE TABLE'
    ORDER BY TABLE_NAME
  `);

  const knownTables = new Set([
    ...TABLE_ORDER.map((k) => TABLE_SPECS[k].sqlTable),
    ...EXCLUDED_TRANSACTIONAL_TABLES
  ]);

  const liveTableNames = rows.map((r) => r.TABLE_NAME);
  const unmapped = liveTableNames.filter(
    (name) => !knownTables.has(name) && name !== '_prisma_migrations'
  );

  console.log(`Live Azure base tables found: ${liveTableNames.length}`);
  if (unmapped.length > 0) {
    console.warn(`Warning: unmapped live tables detected: ${unmapped.join(', ')}`);
  }

  return liveTableNames;
};

const exportDump = async (options = {}) => {
  const envPath = options.envPath || path.resolve(__dirname, '../../.env');
  require('dotenv').config({ path: envPath });

  const sourceUrl = options.sourceUrl || process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error('DATABASE_URL (or SOURCE_DATABASE_URL) is required to export data');
  }

  const jsonPath = path.resolve(options.jsonPath || DEFAULT_JSON_PATH);
  const sqlPath = path.resolve(options.sqlPath || DEFAULT_SQL_PATH);
  const fullSqlPath = path.resolve(options.fullSqlPath || DEFAULT_FULL_DUMP_SQL_PATH);

  const prisma = new PrismaClient({
    datasources: { db: { url: sourceUrl } }
  });

  try {
    const targetLabel = describeConnectionTarget(sourceUrl);
    console.log(`Connecting to source database: ${targetLabel}`);

    await inspectLiveDatabaseTables(prisma);

    const tablesData = {};
    const counts = {};

    for (const tableKey of TABLE_ORDER) {
      const spec = TABLE_SPECS[tableKey];
      const rows = await prisma[spec.model].findMany({
        orderBy: { id: 'asc' }
      });
      const serialized = serializeTableRows(tableKey, rows);
      tablesData[tableKey] = serialized;
      counts[tableKey] = serialized.length;
      console.log(`Exported ${tableKey}: ${serialized.length} rows`);
    }

    const exportedAt = new Date().toISOString();
    const payload = {
      metadata: {
        exportedAt,
        source: targetLabel,
        excludedTables: EXCLUDED_TRANSACTIONAL_TABLES,
        counts
      },
      tables: tablesData
    };

    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');

    const sqlContent = buildSqlDump(tablesData, payload.metadata);
    fs.mkdirSync(path.dirname(sqlPath), { recursive: true });
    fs.writeFileSync(sqlPath, sqlContent, 'utf8');

    console.log(`JSON dump written to: ${jsonPath}`);
    console.log(`SQL data dump written to: ${sqlPath}`);

    let writtenFullSqlPath = null;
    if (options.full) {
      console.log('Extracting full database schema DDL from Azure...');
      const ddlSql = extractLiveSchemaDdl(sourceUrl);
      const fullSqlContent = buildFullSqlDump(ddlSql, tablesData, payload.metadata);
      fs.mkdirSync(path.dirname(fullSqlPath), { recursive: true });
      fs.writeFileSync(fullSqlPath, fullSqlContent, 'utf8');
      writtenFullSqlPath = fullSqlPath;
      console.log(`Full production Dump.sql written to: ${fullSqlPath}`);
    }

    return { payload, jsonPath, sqlPath, fullSqlPath: writtenFullSqlPath };
  } finally {
    await prisma.$disconnect();
  }
};

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  exportDump({
    envPath: args.env,
    jsonPath: args.json,
    sqlPath: args.sql,
    fullSqlPath: args['full-sql'],
    full: Boolean(args.full)
  }).catch((error) => {
    console.error('Export dump failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  exportDump,
  serializeTableRows,
  buildSqlDump,
  buildFullSqlDump,
  extractLiveSchemaDdl,
  formatSqlLiteral
};
