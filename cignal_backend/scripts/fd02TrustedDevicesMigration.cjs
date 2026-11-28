// FD-02 local schema check. Optional, operator-controlled local-only migration.
// Never applies DDL without explicit flags and local-MySQL identity verification.
'use strict';
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const pool = require('../config/db');

function localTarget() {
  const host = String(process.env.DB_HOST || '127.0.0.1').trim().toLowerCase();
  return pool.driver === 'mysql' &&
    ['127.0.0.1', 'localhost', '::1'].includes(host) &&
    process.env.DB_NAME === 'cignal_system_demo_350' &&
    String(process.env.NODE_ENV || '').trim().toLowerCase() === 'development';
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--check') && !args.includes('--apply')) {
    console.log('FD-02 PLAN ONLY: One additive admin_trusted_devices table.');
    console.log('Run --check for a read-only schema inspection on the approved local database.');
    console.log('Apply requires a verified backup and all explicit safety flags.');
    return;
  }
  if (!localTarget()) throw new Error('Target must be the approved local MySQL development database.');
  const [identity] = await pool.query('SELECT DATABASE() AS name');
  if (identity[0]?.name !== 'cignal_system_demo_350') throw new Error('Connected database name mismatch.');
  if (args.includes('--check') && !args.includes('--apply')) {
    const [rows] = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'admin_trusted_devices'`
    );
    const required = ['id','user_id','token_hash','session_version','expires_at_ms','created_at','last_used_at'];
    const found = new Set(rows.map(row => String(row.column_name).toLowerCase()));
    console.log('FD-02 READ-ONLY SCHEMA:', required.every(c => found.has(c)) ? 'READY' : 'NOT INSTALLED');
    if (!required.every(c => found.has(c))) process.exitCode = 2;
    return;
  }
  if (!args.includes('--apply') || !args.includes('--target=development') ||
      !args.includes('--backup-confirmed') || !args.includes('--approve-ddl')) {
    throw new Error('Require --apply --target=development --backup-confirmed --approve-ddl.');
  }
  if (String(process.env.DATABASE_URL || '').trim() && !String(process.env.DB_DRIVER || '').trim()) {
    throw new Error('Explicit DB_DRIVER=mysql is required when DATABASE_URL also exists.');
  }
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '20261129_admin_trusted_devices_mysql.sql'), 'utf8');
  await pool.query(sql.replace(/^--[^\n]*$/gm, '').trim());
  console.log('FD-02 local MySQL table created or already exists. Run --check next.');
}

main().catch(error => { console.error('FD-02 MIGRATION:', error.message); process.exitCode = 1; })
  .finally(() => pool.end());
