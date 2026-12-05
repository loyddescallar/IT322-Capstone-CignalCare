'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildGapSlots, normalizePhilippineMobile, summarizeRouteEstimates } = require('../utils/technicianScheduling');

const root = path.resolve(__dirname, '..');
const mysqlSql = fs.readFileSync(path.join(root, 'migrations/20261128_technician_scheduling_v2_mysql.sql'), 'utf8');
const postgresSql = fs.readFileSync(path.join(root, 'migrations/20261128_technician_scheduling_v2_postgres.sql'), 'utf8');
const migrationScript = fs.readFileSync(path.join(root, 'scripts/technicianSchedulingMigration.js'), 'utf8');
const routes = fs.readFileSync(path.join(root, 'routes/technicianRoutes.js'), 'utf8');
const schedulingModel = fs.readFileSync(path.join(root, 'models/technicianSchedulingModel.js'), 'utf8');
const technicianModel = fs.readFileSync(path.join(root, 'models/technicianModel.js'), 'utf8');
const technicianController = fs.readFileSync(path.join(root, 'controllers/technicianController.js'), 'utf8');
const adminRequests = fs.readFileSync(path.join(root, '..', 'Cignal_Frontend/src/pages/admin/AdminTechnicianRequests.jsx'), 'utf8');
const subscriberRequest = fs.readFileSync(path.join(root, '..', 'Cignal_Frontend/src/pages/user/UserTechnicianRequest.jsx'), 'utf8');
const subscriberTickets = fs.readFileSync(path.join(root, '..', 'Cignal_Frontend/src/pages/user/UserTickets.jsx'), 'utf8');
const adminSchedule = fs.readFileSync(path.join(root, '..', 'Cignal_Frontend/src/pages/admin/AdminTechnicianSchedule.jsx'), 'utf8');

const requiredRequestColumns = [
  'service_type', 'scheduled_start', 'scheduled_end', 'service_duration_minutes',
  'travel_to_customer_minutes', 'travel_to_next_minutes', 'route_distance_km',
  'route_provider', 'schedule_override_reason', 'schedule_approved_by', 'schedule_approved_at',
];

function hasColumn(sql, name) {
  return new RegExp(`\\b${name}\\b`, 'i').test(sql);
}

test('closing-time availability includes outbound travel before the office closes', () => {
  const slots = buildGapSlots({
    openingTime: '07:00',
    closingTime: '09:00',
    slotIntervalMinutes: 30,
    travelBufferMinutes: 0,
    serviceDurationMinutes: 60,
    travelToNextMinutes: 30,
  });
  assert.deepEqual(slots, ['07:00', '07:30']);
});

test('MySQL and PostgreSQL migrations expose the same scheduling request contract', () => {
  for (const column of requiredRequestColumns) {
    assert.ok(hasColumn(mysqlSql, column), `MySQL migration missing ${column}`);
    assert.ok(hasColumn(postgresSql, column), `PostgreSQL migration missing ${column}`);
  }
  for (const table of ['technician_schedule_settings', 'technician_service_durations', 'technician_schedule_blocks']) {
    assert.ok(hasColumn(mysqlSql, table), `MySQL migration missing ${table}`);
    assert.ok(hasColumn(postgresSql, table), `PostgreSQL migration missing ${table}`);
  }
});

test('v2 migration is additive and contains no destructive table/data commands', () => {
  for (const sql of [mysqlSql, postgresSql]) {
    assert.doesNotMatch(sql, /\bDROP\s+TABLE\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i);
  }
  assert.doesNotMatch(mysqlSql, /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS/i);
  assert.match(migrationScript, /ER_DUP_KEYNAME/);
});

test('migration apply is explicitly restricted to the local development database', () => {
  assert.match(migrationScript, /--target=development/);
  assert.match(migrationScript, /--no-backup-acknowledged/);
  assert.match(migrationScript, /cignal_system_demo_350/);
  assert.match(migrationScript, /NODE_ENV/);
  assert.match(migrationScript, /127\.0\.0\.1/);
  assert.match(migrationScript, /DATABASE_URL/);
  assert.doesNotMatch(migrationScript, /--target=production/);
});

test('technician scheduling API routes are authenticated and admin-only where required', () => {
  assert.match(routes, /router\.get\('\/availability', authRequired/);
  assert.match(routes, /router\.get\('\/schedule\/settings', authRequired, requireRole\('admin'\)/);
  assert.match(routes, /router\.put\('\/schedule\/settings', authRequired, requireRole\('admin'\)/);
  assert.match(routes, /router\.post\('\/requests\/admin\/:id\/schedule', authRequired, requireRole\('admin'\)/);
});

test('manual override cannot bypass blocked dates or daily capacity', () => {
  assert.match(schedulingModel, /availability\.reason === 'blocked'[\s\S]*?SCHEDULE_BLOCKED/);
  assert.match(schedulingModel, /availability\.reason === 'capacity'[\s\S]*?SCHEDULE_CAPACITY/);
  assert.match(schedulingModel, /availability\.reason === 'past'[\s\S]*?SCHEDULE_INVALID/);
});

test('admin request listing returns stable Manila date and confirmed schedule projections', () => {
  assert.match(technicianModel, /dateOnlyProjection\("tr\.preferred_date", "preferred_date_local"\)/);
  assert.match(technicianModel, /dateTimeProjection\("tr\.scheduled_start", "scheduled_start_local"\)/);
  assert.match(technicianModel, /dateTimeProjection\("tr\.scheduled_end", "scheduled_end_local"\)/);
  assert.match(adminRequests, /preferred_date_local \|\| r\.preferred_date/);
});

test('legacy admin PATCH cannot bypass the dedicated schedule confirmation endpoint', () => {
  const handler = technicianController.match(/async function updateTechnicianRequestStatus\([\s\S]*?\n}\n/);
  assert.ok(handler, 'status handler must remain present');
  assert.match(handler[0], /if \(status === 'Scheduled'\)/);
  assert.doesNotMatch(handler[0], /!request\.scheduled_start/);
});

test('blocked-date creation serializes with appointment confirmation', () => {
  const handler = schedulingModel.match(/async function addBlockedDate\([\s\S]*?\n}\n/);
  assert.ok(handler, 'blocked-date handler must remain present');
  assert.match(handler[0], /SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE/);
  assert.match(handler[0], /readAppointments\(normalizedDate, null, connection, true\)/);
});

test('PostgreSQL v2 migration aligns legacy Manila timestamps and capacity limits', () => {
  assert.match(postgresSql, /AT TIME ZONE 'Asia\/Manila'/);
  assert.match(postgresSql, /daily_capacity BETWEEN 1 AND 10/);
  assert.match(postgresSql, /DROP CONSTRAINT IF EXISTS technician_schedule_settings_daily_capacity_check/);
});


test('Philippine mobile numbers are normalized and validated on the backend and subscriber form', () => {
  assert.equal(normalizePhilippineMobile('0917 123 4567'), '09171234567');
  assert.equal(normalizePhilippineMobile('+63 917-123-4567'), '+639171234567');
  assert.equal(normalizePhilippineMobile('091712345'), null);
  assert.equal(normalizePhilippineMobile('12345678901'), null);
  assert.match(technicianController, /normalizePhilippineMobile\(contactPhone\)/);
  assert.match(technicianController, /normalizePhilippineMobile\(altContact\)/);
  assert.match(subscriberRequest, /normalizePhilippineMobile\(form\.contactPhone\)/);
  assert.match(subscriberRequest, /normalizePhilippineMobile\(form\.altContact\)/);
});

test('route estimate summary distinguishes complete, partial, unavailable, and buffer-only routing', () => {
  assert.equal(summarizeRouteEstimates(2, 2, 'osrm').routeEstimateStatus, 'complete');
  assert.equal(summarizeRouteEstimates(2, 1, 'osrm').routeEstimateStatus, 'partial');
  assert.equal(summarizeRouteEstimates(2, 0, 'osrm').routeEstimateStatus, 'unavailable');
  assert.equal(summarizeRouteEstimates(0, 0, 'buffer_only').routeEstimateStatus, 'buffer_only');
  assert.ok(summarizeRouteEstimates(2, 1, 'osrm').routeEstimateWarning);
  assert.ok(summarizeRouteEstimates(2, 0, 'osrm').routeEstimateWarning);
});

test('completed appointments remain in capacity and routing calculations', () => {
  assert.match(schedulingModel, /tr\.status IN \('Scheduled', 'Completed'\)/);
  assert.match(schedulingModel, /scheduledCount: appointments\.length/);
  assert.match(schedulingModel, /appointments: appointments\.map/);
});

test('same-day minimum lead time cannot be bypassed with an override', () => {
  const handler = schedulingModel.match(/async function scheduleRequest\([\s\S]*?\n}\n/);
  assert.ok(handler);
  assert.match(handler[0], /roundUp\(today\.minutes \+ 30/);
  assert.match(handler[0], /SCHEDULE_LEAD_TIME/);
  assert.ok(handler[0].indexOf('SCHEDULE_LEAD_TIME') < handler[0].indexOf('const slotAvailable'));
});

test('duplicate confirmations require an explicit reschedule operation', () => {
  const handler = schedulingModel.match(/async function scheduleRequest\([\s\S]*?\n}\n/);
  assert.ok(handler);
  assert.match(handler[0], /request\.status === 'Scheduled' && !reschedule/);
  assert.match(handler[0], /reschedule = false/);
  assert.match(schedulingControllerSource(), /reschedule: req\.body\?\.reschedule === true/);
  assert.match(adminRequests, /reschedule:selected\.status==='Scheduled'/);
});

function schedulingControllerSource() {
  return fs.readFileSync(path.join(root, 'controllers/technicianSchedulingController.js'), 'utf8');
}

test('external route estimation completes before the schedule transaction begins', () => {
  const handler = schedulingModel.match(/async function scheduleRequest\([\s\S]*?\n}\n/);
  assert.ok(handler);
  const routeIndex = handler[0].indexOf('await safeRoute(');
  const transactionIndex = handler[0].indexOf('await connection.beginTransaction()');
  assert.ok(routeIndex >= 0 && transactionIndex > routeIndex);
  assert.equal(handler[0].slice(transactionIndex).includes('await safeRoute('), false);
});

test('schedule settings updates use the shared transaction lock and 1–10 capacity', () => {
  const handler = schedulingModel.match(/async function updateScheduleSettings\([\s\S]*?\n}\n/);
  assert.ok(handler);
  assert.match(handler[0], /capacity > 10/);
  assert.match(handler[0], /await connection\.beginTransaction\(\)/);
  assert.match(handler[0], /SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE/);
  assert.match(adminSchedule, /max="10"/);
});

test('subscriber UI labels preferred dates as awaiting confirmation and confirmed dates separately', () => {
  assert.match(technicianModel, /dateTimeProjection\('tr\.scheduled_start', 'scheduled_start_local'\)/);
  assert.match(subscriberTickets, /Preferred schedule \(awaiting confirmation\)/);
  assert.match(subscriberTickets, /Confirmed appointment:/);
  assert.match(subscriberTickets, /request\.status === 'Completed'/);
});

test('PostgreSQL v2 migration retains row-level security and limits capacity to ten', () => {
  assert.match(postgresSql, /daily_capacity BETWEEN 1 AND 10/);
  assert.match(postgresSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(postgresSql, /REVOKE ALL ON TABLE[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(mysqlSql, /daily_capacity > 10/);
});

test('default dispatch address uses the previously approved Balayan plus-code location', () => {
  const approvedAddress = /WQW4\+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines/;
  assert.match(mysqlSql, approvedAddress);
  assert.match(postgresSql, approvedAddress);
  assert.match(adminSchedule, approvedAddress);
});


test('v3 migration reruns the additive schema safely before normalizing existing V2 databases', () => {
  const mysqlV3 = fs.readFileSync(path.join(root, 'migrations/20261128_technician_scheduling_v3_mysql.sql'), 'utf8');
  const postgresV3 = fs.readFileSync(path.join(root, 'migrations/20261128_technician_scheduling_v3_postgres.sql'), 'utf8');
  assert.match(migrationScript, /technician-scheduling-2026-11-28-v3/);
  assert.match(migrationScript, /20261128_technician_scheduling_v3_mysql\.sql/);
  assert.match(mysqlV3, /CREATE TABLE IF NOT EXISTS technician_schedule_settings/);
  assert.match(mysqlV3, /daily_capacity INT NOT NULL DEFAULT 8/);
  assert.match(postgresV3, /CREATE TABLE IF NOT EXISTS public\.technician_schedule_settings/);
  assert.match(postgresV3, /ENABLE ROW LEVEL SECURITY/);
  for (const sql of [mysqlV3, postgresV3]) {
    assert.doesNotMatch(sql, /\bDROP\s+TABLE\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i);
  }
});

test('same-day 30-minute lead time is rechecked after route estimation and row locking', () => {
  const handler = schedulingModel.match(/async function scheduleRequest\([\s\S]*?\n}\n/);
  assert.ok(handler);
  const firstLeadCheck = handler[0].indexOf('SCHEDULE_LEAD_TIME');
  const transactionIndex = handler[0].indexOf('await connection.beginTransaction()');
  const secondLeadCheck = handler[0].lastIndexOf('SCHEDULE_LEAD_TIME');
  assert.ok(firstLeadCheck >= 0 && transactionIndex > firstLeadCheck && secondLeadCheck > transactionIndex);
});


test('blocked-date deletion handles both MySQL affectedRows and PostgreSQL rowCount', () => {
  const handler = schedulingModel.match(/async function removeBlockedDate\([\s\S]*?\n}\n/);
  assert.ok(handler);
  assert.match(handler[0], /pool\.driver === 'postgres' \? result\.rowCount : result\.affectedRows/);
  assert.match(handler[0], /SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE/);
});

test('schedule confirmation verifies that the conditional update changed a request row', () => {
  const handler = schedulingModel.match(/async function scheduleRequest\([\s\S]*?\n}\n/);
  assert.ok(handler);
  assert.match(handler[0], /updatedRows = pool\.driver === 'postgres' \? updateResult\.rowCount : updateResult\.affectedRows/);
  assert.match(handler[0], /The technician request changed before confirmation/);
});
