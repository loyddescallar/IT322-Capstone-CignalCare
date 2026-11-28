const pool = require("../config/db");

function dateOnlyProjection(column, alias) {
  const expression = pool.driver === "postgres"
    ? `TO_CHAR(${column}, 'YYYY-MM-DD')`
    : `DATE_FORMAT(${column}, '%Y-%m-%d')`;
  return `${expression} AS ${alias}`;
}

function dateTimeProjection(column, alias) {
  const expression = pool.driver === "postgres"
    ? `TO_CHAR(${column}, 'YYYY-MM-DD HH24:MI:SS')`
    : `DATE_FORMAT(${column}, '%Y-%m-%d %H:%i:%s')`;
  return `${expression} AS ${alias}`;
}

const TECHNICIAN_STATUSES = [
  "Submitted",
  "Under Review",
  "Scheduled",
  "Completed",
  "Cancelled",
];

let columnsReady = false;

const EXTRA_COLUMNS = [
  {
    name: "source",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS source VARCHAR(80)
    `,
  },
  {
    name: "screen_issue",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS screen_issue VARCHAR(120)
    `,
  },
  {
    name: "screen_photo_url",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS screen_photo_url TEXT
    `,
  },
  {
    name: "service_address",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS service_address TEXT
    `,
  },
  {
    name: "latitude",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS latitude DECIMAL(9,6)
    `,
  },
  {
    name: "longitude",
    sql: `
      ALTER TABLE technician_requests
      ADD COLUMN IF NOT EXISTS longitude DECIMAL(9,6)
    `,
  },
];

async function ensureTechnicianColumns() {
  // C2: normal HTTP traffic may only VERIFY existing schema, never perform DDL or data repairs.
  if (!require('../utils/schemaSafety').inMigrationContext()) {
    return require('../utils/schemaSafety').assertSchema(pool, 'technician');
  }
  if (columnsReady) return;

  const [rows] = await pool.query(`
    SELECT column_name AS column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'technician_requests'
  `);

  if (!rows.length) {
    throw new Error(
      "technician_requests table is missing. Import the database schema first."
    );
  }

  const existing = new Set(
    rows.map((row) => row.column_name)
  );

  for (const column of EXTRA_COLUMNS) {
    if (!existing.has(column.name)) {
      await pool.query(column.sql);
    }
  }

  // Safe compatibility cleanup for any old migrated records.
  await pool.query(`
    UPDATE technician_requests
    SET status = 'Submitted'
    WHERE status = 'Pending'
  `);

  columnsReady = true;
}

async function createRequest(data) {
  await ensureTechnicianColumns();

  let schedulingSchemaReady = false;
  try {
    await require('../utils/schemaSafety').assertSchema(pool, 'technician_scheduling');
    schedulingSchemaReady = true;
  } catch (error) {
    if (error?.code !== 'SCHEMA_NOT_READY') throw error;
  }

  const columns = [
    'user_id', 'accountNumber', 'contactName', 'contactPhone', 'issueDescription',
    'preferred_date', 'preferred_time', 'source', 'screen_issue', 'screen_photo_url',
    'service_address', 'latitude', 'longitude',
  ];
  const values = [
    data.user_id, data.accountNumber, data.contactName, data.contactPhone, data.issueDescription,
    data.preferred_date || null, data.preferred_time || null, data.source || null,
    data.screen_issue || null, data.screen_photo_url || null, data.service_address,
    data.latitude ?? null, data.longitude ?? null,
  ];

  // Keep legacy request submission working until the operator applies v2.
  if (schedulingSchemaReady) {
    columns.push('service_type');
    values.push(data.service_type || 'Other');
  }

  const placeholders = columns.map(() => '?').join(', ');
  const [result] = await pool.query(
    `INSERT INTO technician_requests (${columns.join(', ')}) VALUES (${placeholders})`,
    values
  );
  return result.insertId;
}

async function getRequestsByUser(userId) {
  await ensureTechnicianColumns();

  let schedulingColumnsReady = true;
  try {
    await require('../utils/schemaSafety').assertSchema(pool, 'technician_scheduling');
  } catch (error) {
    if (error?.code !== 'SCHEMA_NOT_READY') throw error;
    schedulingColumnsReady = false;
  }

  const schedulingProjection = schedulingColumnsReady
    ? `${dateTimeProjection('tr.scheduled_start', 'scheduled_start_local')},
       ${dateTimeProjection('tr.scheduled_end', 'scheduled_end_local')}`
    : 'NULL AS scheduled_start_local, NULL AS scheduled_end_local';

  const [rows] = await pool.query(
    `SELECT tr.*, ${dateOnlyProjection('tr.preferred_date', 'preferred_date_local')},
            ${schedulingProjection}
     FROM technician_requests tr
     WHERE tr.user_id = ?
     ORDER BY tr.created_at DESC`,
    [userId]
  );

  return rows;
}

async function getAllRequests() {
  await ensureTechnicianColumns();

  let schedulingColumnsReady = true;
  try {
    await require("../utils/schemaSafety").assertSchema(pool, "technician_scheduling");
  } catch (error) {
    if (error?.code !== "SCHEMA_NOT_READY") throw error;
    schedulingColumnsReady = false;
  }

  const schedulingProjection = schedulingColumnsReady
    ? `${dateTimeProjection("tr.scheduled_start", "scheduled_start_local")},
       ${dateTimeProjection("tr.scheduled_end", "scheduled_end_local")}`
    : "NULL AS scheduled_start_local, NULL AS scheduled_end_local";

  const [rows] = await pool.query(`
    SELECT
      tr.*,
      ${dateOnlyProjection("tr.preferred_date", "preferred_date_local")},
      ${schedulingProjection},
      u.location,
      u.address AS subscriber_address
    FROM technician_requests tr
    LEFT JOIN users u
      ON u.id = tr.user_id
    ORDER BY tr.created_at DESC
  `);

  return rows;
}

async function getRequestById(id) {
  await ensureTechnicianColumns();

  const [rows] = await pool.query(
    `
    SELECT
      tr.*,
      u.accountName,
      u.accountNumber,
      u.location,
      u.address AS subscriber_address
    FROM technician_requests tr
    LEFT JOIN users u
      ON u.id = tr.user_id
    WHERE tr.id = ?
    LIMIT 1
    `,
    [id]
  );

  return rows[0] || null;
}

async function updateRequestStatus(
  id,
  status,
  technicianName = null,
  adminNote = null
) {
  await ensureTechnicianColumns();

  if (!TECHNICIAN_STATUSES.includes(status)) {
    throw new Error(
      "Invalid technician request status"
    );
  }

  let sql =
    "UPDATE technician_requests SET status = ?";
  const params = [status];

  if (technicianName !== null) {
    sql += ", technician_name = ?";
    params.push(technicianName);
  }

  if (adminNote !== null) {
    sql += ", admin_note = ?";
    params.push(adminNote);
  }

  sql += ", updated_at = NOW() WHERE id = ?";
  params.push(id);

  await pool.query(sql, params);
}

module.exports = {
  TECHNICIAN_STATUSES,
  createRequest,
  getRequestsByUser,
  getAllRequests,
  getRequestById,
  updateRequestStatus,
  ensureTechnicianColumns,
};
