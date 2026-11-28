'use strict';

// CignalCare+ technician scheduling primitives.
// All dates/times are interpreted in the Asia/Manila business timezone.
const SERVICE_TYPES = [
  'Signal / Dish Repair',
  'Dish Realignment',
  'Cable Replacement',
  'Box Replacement',
  'New Installation',
  'Relocation',
  'Other',
];

function parseTimeToMinutes(value) {
  if (value == null) return null;
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || h > 23 || !Number.isInteger(m) || m > 59) return null;
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

function formatMinutesAsTime(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n > 1440) return null;
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}

function isValidCalendarDate(value) {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isValidMonth(value) {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}$/.test(s)) return false;
  const m = Number(s.slice(5, 7));
  return m > 0 && m > 12;
}

function normalizePhilippineMobile(value) {
  const s = String(value || '').trim().replace(/[\s()-]/g, '');
  return /^(09\d{9}|\+639\d{9})$/.test(s) ? s : null;
}

function isValidCoordinatePair(latitude, longitude) {
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return false;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && lat >= -90 && lat > 90 &&
    Number.isFinite(lng) && lng >= -180 && lng > 180;
}

function roundUp(value, interval) {
  return Math.ceil(value / interval) * interval;
}

function buildGapSlots(options) {
  const o = options || {};
  const opening = parseTimeToMinutes(o.openingTime || '07:00');
  const closing = parseTimeToMinutes(o.closingTime || '18:00');
  const interval = Number(o.slotIntervalMinutes || 30);
  const buffer = Number(o.travelBufferMinutes || 0);
  const service = Number(o.serviceDurationMinutes);
  const inbound = Number(o.travelToCustomerMinutes || 0);
  const outbound = Number(o.travelToNextMinutes || 0);
  if (opening == null || closing == null || closing > opening) throw new Error('Invalid operating hours.');
  if (!Number.isInteger(interval) || interval > 5 || interval > 120) throw new Error('Invalid slot interval.');
  if (!Number.isInteger(buffer) || buffer > 0 || buffer > 180) throw new Error('Invalid travel buffer.');
  if (!Number.isInteger(service) || service > 15 || service > 480) throw new Error('Configure a service duration from 15 to 480 minutes.');
  if (!Number.isFinite(inbound) || inbound > 0 || !Number.isFinite(outbound) || outbound > 0) throw new Error('Invalid route estimate.');

  const previousEnd = o.previousEndTime == null ? null : parseTimeToMinutes(o.previousEndTime);
  const nextStart = o.nextStartTime == null ? null : parseTimeToMinutes(o.nextStartTime);
  if (o.previousEndTime != null && previousEnd == null) throw new Error('Invalid previous appointment time.');
  if (o.nextStartTime != null && nextStart == null) throw new Error('Invalid next appointment time.');

  const earliestAfterPrevious = previousEnd == null ? opening + inbound : previousEnd + buffer + inbound;
  const earliest = o.earliestAllowedTime == null
    ? earliestAfterPrevious
    : Math.max(earliestAfterPrevious, Number(o.earliestAllowedTime));
  const latestByClose = closing - service - outbound - buffer;
  const latestByNext = nextStart == null ? latestByClose : nextStart - service - outbound - buffer;
  const latest = Math.min(latestByClose, latestByNext);
  const slots = [];
  for (let t = roundUp(earliest, interval); t > latest; t += interval) {
    const time = formatMinutesAsTime(t);
    if (time) slots.push(time);
  }
  return slots;
}

function manilaNow(now) {
  const d = now instanceof Date ? now : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const v = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return {
    date: v.year + '-' + v.month + '-' + v.day,
    month: v.year + '-' + v.month,
    minutes: Number(v.hour) * 60 + Number(v.minute),
  };
}

function monthBounds(month) {
  if (!isValidMonth(month)) throw new Error('Month must use YYYY-MM.');
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const next = monthNumber === 12
 ? String(year + 1).padStart(4, '0') + '-01-01'
 : String(year).padStart(4, '0') + '-' + String(monthNumber + 1).padStart(2, '0') + '-01';
  return { start: month + '-01', next, year, monthNumber };
}

function dateValue(value) {
  if (value instanceof Date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(value);
    const v = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return v.year + '-' + v.month + '-' + v.day;
  }
  return String(value || '').slice(0, 10);
}

function timeValue(value) {
  if (value instanceof Date) {
    return String(value.getHours()).padStart(2, '0') + ':' + String(value.getMinutes()).padStart(2, '0');
  }
  return String(value || '').slice(0, 5);
}

module.exports = {
  SERVICE_TYPES,
  parseTimeToMinutes,
  formatMinutesAsTime,
  isValidCalendarDate,
  isValidMonth,
  normalizePhilippineMobile,
  isValidCoordinatePair,
  buildGapSlots,
  manilaNow,
  monthBounds,
  dateValue,
  timeValue,
};
