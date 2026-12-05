'use strict';

const pool = require('../config/db');
const schemaSafety = require('../utils/schemaSafety');
const {
  SERVICE_TYPES,
  parseTimeToMinutes,
  formatMinutesAsTime,
  isValidCalendarDate,
  isValidMonth,
  monthBounds,
  buildGapSlots,
  manilaNow,
  roundUp,
  isValidCoordinatePair,
  summarizeRouteEstimates,
} = require('../utils/technicianScheduling');
const { estimateRoute } = require('../services/technicianRoutingService');
const { WINDOWS, getWindow, windowForService, slotsForWindow } = require('../utils/appointmentWindows');
const { buildSubscriberCalendarDays } = require('../utils/subscriberScheduleCalendar');

const DEFAULT_DURATIONS = Object.freeze({
  'Signal / Dish Repair': 90,
  'Dish Realignment': 60,
  'Cable Replacement': 60,
  'Box Replacement': 45,
  'New Installation': 120,
  Relocation: 120,
  Other: 60,
});

function assertReady() {
  return schemaSafety.assertSchema(pool, 'technician_scheduling');
}

function dateTimeProjection(column, alias) {
  const expression = pool.driver === 'postgres'
    ? `TO_CHAR(${column}, 'YYYY-MM-DD HH24:MI:SS')`
    : `DATE_FORMAT(${column}, '%Y-%m-%d %H:%i:%s')`;
  return `${expression} AS ${alias}`;
}

function dateProjection(column, alias) {
  const expression = pool.driver === 'postgres'
    ? `TO_CHAR(${column}, 'YYYY-MM-DD')`
    : `DATE_FORMAT(${column}, '%Y-%m-%d')`;
  return `${expression} AS ${alias}`;
}

function nextDate(date) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function timePart(value) {
  const text = String(value || '');
  if (text.length >= 16 && text[10] === ' ') return text.slice(11, 16);
  if (text.length >= 16 && text[10] === 'T') return text.slice(11, 16);
  return text.slice(0, 5);
}

function pointForRequest(row) {
  if (isValidCoordinatePair(row?.latitude, row?.longitude)) {
    return { latitude: Number(row.latitude), longitude: Number(row.longitude) };
  }
  const address = String(row?.service_address || row?.subscriber_address || '').trim();
  return address ? { address } : null;
}

function officePoint(settings) {
  if (isValidCoordinatePair(settings.office_latitude, settings.office_longitude)) {
    return {
      latitude: Number(settings.office_latitude),
      longitude: Number(settings.office_longitude),
    };
  }
  const address = String(settings.office_address || '').trim();
  return address ? { address } : null;
}

async function safeRoute(origin, destination, provider) {
  if (provider !== 'osrm' || !origin || !destination) return null;
  try {
    return await estimateRoute(origin, destination);
  } catch (error) {
    // Scheduling remains available with the configured safety buffer when the
    // public geocoder/router is unavailable. The response identifies fallback.
    console.warn('TECHNICIAN ROUTE ESTIMATE FALLBACK:', error?.message || error);
    return null;
  }
}

async function readSettings(executor = pool) {
  const [rows] = await executor.query(
    `SELECT id, opening_time, closing_time, slot_interval_minutes,
            travel_buffer_minutes, daily_capacity, office_address,
            office_latitude, office_longitude, routing_provider
     FROM technician_schedule_settings WHERE id = 1 LIMIT 1`
  );
  if (!rows[0]) {
    const error = new Error('Technician schedule settings are not initialized. Run the technician scheduling migration.');
    error.code = 'SCHEMA_NOT_READY';
    throw error;
  }
  return rows[0];
}

async function readDurations(executor = pool) {
  const [rows] = await executor.query(
    `SELECT service_type, duration_minutes, is_active
     FROM technician_service_durations ORDER BY service_type`
  );
  const values = { ...DEFAULT_DURATIONS };
  for (const row of rows || []) {
    if (SERVICE_TYPES.includes(row.service_type) && Number(row.duration_minutes) > 0) {
      values[row.service_type] = Boolean(row.is_active) ? Number(row.duration_minutes) : 0;
    }
  }
  return values;
}

async function readBlockedDate(date, executor = pool) {
  const [rows] = await executor.query(
    `SELECT id, ${dateProjection('blocked_date', 'blocked_date')}, reason
     FROM technician_schedule_blocks WHERE blocked_date = ? LIMIT 1`,
    [date]
  );
  return rows[0] || null;
}

async function readAppointments(date, excludeRequestId = null, executor = pool, forUpdate = false) {
  const start = `${date} 00:00:00`;
  const end = `${nextDate(date)} 00:00:00`;
  const exclusionSql = excludeRequestId == null ? '' : ' AND tr.id <> ?';
  const params = excludeRequestId == null ? [start, end] : [start, end, excludeRequestId];
  const lockSql = forUpdate ? (pool.driver === 'postgres' ? ' FOR UPDATE OF tr' : ' FOR UPDATE') : '';
  const [rows] = await executor.query(
    `SELECT tr.id, tr.status, tr.service_type, tr.service_duration_minutes,
            tr.technician_name, tr.contactName, tr.contactPhone,
            tr.accountNumber, tr.issueDescription, tr.service_address,
            tr.latitude, tr.longitude, tr.scheduled_start, tr.scheduled_end,
            ${dateTimeProjection('tr.scheduled_start', 'scheduled_start_local')},
            ${dateTimeProjection('tr.scheduled_end', 'scheduled_end_local')},
            u.location, u.address AS subscriber_address
     FROM technician_requests tr
     LEFT JOIN users u ON u.id = tr.user_id
     WHERE tr.status IN ('Scheduled', 'Completed')
       AND tr.scheduled_start IS NOT NULL
       AND tr.scheduled_start >= ? AND tr.scheduled_start < ?${exclusionSql}
     ORDER BY tr.scheduled_start ASC${lockSql}`,
    params
  );
  return rows || [];
}

async function readRequestForScheduling(requestId, executor = pool, forUpdate = false) {
  const lockSql = forUpdate ? (pool.driver === 'postgres' ? ' FOR UPDATE OF tr' : ' FOR UPDATE') : '';
  const [rows] = await executor.query(
    `SELECT tr.*, u.address AS subscriber_address,
            ${dateTimeProjection('tr.scheduled_start', 'scheduled_start_local')},
            ${dateTimeProjection('tr.scheduled_end', 'scheduled_end_local')}
     FROM technician_requests tr
     LEFT JOIN users u ON u.id = tr.user_id
     WHERE tr.id = ? LIMIT 1${lockSql}`,
    [requestId]
  );
  return rows[0] || null;
}

async function readSchedulingSnapshot(requestId, date, executor = pool, forUpdate = false) {
  const request = await readRequestForScheduling(requestId, executor, forUpdate);
  if (!request) throw scheduleError('Technician request not found.', 'SCHEDULE_NOT_FOUND');
  const [settings, durations, blocked, appointments] = await Promise.all([
    readSettings(executor),
    readDurations(executor),
    readBlockedDate(date, executor),
    readAppointments(date, requestId, executor, forUpdate),
  ]);
  return { request, settings, durations, blocked, appointments };
}

function schedulingSnapshotSignature(snapshot) {
  const { request, settings, durations, blocked, appointments } = snapshot;
  return JSON.stringify({
    request: {
      id: request.id,
      status: request.status,
      service_type: request.service_type,
      scheduled_start_local: request.scheduled_start_local,
      scheduled_end_local: request.scheduled_end_local,
      service_address: request.service_address,
      subscriber_address: request.subscriber_address,
      latitude: request.latitude,
      longitude: request.longitude,
      issueDescription: request.issueDescription,
    },
    settings: {
      opening_time: settings.opening_time,
      closing_time: settings.closing_time,
      slot_interval_minutes: settings.slot_interval_minutes,
      travel_buffer_minutes: settings.travel_buffer_minutes,
      daily_capacity: settings.daily_capacity,
      office_address: settings.office_address,
      office_latitude: settings.office_latitude,
      office_longitude: settings.office_longitude,
      routing_provider: settings.routing_provider,
    },
    durations,
    blocked: blocked ? { blocked_date: blocked.blocked_date, reason: blocked.reason } : null,
    appointments: appointments.map((item) => ({
      id: item.id,
      status: item.status,
      scheduled_start_local: item.scheduled_start_local,
      scheduled_end_local: item.scheduled_end_local,
      service_type: item.service_type,
      service_duration_minutes: item.service_duration_minutes,
      service_address: item.service_address,
      subscriber_address: item.subscriber_address,
      latitude: item.latitude,
      longitude: item.longitude,
    })),
  });
}

function normalizeServiceType(value) {
  return SERVICE_TYPES.includes(String(value || '').trim())
    ? String(value).trim()
    : 'Other';
}

async function computeAvailability(options, executor = pool, snapshot = null) {
  const date = String(options.date || '').trim();
  if (!isValidCalendarDate(date)) {
    const error = new Error('Date must use YYYY-MM-DD and be a real calendar date.');
    error.code = 'SCHEDULE_INVALID';
    throw error;
  }

  const today = manilaNow();
  if (date < today.date) return { date, serviceType: normalizeServiceType(options.serviceType), slots: [], reason: 'past' };
  const hasLatitude = options.latitude !== null && options.latitude !== undefined && options.latitude !== '';
  const hasLongitude = options.longitude !== null && options.longitude !== undefined && options.longitude !== '';
  if (hasLatitude !== hasLongitude || (hasLatitude && !isValidCoordinatePair(options.latitude, options.longitude))) {
    throw scheduleError('Latitude and longitude must be a valid coordinate pair.', 'SCHEDULE_INVALID');
  }
  if (!String(options.address || '').trim() && !hasLatitude) {
    throw scheduleError('A service address or exact map pin is required.', 'SCHEDULE_INVALID');
  }
  const serviceType = normalizeServiceType(options.serviceType);
  const settings = snapshot?.settings || await readSettings(executor);
  const durations = snapshot?.durations || await readDurations(executor);
  const duration = durations[serviceType] === undefined ? DEFAULT_DURATIONS[serviceType] : durations[serviceType];
  if (!duration) return { date, serviceType, slots: [], reason: 'service_inactive' };
  const blocked = snapshot ? snapshot.blocked : await readBlockedDate(date, executor);
  const appointments = snapshot ? snapshot.appointments : await readAppointments(date, options.excludeRequestId || null, executor);

  const base = {
    date,
    serviceType,
    serviceDurationMinutes: duration,
    dailyCapacity: Number(settings.daily_capacity || 8),
    scheduledCount: appointments.length,
    openingTime: timePart(settings.opening_time),
    closingTime: timePart(settings.closing_time),
    travelBufferMinutes: Number(settings.travel_buffer_minutes || 0),
  };

  if (blocked) return { ...base, slots: [], reason: 'blocked', blockedReason: blocked.reason };
  if (appointments.length >= base.dailyCapacity) {
    return { ...base, slots: [], reason: 'capacity' };
  }

  const candidate = isValidCoordinatePair(options.latitude, options.longitude)
    ? { latitude: Number(options.latitude), longitude: Number(options.longitude) }
    : (String(options.address || '').trim() ? { address: String(options.address).trim() } : null);
  const office = officePoint(settings);
  const allSlots = new Set();
  const slotDetails = Object.create(null);
  let routeLegsExpected = 0;
  let routeLegsSucceeded = 0;
  const earliestAllowedTime = date === today.date
    ? Math.min(1439, roundUp(today.minutes + 30, Number(settings.slot_interval_minutes || 30)))
    : null;

  // Each gap is bounded by the prior and next confirmed appointment. Travel
  // estimates are calculated for the candidate subscriber between those stops.
  for (let index = 0; index <= appointments.length; index += 1) {
    const previous = index > 0 ? appointments[index - 1] : null;
    const next = index < appointments.length ? appointments[index] : null;
    if (settings.routing_provider === 'osrm') routeLegsExpected += 2;
    const inbound = await safeRoute(
      previous ? pointForRequest(previous) : office,
      candidate,
      settings.routing_provider
    );
    const outbound = await safeRoute(
      candidate,
      next ? pointForRequest(next) : office,
      settings.routing_provider
    );
    if (inbound) routeLegsSucceeded += 1;
    if (outbound) routeLegsSucceeded += 1;

    // No route estimate is not zero travel. Use a provisional minimum per
    // missing leg, in addition to the normal configured gap buffer.
    const fallbackMinutes = Math.max(30, Number(settings.travel_buffer_minutes || 0));
    const gapSlots = buildGapSlots({
      openingTime: settings.opening_time,
      closingTime: settings.closing_time,
      slotIntervalMinutes: Number(settings.slot_interval_minutes || 30),
      travelBufferMinutes: Number(settings.travel_buffer_minutes || 0),
      serviceDurationMinutes: duration,
      travelToCustomerMinutes: inbound?.durationMinutes ?? fallbackMinutes,
      travelToNextMinutes: outbound?.durationMinutes ?? fallbackMinutes,
      previousEndTime: previous ? timePart(previous.scheduled_end_local) : null,
      nextStartTime: next ? timePart(next.scheduled_start_local) : null,
      earliestAllowedTime,
    });
    for (const slot of gapSlots) {
      // Lunch is unavailable for service; the complete service must fit one window.
      if (!windowForService(slot, duration)) continue;
      allSlots.add(slot);
      if (options.includeSlotDetails && !slotDetails[slot]) {
        const gapSummary = summarizeRouteEstimates(settings.routing_provider === 'osrm' ? 2 : 0, Number(Boolean(inbound)) + Number(Boolean(outbound)), settings.routing_provider);
        slotDetails[slot] = {
          inboundMinutes: inbound?.durationMinutes ?? null,
          provisionalInboundMinutes: inbound ? null : fallbackMinutes,
          provisionalOutboundMinutes: outbound ? null : fallbackMinutes,
          inboundDistanceKm: inbound?.distanceKm ?? null,
          outboundMinutes: outbound?.durationMinutes ?? null,
          outboundDistanceKm: outbound?.distanceKm ?? null,
          inboundBufferMinutes: previous ? Number(settings.travel_buffer_minutes || 0) : 0,
          outboundBufferMinutes: Number(settings.travel_buffer_minutes || 0),
          serviceDurationMinutes: duration,
          routeEstimateStatus: gapSummary.routeEstimateStatus,
          routeEstimateWarning: gapSummary.routeEstimateWarning,
        };
      }
    }
  }

  const routeSummary = summarizeRouteEstimates(routeLegsExpected, routeLegsSucceeded, settings.routing_provider);
  return {
    ...base,
    slots: Array.from(allSlots).sort((a, b) => parseTimeToMinutes(a) - parseTimeToMinutes(b)),
    appointmentWindows: WINDOWS.map(w => ({ id: w.id, available: slotsForWindow(Array.from(allSlots), w.id, duration).length > 0 })),
    ...(options.includeSlotDetails ? { slotDetails } : {}),
    reason: null,
    ...routeSummary,
    routeEstimateAvailable: routeSummary.routeEstimateStatus === 'complete',
  };
}

async function getAvailability(options) {
  await assertReady();
  return computeAvailability(options, pool);
}

async function getScheduleSettings() {
  await assertReady();
  const settings = await readSettings(pool);
  const durations = await readDurations(pool);
  return { settings, durations };
}

async function updateScheduleSettings(data, adminId) {
  await assertReady();
  const opening = parseTimeToMinutes(data.opening_time);
  const closing = parseTimeToMinutes(data.closing_time);
  const interval = Number(data.slot_interval_minutes);
  const buffer = Number(data.travel_buffer_minutes);
  const capacity = Number(data.daily_capacity);
  const address = String(data.office_address || '').trim();
  const provider = String(data.routing_provider || 'osrm').trim().toLowerCase();
  const hasLat = data.office_latitude !== null && data.office_latitude !== undefined && data.office_latitude !== '';
  const hasLng = data.office_longitude !== null && data.office_longitude !== undefined && data.office_longitude !== '';

  if (opening === null || closing === null || closing <= opening) throw scheduleError('Opening and closing times are invalid.', 'SCHEDULE_INVALID');
  if (!Number.isInteger(interval) || interval < 5 || interval > 120) throw scheduleError('Slot interval must be 5–120 minutes.', 'SCHEDULE_INVALID');
  if (!Number.isInteger(buffer) || buffer < 0 || buffer > 180) throw scheduleError('Travel buffer must be 0–180 minutes.', 'SCHEDULE_INVALID');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10) throw scheduleError('Daily capacity must be 1–10 appointments.', 'SCHEDULE_INVALID');
  if (address.length < 5 || address.length > 500) throw scheduleError('A valid office address is required.', 'SCHEDULE_INVALID');
  if (hasLat !== hasLng || (hasLat && !isValidCoordinatePair(data.office_latitude, data.office_longitude))) throw scheduleError('Office coordinates must be a valid latitude/longitude pair.', 'SCHEDULE_INVALID');
  if (!['osrm', 'buffer_only'].includes(provider)) throw scheduleError('Routing provider must be osrm or buffer_only.', 'SCHEDULE_INVALID');

  const durationUpdates = Array.isArray(data.durations) ? data.durations.filter((item) => SERVICE_TYPES.includes(item.service_type)).map((item) => {
    const minutes = Number(item.duration_minutes);
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 480) {
      throw scheduleError(`Duration for ${item.service_type} must be 15–480 minutes.`, 'SCHEDULE_INVALID');
    }
    return { service_type: item.service_type, duration_minutes: minutes, is_active: item.is_active !== false };
  }) : [];

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.query('SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE');
    await readSettings(connection);
    await connection.query(
      `UPDATE technician_schedule_settings
       SET opening_time = ?, closing_time = ?, slot_interval_minutes = ?,
           travel_buffer_minutes = ?, daily_capacity = ?, office_address = ?,
           office_latitude = ?, office_longitude = ?, routing_provider = ?,
           updated_by = ?, updated_at = NOW()
       WHERE id = 1`,
      [
        data.opening_time,
        data.closing_time,
        interval,
        buffer,
        capacity,
        address,
        hasLat ? Number(data.office_latitude) : null,
        hasLng ? Number(data.office_longitude) : null,
        provider,
        adminId,
      ]
    );

    for (const item of durationUpdates) {
      await connection.query(
        `UPDATE technician_service_durations
         SET duration_minutes = ?, is_active = ?, updated_by = ?, updated_at = NOW()
         WHERE service_type = ?`,
        [item.duration_minutes, item.is_active, adminId, item.service_type]
      );
    }

    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (_rollbackError) { /* Preserve original error. */ }
    }
    throw error;
  } finally {
    connection.release();
  }

  return getScheduleSettings();
}

// Subscriber-only aggregate indicators: no customer information, exact slots, or route details.
// Exact time availability remains on /availability and is rechecked on admin confirmation.
async function getSubscriberMonthAvailability(month, serviceType) {
  await assertReady();
  if (!isValidMonth(month)) throw scheduleError('Month must use YYYY-MM.', 'SCHEDULE_INVALID');
  const normalizedType = String(serviceType || '').trim();
  if (!SERVICE_TYPES.includes(normalizedType)) throw scheduleError('Choose a valid service type.', 'SCHEDULE_INVALID');
  const bounds = monthBounds(month);
  const [settings, durations] = await Promise.all([readSettings(pool), readDurations(pool)]);
  const [appointments] = await pool.query(
    `SELECT ${dateProjection('scheduled_start', 'date')}, COUNT(*) AS booked
     FROM technician_requests
     WHERE status IN ('Scheduled','Completed')
       AND scheduled_start >= ? AND scheduled_start < ?
     GROUP BY 1`,
    [`${bounds.start} 00:00:00`, `${bounds.next} 00:00:00`]
  );
  const [blocks] = await pool.query(
    `SELECT ${dateProjection('blocked_date', 'date')}
     FROM technician_schedule_blocks
     WHERE blocked_date >= ? AND blocked_date < ?`,
    [bounds.start, bounds.next]
  );
  const bookedCounts = Object.fromEntries((appointments || []).map((item) => [item.date, Number(item.booked || 0)]));
  const blockedDates = (blocks || []).map((item) => item.date);
  return {
    month,
    days: buildSubscriberCalendarDays({
      month, today: manilaNow().date, dailyCapacity: Number(settings.daily_capacity),
      serviceActive: Number(durations[normalizedType]) > 0,
      bookedCounts, blockedDates,
    }),
  };
}

async function getScheduleCalendar(month) {
  await assertReady();
  if (!isValidMonth(month)) throw scheduleError('Month must use YYYY-MM.', 'SCHEDULE_INVALID');
  const bounds = monthBounds(month);
  const [appointments] = await pool.query(
    `SELECT tr.id, tr.status, tr.service_type, tr.service_duration_minutes,
            tr.technician_name, tr.contactName, tr.contactPhone, tr.accountNumber,
            tr.issueDescription, tr.service_address, tr.latitude, tr.longitude,
            tr.route_provider, tr.route_distance_km,
            ${dateTimeProjection('tr.scheduled_start', 'scheduled_start_local')},
            ${dateTimeProjection('tr.scheduled_end', 'scheduled_end_local')},
            u.location
     FROM technician_requests tr
     LEFT JOIN users u ON u.id = tr.user_id
     WHERE tr.status IN ('Scheduled', 'Completed')
       AND tr.scheduled_start >= ? AND tr.scheduled_start < ?
     ORDER BY tr.scheduled_start ASC`,
    [`${bounds.start} 00:00:00`, `${bounds.next} 00:00:00`]
  );
  const [blocks] = await pool.query(
    `SELECT id, ${dateProjection('blocked_date', 'blocked_date')}, reason
     FROM technician_schedule_blocks
     WHERE blocked_date >= ? AND blocked_date < ?
     ORDER BY blocked_date ASC`,
    [bounds.start, bounds.next]
  );
  return { month, appointments: appointments || [], blocks: blocks || [] };
}

async function addBlockedDate(date, reason, adminId) {
  await assertReady();
  const normalizedDate = String(date || '').trim();
  const normalizedReason = String(reason || '').trim();
  if (!isValidCalendarDate(normalizedDate)) throw scheduleError('Blocked date must be a valid YYYY-MM-DD date.', 'SCHEDULE_INVALID');
  if (normalizedDate < manilaNow().date) throw scheduleError('A past date cannot be blocked.', 'SCHEDULE_INVALID');
  if (normalizedReason.length < 3 || normalizedReason.length > 240) throw scheduleError('Please provide a reason (3–240 characters).', 'SCHEDULE_INVALID');

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    // Use the same lock as scheduleRequest so a block cannot race with confirmation.
    await connection.query('SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE');
    await readSettings(connection);

    const confirmedAppointments = await readAppointments(normalizedDate, null, connection, true);
    if (confirmedAppointments.length) {
      throw scheduleError('This date already has confirmed appointments. Reschedule or cancel them before blocking the date.', 'SCHEDULE_CONFLICT');
    }

    await connection.query(
      `INSERT INTO technician_schedule_blocks (blocked_date, reason, created_by)
       VALUES (?, ?, ?)`,
      [normalizedDate, normalizedReason, adminId]
    );
    const [rows] = await connection.query(
      `SELECT id, ${dateProjection('blocked_date', 'blocked_date')}, reason
       FROM technician_schedule_blocks WHERE blocked_date = ? LIMIT 1`,
      [normalizedDate]
    );
    await connection.commit();
    transactionStarted = false;
    return rows[0] || { blocked_date: normalizedDate, reason: normalizedReason };
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (_rollbackError) { /* Preserve original error. */ }
    }
    if (error.code === 'ER_DUP_ENTRY' || error.code === '23505') {
      throw scheduleError('That date is already blocked.', 'SCHEDULE_CONFLICT');
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function removeBlockedDate(id) {
  await assertReady();
  if (!/^\d+$/.test(String(id || ''))) throw scheduleError('Invalid blocked-date ID.', 'SCHEDULE_INVALID');
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.query('SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE');
    await readSettings(connection);
    const [result] = await connection.query('DELETE FROM technician_schedule_blocks WHERE id = ?', [Number(id)]);
    await connection.commit();
    transactionStarted = false;
    const affectedRows = pool.driver === 'postgres' ? result.rowCount : result.affectedRows;
    return Number(affectedRows || 0) > 0;
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (_rollbackError) { /* Preserve original error. */ }
    }
    throw error;
  } finally {
    connection.release();
  }
}

function scheduleError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function scheduleRequest({ requestId, date, time, technicianName, adminNote, overrideReason, adminId, reschedule = false, appointmentWindow }) {
  await assertReady();
  const normalizedDate = String(date || '').trim();
  const rawTime = String(time || '').trim();
  const reason = String(overrideReason || '').trim();
  if (!isValidCalendarDate(normalizedDate)) throw scheduleError('Choose a valid schedule date.', 'SCHEDULE_INVALID');
  const startMinutes = parseTimeToMinutes(rawTime);
  if (startMinutes === null) throw scheduleError('Choose a valid appointment time.', 'SCHEDULE_INVALID');
  const normalizedTime = formatMinutesAsTime(startMinutes);
  if (reason.length > 500) throw scheduleError('Override reason must be 500 characters or fewer.', 'SCHEDULE_INVALID');

  // Read and route outside the transaction. Public geocoding/routing services
  // must never hold database row locks while network requests are in flight.
  const snapshot = await readSchedulingSnapshot(requestId, normalizedDate, pool, false);
  const { request, settings, durations, blocked, appointments } = snapshot;
  if (['Completed', 'Cancelled'].includes(request.status)) {
    throw scheduleError('Completed or cancelled requests cannot be scheduled.', 'SCHEDULE_CLOSED');
  }
  if (request.status === 'Scheduled' && !reschedule) {
    throw scheduleError('This request already has a confirmed appointment. Use the explicit reschedule action.', 'SCHEDULE_DUPLICATE');
  }
  if (request.status !== 'Scheduled' && reschedule) {
    throw scheduleError('Only an already scheduled request can use the reschedule action.', 'SCHEDULE_INVALID');
  }
  if (request.status === 'Scheduled' && reschedule &&
      String(request.scheduled_start_local || '').slice(0, 10) === normalizedDate &&
      timePart(request.scheduled_start_local) === normalizedTime) {
    throw scheduleError('This request is already confirmed for the selected date and time.', 'SCHEDULE_DUPLICATE');
  }

  const serviceType = normalizeServiceType(request.service_type || String(request.issueDescription || '').match(/^\[([^\]]+)\]/)?.[1]);
  const duration = durations[serviceType] === undefined ? DEFAULT_DURATIONS[serviceType] : durations[serviceType];
  if (!duration) throw scheduleError('This service type is currently unavailable for scheduling.', 'SCHEDULE_NOT_AVAILABLE');
  const opening = parseTimeToMinutes(settings.opening_time);
  const closing = parseTimeToMinutes(settings.closing_time);
  const endMinutes = startMinutes + duration;
  const selectedWindow = windowForService(normalizedTime, duration);
  if (!selectedWindow || (appointmentWindow != null && (!getWindow(appointmentWindow) || selectedWindow.id !== appointmentWindow))) {
    throw scheduleError('The complete service must fit the selected morning or afternoon window. Choose another available window.', 'SCHEDULE_NOT_AVAILABLE');
  }
  if (startMinutes < opening || endMinutes > closing || endMinutes > 1439) {
    throw scheduleError(`The appointment must fit within ${timePart(settings.opening_time)}–${timePart(settings.closing_time)}.`, 'SCHEDULE_OUTSIDE_HOURS');
  }

  const today = manilaNow();
  if (normalizedDate < today.date) throw scheduleError('Choose a future appointment date.', 'SCHEDULE_INVALID');
  if (normalizedDate === today.date) {
    const minimumStart = roundUp(today.minutes + 30, Number(settings.slot_interval_minutes || 30));
    if (startMinutes < minimumStart) {
      throw scheduleError('Same-day appointments must start at least 30 minutes from now. An override cannot bypass this safety limit.', 'SCHEDULE_LEAD_TIME');
    }
  }
  if (blocked) throw scheduleError(`This date is blocked: ${blocked.reason || 'Unavailable date.'}`, 'SCHEDULE_BLOCKED');
  if (appointments.length >= Number(settings.daily_capacity || 8)) {
    throw scheduleError('The daily technician capacity has been reached.', 'SCHEDULE_CAPACITY');
  }

  const overlap = appointments.some((appointment) => {
    const existingStart = parseTimeToMinutes(timePart(appointment.scheduled_start_local));
    const existingEnd = parseTimeToMinutes(timePart(appointment.scheduled_end_local));
    return existingStart !== null && existingEnd !== null && startMinutes < existingEnd && existingStart < endMinutes;
  });
  if (overlap) throw scheduleError('This time overlaps another confirmed technician appointment. Choose another slot.', 'SCHEDULE_OVERLAP');

  const availability = await computeAvailability({
    date: normalizedDate,
    serviceType,
    address: request.service_address || request.subscriber_address,
    latitude: request.latitude,
    longitude: request.longitude,
    excludeRequestId: requestId,
  }, pool, snapshot);
  if (availability.reason === 'blocked') throw scheduleError(`This date is blocked: ${availability.blockedReason || 'Unavailable date.'}`, 'SCHEDULE_BLOCKED');
  if (availability.reason === 'capacity') throw scheduleError('The daily technician capacity has been reached.', 'SCHEDULE_CAPACITY');
  if (availability.reason === 'past') throw scheduleError('Choose a future appointment date.', 'SCHEDULE_INVALID');

  const slotAvailable = availability.slots.includes(normalizedTime);
  // Window confirmations cannot bypass the actual suggested time grid, even with a travel-review reason.
  if (appointmentWindow != null && !slotAvailable) {
    throw scheduleError('The suggested time is no longer available. Refresh the window and try again.', 'SCHEDULE_STALE');
  }
  if (!slotAvailable && !reason) {
    throw scheduleError('The selected time is outside the available travel and service gaps. Add an override reason to approve this travel-gap exception.', 'SCHEDULE_NOT_AVAILABLE');
  }

  const previous = appointments
    .filter((appointment) => parseTimeToMinutes(timePart(appointment.scheduled_end_local)) <= startMinutes)
    .at(-1) || null;
  const next = appointments.find((appointment) => parseTimeToMinutes(timePart(appointment.scheduled_start_local)) >= endMinutes) || null;
  const candidatePoint = pointForRequest(request);
  const office = officePoint(settings);
  const inbound = await safeRoute(previous ? pointForRequest(previous) : office, candidatePoint, settings.routing_provider);
  const outbound = await safeRoute(candidatePoint, next ? pointForRequest(next) : office, settings.routing_provider);
  const routeSummary = summarizeRouteEstimates(
    settings.routing_provider === 'osrm' ? 2 : 0,
    Number(Boolean(inbound)) + Number(Boolean(outbound)),
    settings.routing_provider
  );
  // Buffer-only slots are provisional, not measured travel estimates. Retain
  // the existing override audit field for an explicit operator review.
  if (routeSummary.routeEstimateStatus !== 'complete' && !reason) {
    throw scheduleError('Travel estimates are incomplete or unavailable. Review the route manually and record a review reason before confirming.', 'SCHEDULE_NOT_AVAILABLE');
  }
  if (appointmentWindow != null) {
    const fallbackMinutes = Math.max(30, Number(settings.travel_buffer_minutes || 0));
    const latestGap = buildGapSlots({
      openingTime: settings.opening_time,
      closingTime: settings.closing_time,
      slotIntervalMinutes: Number(settings.slot_interval_minutes || 30),
      travelBufferMinutes: Number(settings.travel_buffer_minutes || 0),
      serviceDurationMinutes: duration,
      travelToCustomerMinutes: inbound?.durationMinutes ?? fallbackMinutes,
      travelToNextMinutes: outbound?.durationMinutes ?? fallbackMinutes,
      previousEndTime: previous ? timePart(previous.scheduled_end_local) : null,
      nextStartTime: next ? timePart(next.scheduled_start_local) : null,
    });
    if (!latestGap.includes(normalizedTime)) {
      throw scheduleError('Travel requirements changed. Refresh the available windows before confirming.', 'SCHEDULE_STALE');
    }
  }
  const routeDistance = (inbound?.distanceKm || 0) + (outbound?.distanceKm || 0);
  const endTime = formatMinutesAsTime(endMinutes);
  const startDateTime = `${normalizedDate} ${normalizedTime}:00`;
  const endDateTime = `${normalizedDate} ${endTime}:00`;
  const expectedSignature = schedulingSnapshotSignature(snapshot);

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.query('SELECT id FROM technician_schedule_settings WHERE id = 1 FOR UPDATE');
    const lockedSnapshot = await readSchedulingSnapshot(requestId, normalizedDate, connection, true);
    if (schedulingSnapshotSignature(lockedSnapshot) !== expectedSignature) {
      throw scheduleError('The schedule changed while route estimates were being calculated. Reload availability and try again.', 'SCHEDULE_STALE');
    }

    const lockedRequest = lockedSnapshot.request;
    if (['Completed', 'Cancelled'].includes(lockedRequest.status)) {
      throw scheduleError('Completed or cancelled requests cannot be scheduled.', 'SCHEDULE_CLOSED');
    }
    if (lockedRequest.status === 'Scheduled' && !reschedule) {
      throw scheduleError('This request already has a confirmed appointment. Use the explicit reschedule action.', 'SCHEDULE_DUPLICATE');
    }
    const commitTime = manilaNow();
    if (normalizedDate < commitTime.date) throw scheduleError('Choose a future appointment date.', 'SCHEDULE_INVALID');
    if (normalizedDate === commitTime.date) {
      const minimumCommitStart = roundUp(commitTime.minutes + 30, Number(lockedSnapshot.settings.slot_interval_minutes || 30));
      if (startMinutes < minimumCommitStart) {
        throw scheduleError('Same-day appointments must start at least 30 minutes from now. An override cannot bypass this safety limit.', 'SCHEDULE_LEAD_TIME');
      }
    }
    if (lockedSnapshot.blocked) throw scheduleError(`This date is blocked: ${lockedSnapshot.blocked.reason || 'Unavailable date.'}`, 'SCHEDULE_BLOCKED');
    if (lockedSnapshot.appointments.length >= Number(lockedSnapshot.settings.daily_capacity || 8)) {
      throw scheduleError('The daily technician capacity has been reached.', 'SCHEDULE_CAPACITY');
    }

    const [updateResult] = await connection.query(
      `UPDATE technician_requests
       SET status = 'Scheduled', service_type = ?, scheduled_start = ?, scheduled_end = ?,
           service_duration_minutes = ?, travel_to_customer_minutes = ?,
           travel_to_next_minutes = ?, route_distance_km = ?, route_provider = ?,
           schedule_override_reason = ?, schedule_approved_by = ?, schedule_approved_at = NOW(),
           technician_name = COALESCE(?, technician_name), admin_note = COALESCE(?, admin_note),
           preferred_date = ?, preferred_time = ?, updated_at = NOW()
       WHERE id = ? AND status = ?`,
      [
        serviceType,
        startDateTime,
        endDateTime,
        duration,
        inbound?.durationMinutes || 0,
        outbound?.durationMinutes || 0,
        routeDistance > 0 ? Number(routeDistance.toFixed(2)) : null,
        routeSummary.routeProvider,
        reason || null,
        adminId,
        String(technicianName || '').trim() || null,
        String(adminNote || '').trim() || null,
        normalizedDate,
        normalizedTime,
        requestId,
        lockedRequest.status,
      ]
    );
    const updatedRows = pool.driver === 'postgres' ? updateResult.rowCount : updateResult.affectedRows;
    if (!Number(updatedRows || 0)) {
      throw scheduleError('The technician request changed before confirmation. Reload and try again.', 'SCHEDULE_STALE');
    }

    await connection.commit();
    transactionStarted = false;
    return {
      requestId: Number(requestId),
      date: normalizedDate,
      startTime: normalizedTime,
      endTime,
      appointmentWindow: selectedWindow.id,
      appointmentWindowLabel: selectedWindow.label,
      serviceType,
      serviceDurationMinutes: duration,
      technicianName: String(technicianName || '').trim() || lockedRequest.technician_name || null,
      routeProvider: routeSummary.routeProvider,
      routeEstimateStatus: routeSummary.routeEstimateStatus,
      routeEstimateWarning: routeSummary.routeEstimateWarning,
      routeDistanceKm: routeDistance > 0 ? Number(routeDistance.toFixed(2)) : null,
      overridden: !slotAvailable,
      overrideReason: reason || null,
      rescheduled: lockedRequest.status === 'Scheduled',
    };
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (_rollbackError) { /* Preserve original error. */ }
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  DEFAULT_DURATIONS,
  getAvailability,
  getScheduleSettings,
  updateScheduleSettings,
  getSubscriberMonthAvailability,
  getScheduleCalendar,
  addBlockedDate,
  removeBlockedDate,
  scheduleRequest,
};
