'use strict';

const pool = require('../config/db');
const {
  getAvailability,
  getScheduleSettings,
  updateScheduleSettings,
  getSubscriberMonthAvailability,
  getScheduleCalendar,
  addBlockedDate,
  removeBlockedDate,
  scheduleRequest: confirmSchedule,
} = require('../models/technicianSchedulingModel');
const { getRequestById } = require('../models/technicianModel');
const { createNotification } = require('../models/notificationModel');
const { notifySafely } = require('../utils/safeNotification');
const { isAdmin } = require('../utils/ownership');

function sendSchedulingError(res, error) {
  const statusByCode = {
    SCHEMA_NOT_READY: 503,
    SCHEDULE_INVALID: 400,
    SCHEDULE_NOT_FOUND: 404,
    SCHEDULE_CONFLICT: 409,
    SCHEDULE_OVERLAP: 409,
    SCHEDULE_NOT_AVAILABLE: 409,
    SCHEDULE_BLOCKED: 409,
    SCHEDULE_CAPACITY: 409,
    SCHEDULE_CLOSED: 409,
    SCHEDULE_OUTSIDE_HOURS: 409,
    SCHEDULE_LEAD_TIME: 409,
    SCHEDULE_DUPLICATE: 409,
    SCHEDULE_STALE: 409,
  };
  const status = statusByCode[error?.code] || 500;
  if (status === 500) console.error('TECHNICIAN SCHEDULING ERROR:', error);
  return res.status(status).json({
    error: status === 500 ? 'Unable to process technician scheduling.' : error.message,
    code: error?.code || 'SCHEDULE_ERROR',
  });
}

async function getTechnicianAvailability(req, res) {
  try {
    let address = String(req.query.address || '').trim();
    const latitude = req.query.latitude;
    const longitude = req.query.longitude;
    if (!address && (latitude == null || latitude === '') && (longitude == null || longitude === '')) {
      const [rows] = await pool.query('SELECT address FROM users WHERE id = ? LIMIT 1', [req.user.id]);
      address = String(rows[0]?.address || '').trim();
    }
    if (!address && (latitude == null || latitude === '') && (longitude == null || longitude === '')) {
      return res.status(400).json({ error: 'Provide a service address or exact map pin.' });
    }
    const result = await getAvailability({
      date: req.query.date,
      serviceType: req.query.service_type,
      address,
      latitude,
      longitude,
      excludeRequestId: isAdmin(req) ? (req.query.exclude_request_id || null) : null,
      includeSlotDetails: isAdmin(req), // Do not expose neighboring-stop estimates to subscribers.
    });
    return res.json(result);
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function getSettings(_req, res) {
  try {
    return res.json(await getScheduleSettings());
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function saveSettings(req, res) {
  try {
    return res.json({ message: 'Schedule settings updated.', ...(await updateScheduleSettings(req.body || {}, req.user.id)) });
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function getCalendar(req, res) {
  try {
    return res.json(await getScheduleCalendar(req.query.month));
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function getSubscriberCalendar(req, res) {
  try {
    return res.json(await getSubscriberMonthAvailability(req.query.month, req.query.service_type));
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function createBlockedDate(req, res) {
  try {
    const block = await addBlockedDate(req.body?.date, req.body?.reason, req.user.id);
    return res.status(201).json({ message: 'Date blocked.', block });
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function deleteBlockedDate(req, res) {
  try {
    const removed = await removeBlockedDate(req.params.id);
    if (!removed) return res.status(404).json({ error: 'Blocked date not found.' });
    return res.json({ message: 'Blocked date removed.' });
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

async function scheduleTechnicianRequest(req, res) {
  try {
    const request = await getRequestById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Technician request not found.' });

    const schedule = await confirmSchedule({
      requestId: req.params.id,
      date: req.body?.date,
      time: req.body?.time,
      technicianName: req.body?.technician_name,
      adminNote: req.body?.admin_note,
      overrideReason: req.body?.override_reason,
      adminId: req.user.id,
      reschedule: req.body?.reschedule === true,
      appointmentWindow: req.body?.appointment_window,
    });

    await notifySafely('CONFIRM TECHNICIAN SCHEDULE', () => createNotification({
      user_id: request.user_id,
      account_number: request.accountNumber,
      type: 'technician_status',
      message: `Your technician request #${request.id} ${schedule.rescheduled ? 'has been rescheduled' : 'is scheduled'} for ${schedule.date}, ${schedule.appointmentWindowLabel}.${schedule.technicianName ? ` Assigned technician: ${schedule.technicianName}.` : ''}`,
    }));

    return res.json({ message: 'Technician appointment confirmed.', schedule });
  } catch (error) {
    return sendSchedulingError(res, error);
  }
}

module.exports = {
  getTechnicianAvailability,
  getSettings,
  saveSettings,
  getCalendar,
  getSubscriberCalendar,
  createBlockedDate,
  deleteBlockedDate,
  scheduleTechnicianRequest,
};
