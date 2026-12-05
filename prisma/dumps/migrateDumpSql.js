const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const {
  DEFAULT_FULL_DUMP_SQL_PATH,
  parseCliArgs,
  describeConnectionTarget
} = require('./dumpSchema');

const splitSqlBatches = (sqlText) => {
  return String(sqlText || '')
    .split(/^\s*GO\s*;?\s*$/gim)
    .map((batch) => batch.trim())
    .filter((batch) => batch.length > 0);
};

const migrateDumpSql = async (options = {}) => {
  const envPath = options.envPath || path.resolve(__dirname, '../../.env');
  require('dotenv').config({ path: envPath });

  const sqlPath = path.resolve(options.filePath || DEFAULT_FULL_DUMP_SQL_PATH);
  if (!fs.existsSync(sqlPath)) {
    throw new Error(`SQL dump file not found: ${sqlPath}`);
  }

  const targetUrl = options.targetUrl || process.env.TARGET_DATABASE_URL || process.env.DATABASE_URL;
  if (!targetUrl) {
    throw new Error('TARGET_DATABASE_URL or DATABASE_URL is required to migrate Dump.sql');
  }

  const sqlText = fs.readFileSync(sqlPath, 'utf8');
  const batches = splitSqlBatches(sqlText);
  if (batches.length === 0) {
    throw new Error(`No executable SQL batches found in ${sqlPath}`);
  }

  const targetLabel = describeConnectionTarget(targetUrl);
  console.log(`SQL file: ${sqlPath}`);
  console.log(`Target database: ${targetLabel}`);
  console.log(`Detected SQL batches: ${batches.length}`);

  if (options.dryRun) {
    batches.forEach((batch, idx) => {
      console.log(`  Batch ${idx + 1}: ${batch.split(/\r?\n/).length} lines`);
    });
    return { dryRun: true, target: targetLabel, batchCount: batches.length };
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: targetUrl } }
  });

  try {
    const existingTables = await prisma.$queryRawUnsafe(`
      SELECT TABLE_NAME
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_TYPE = 'BASE TABLE'
      ORDER BY TABLE_NAME
    `);

    if (existingTables.length > 0) {
      throw new Error(
        `Target database (${targetLabel}) already has ${existingTables.length} table(s). Dump.sql creates all tables from scratch; run it on an empty database or use pushDump.js if the schema already exists.`
      );
    }

    for (let i = 0; i < batches.length; i += 1) {
      console.log(`Executing batch ${i + 1}/${batches.length}...`);
      await prisma.$executeRawUnsafe(batches[i]);
    }

    const [tableCountRow] = await prisma.$queryRawUnsafe(`
      SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'
    `);
    const usersCount = await prisma.user.count();
    const statesCount = await prisma.state.count();
    const jobCardsCount = await prisma.jobCard.count();

    const summary = {
      tables: Number(tableCountRow.cnt),
      users: usersCount,
      states: statesCount,
      jobCards: jobCardsCount
    };

    console.log('Migration complete:', JSON.stringify(summary));
    return summary;
  } finally {
    await prisma.$disconnect();
  }
};

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  migrateDumpSql({
    envPath: args.env,
    filePath: args.file,
    targetUrl: args['target-url'],
    dryRun: Boolean(args['dry-run'])
  }).catch((error) => {
    console.error('Dump SQL migration failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  migrateDumpSql,
  splitSqlBatches
};
