'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pool = require('../config/db');

const VERSION = 'technician-scheduling-2026-11-28-v3';
const MIGRATIONS = {
  postgres: path.join(__dirname, '..', 'migrations', '20261128_technician_scheduling_v3_postgres.sql'),
  mysql: path.join(__dirname, '..', 'migrations', '20261128_technician_scheduling_v3_mysql.sql'),
};
const REQUIRED = {
  technician_requests: [
    'service_type', 'scheduled_start', 'scheduled_end', 'service_duration_minutes',
    'travel_to_customer_minutes', 'travel_to_next_minutes', 'route_distance_km',
    'route_provider', 'schedule_override_reason', 'schedule_approved_by', 'schedule_approved_at',
  ],
  technician_schedule_settings: [
    'id', 'opening_time', 'closing_time', 'slot_interval_minutes', 'travel_buffer_minutes',
    'daily_capacity', 'office_address', 'office_latitude', 'office_longitude', 'routing_provider',
  ],
  technician_service_durations: ['service_type', 'duration_minutes', 'is_active'],
  technician_schedule_blocks: ['id', 'blocked_date', 'reason'],
};

function schemaName() {
  return pool.driver === 'postgres' ? 'public' : String(process.env.DB_NAME || '').trim();
}

async function verifyBaseTable() {
  const [rows] = await pool.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
    [schemaName(), 'technician_requests']
  );
  const columns = new Set((rows || []).map((row) => String(row.column_name).toLowerCase()));
  if (!columns.has('id') || !columns.has('status')) {
    throw new Error('Baseline technician_requests table is missing id or status. Restore the base schema first.');
  }
}

async function verifyMigration() {
  const missing = [];
  for (const [table, requiredColumns] of Object.entries(REQUIRED)) {
    const [rows] = await pool.query(
      'SELECT column_name FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
      [schemaName(), table]
    );
    const found = new Set((rows || []).map((row) => String(row.column_name).toLowerCase()));
    if (!found.size) {
      missing.push(`${table} (table absent)`);
      continue;
    }
    for (const column of requiredColumns) {
      if (!found.has(column.toLowerCase())) missing.push(`${table}.${column}`);
    }
  }
  return missing;
}

async function ensureVersionTable() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS cignalcare_schema_migrations (
       version VARCHAR(120) PRIMARY KEY,
       applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
     )`
  );
}

async function migrationAlreadyApplied() {
  const [rows] = await pool.query(
    'SELECT version FROM cignalcare_schema_migrations WHERE version = ? LIMIT 1',
    [VERSION]
  );
  return rows.length > 0;
}

async function applyMigration() {
  const file = MIGRATIONS[pool.driver];
  if (!file || !fs.existsSync(file)) throw new Error('Technician scheduling migration file is missing for the configured database driver.');
  const sql = fs.readFileSync(file, 'utf8');
  const statements = sql
    .replace(/^\s*BEGIN\s*;\s*$/gim, '')
    .replace(/^\s*COMMIT\s*;\s*$/gim, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);

  const connection = await pool.getConnection();
  try {
    if (pool.driver === 'postgres') await connection.beginTransaction();
    for (const statement of statements) {
      try {
        await connection.query(statement);
      } catch (error) {
        const isMysqlIndex = pool.driver === 'mysql' && /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+/i.test(statement);
        if (isMysqlIndex && ['ER_DUP_KEYNAME', 'ER_DUP_INDEX', 'ER_DUP_KEY'].includes(error?.code)) continue;
        throw error;
      }
    }
    if (pool.driver === 'postgres') await connection.commit();
  } catch (error) {
    if (pool.driver === 'postgres') await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function assertLocalDevelopmentTarget(args) {
  const host = String(process.env.DB_HOST || '127.0.0.1').trim().toLowerCase();
  if (!args.includes('--apply') || !args.includes('--target=development') ||
      !args.includes('--no-backup-acknowledged') || !args.includes('--approve-ddl')) {
    throw new Error('Require --apply --target=development --no-backup-acknowledged --approve-ddl.');
  }
  if (String(process.env.NODE_ENV || '').trim().toLowerCase() !== 'development' ||
      pool.driver !== 'mysql' ||
      String(process.env.DB_NAME || '').trim() !== 'cignal_system_demo_350' ||
      !['127.0.0.1', 'localhost', '::1'].includes(host) ||
      String(process.env.DATABASE_URL || '').trim()) {
    throw new Error('Target rejected. This command is restricted to local MySQL cignal_system_demo_350 with NODE_ENV=development and no DATABASE_URL.');
  }
  console.warn('WARNING: No database backup will be created. Target confirmed as local development only.');
}

async function main() {
  const args = process.argv.slice(2);
  const applying = args.includes('--apply');

  if (args.length === 0 || args.includes('--plan')) {
    console.log('Technician scheduling migration v3 - PLAN ONLY; NO DATABASE CHANGES');
    console.log(' - Normalize the approved Balayan dispatch location when still using the legacy default');
    console.log(' - Enforce the approved 1–10 daily capacity range');
    console.log(' - Reapply PostgreSQL row-level security and backend-only table privileges');
    console.log(' - Verify every required schema object');
    console.log('Apply (local development only): --apply --target=development --no-backup-acknowledged --approve-ddl');
    return;
  }

  if (args.includes('--check') && !applying) {
    await verifyBaseTable();
    const missing = await verifyMigration();
    if (missing.length) {
      console.error('TECHNICIAN_SCHEDULING_SCHEMA_NOT_READY:', missing.join(', '));
      process.exitCode = 2;
    } else {
      console.log('TECHNICIAN SCHEDULING V3 READ-ONLY SCHEMA CHECK PASSED');
    }
    return;
  }

  assertLocalDevelopmentTarget(args);
  await verifyBaseTable();
  await ensureVersionTable();

  if (await migrationAlreadyApplied()) {
    console.log('Technician scheduling v3 is already recorded; verifying schema.');
  } else {
    console.log('Applying technician scheduling v3 to local development database.');
    await applyMigration();
    await pool.query('INSERT INTO cignalcare_schema_migrations (version) VALUES (?)', [VERSION]);
  }

  const missing = await verifyMigration();
  if (missing.length) throw new Error('Migration verification failed: ' + missing.join(', '));
  console.log('TECHNICIAN SCHEDULING V3 LOCAL DEVELOPMENT MIGRATION COMPLETE.');
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error('TECHNICIAN SCHEDULING MIGRATION ERROR:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { VERSION, REQUIRED, verifyBaseTable, verifyMigration, applyMigration, assertLocalDevelopmentTarget, main };
