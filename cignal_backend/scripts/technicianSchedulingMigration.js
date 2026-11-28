'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pool = require('../config/db');

const VERSION = 'technician-scheduling-2026-11-28-v1';
const MIGRATIONS = {
  postgres: path.join(__dirname, '..', 'migrations', '20261128_technician_scheduling_postgres.sql'),
  mysql: path.join(__dirname, '..', 'migrations', '20261128_technician_scheduling_mysql.sql'),
};
const REQUIRED = {
  technician_requests: ['service_type', 'scheduled_start', 'scheduled_end', 'service_duration_minutes', 'travel_to_customer_minutes', 'travel_to_next_minutes', 'route_distance_km', 'route_provider', 'schedule_override_reason', 'schedule_approved_by', 'schedule_approved_at'],
  technician_schedule_settings: ['id', 'opening_time', 'closing_time', 'slot_interval_minutes', 'travel_buffer_minutes', 'daily_capacity', 'office_address', 'office_latitude', 'office_longitude', 'routing_provider'],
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
      missing.push(table + ' (table absent)');
      continue;
    }
    for (const column of requiredColumns) {
      if (!found.has(column.toLowerCase())) missing.push(table + '.' + column);
    }
  }
  return missing;
}

async function migrationAlreadyApplied() {
  const [rows] = await pool.query(
    'SELECT version FROM cignalcare_schema_migrations WHERE version = ? LIMIT 1',
    [VERSION]
  );
  return rows.length > 0;
}

async function ensureVersionTable() {
  const sql = 'CREATE TABLE IF NOT EXISTS cignalcare_schema_migrations (' +
    'version VARCHAR(120) PRIMARY KEY, ' +
    'applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)';
  await pool.query(sql);
}

async function applyMigration() {
  const file = MIGRATIONS[pool.driver];
  if (!file) throw new Error('Unsupported database driver for technician scheduling.');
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
    for (const statement of statements) await connection.query(statement);
    if (pool.driver === 'postgres') await connection.commit();
  } catch (error) {
    if (pool.driver === 'postgres') await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const applying = args.includes('--apply');

  if (args.length === 0 || args.includes('--plan')) {
    console.log('Technician scheduling migration plan — NO DATABASE CHANGES');
    console.log(' - Verify the existing technician_requests baseline');
    console.log(' - Add scheduling fields to technician_requests');
    console.log(' - Create administrator schedule settings');
    console.log(' - Create per-service duration configuration');
    console.log(' - Create administrator blocked-date records');
    console.log(' - Verify all required schema objects');
    console.log('Apply requires --apply --target=staging --backup-confirmed --approve-ddl');
    return;
  }

  if (args.includes('--check') && !applying) {
    await verifyBaseTable();
    const missing = await verifyMigration();
    if (missing.length) {
      console.error('TECHNICIAN_SCHEDULING_SCHEMA_NOT_READY:', missing.join(', '));
      process.exitCode = 2;
    } else {
      console.log('TECHNICIAN SCHEDULING READ-ONLY SCHEMA CHECK PASSED');
    }
    return;
  }

  if (!applying || !args.includes('--target=staging') ||
      !args.includes('--backup-confirmed') || !args.includes('--approve-ddl')) {
    throw new Error('Unsafe migration invocation. Require --apply --target=staging --backup-confirmed --approve-ddl.');
  }

  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Technician scheduling migration cannot run with NODE_ENV=production.');
  }

  await verifyBaseTable();
  await ensureVersionTable();

  if (await migrationAlreadyApplied()) {
    console.log('Technician scheduling migration already applied; verifying schema.');
  } else {
    console.log('Applying technician scheduling schema to STAGING.');
    await applyMigration();
    await pool.query('INSERT INTO cignalcare_schema_migrations (version) VALUES (?)', [VERSION]);
  }

  const missing = await verifyMigration();
  if (missing.length) throw new Error('Migration verification failed: ' + missing.join(', '));
  console.log('TECHNICIAN SCHEDULING STAGING MIGRATION COMPLETE.');
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error('TECHNICIAN SCHEDULING MIGRATION ERROR:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { VERSION, REQUIRED, verifyBaseTable, verifyMigration, applyMigration, main };
