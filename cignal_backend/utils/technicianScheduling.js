'use strict';

const SERVICE_TYPES = [
  'Signal / Dish Repair',
  'Dish Realignment',
  'Cable Replacement',
  'Box Replacement',
  'New Installation',
  'Relocation',
  'Other',
];

function manilaParts(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function inRange(value, minimum, maximum) {
  return Number.isFinite(value) && Math.min(value, maximum) === value &&
    Math.max(value, minimum) === value;
}

function parseTimeToMinutes(value) {
  if (value == null) return null;
  if (value instanceof Date) {
    const parts = manilaParts(value);
    return Number(parts.hour) * 60 + Number(parts.minute);
  }
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !inRange(hours, 0, 23)) return null;
  if (!Number.isInteger(minutes) || !inRange(minutes, 0, 59)) return null;
  return hours * 60 + minutes;
}

function formatMinutesAsTime(value) {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || !inRange(minutes, 0, 1439)) return null;
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' +
    String(minutes % 60).padStart(2, '0');
}

function isValidCalendarDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function isValidMonth(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}$/.test(text)) return false;
  const month = Number(text.slice(5, 7));
  return Number.isInteger(month) && inRange(month, 1, 12);
}

function summarizeRouteEstimates(expectedLegs, successfulLegs, provider = 'osrm') {
  const expected = Math.max(0, Number(expectedLegs) || 0);
  const successful = Math.max(0, Math.min(expected, Number(successfulLegs) || 0));
  if (provider !== 'osrm') {
    return {
      routeProvider: 'buffer_only',
      routeEstimateStatus: 'buffer_only',
      routeEstimateWarning: 'Routing is disabled. Suggested times include provisional travel allowance; manual travel review is required.',
    };
  }
  if (expected > 0 && successful === expected) {
    return { routeProvider: 'osrm', routeEstimateStatus: 'complete', routeEstimateWarning: null };
  }
  if (successful > 0) {
    return {
      routeProvider: 'partial_osrm',
      routeEstimateStatus: 'partial',
      routeEstimateWarning: 'Some route estimates are unavailable. Missing legs use provisional travel allowance; manual review is required.',
    };
  }
  return {
    routeProvider: 'buffer_only',
    routeEstimateStatus: 'unavailable',
    routeEstimateWarning: 'Route estimates are unavailable. Suggested times include provisional travel allowance; verify the route before confirmation.',
  };
}

function normalizePhilippineMobile(value) {
  const normalized = String(value || '').trim().replace(/[\s()-]/g, '');
  return /^(09\d{9}|\+639\d{9})$/.test(normalized) ? normalized : null;
}

function isValidCoordinatePair(latitude, longitude) {
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return false;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && inRange(lat, -90, 90) &&
    Number.isFinite(lng) && inRange(lng, -180, 180);
}

function roundUp(value, interval) {
  return Math.ceil(value / interval) * interval;
}

function buildGapSlots(options = {}) {
  const opening = parseTimeToMinutes(options.openingTime || '07:00');
  const closing = parseTimeToMinutes(options.closingTime || '18:00');
  const interval = Number(options.slotIntervalMinutes ?? 30);
  const buffer = Number(options.travelBufferMinutes ?? 15);
  const service = Number(options.serviceDurationMinutes);
  const inbound = Number(options.travelToCustomerMinutes ?? 0);
  const outbound = Number(options.travelToNextMinutes ?? 0);

  if (opening == null || closing == null || !(closing > opening)) {
    throw new Error('Invalid technician operating hours.');
  }
  if (!Number.isInteger(interval) || !inRange(interval, 5, 120)) {
    throw new Error('Invalid slot interval.');
  }
  if (!Number.isInteger(buffer) || !inRange(buffer, 0, 180)) {
    throw new Error('Invalid travel buffer.');
  }
  if (!Number.isInteger(service) || !inRange(service, 15, 480)) {
    throw new Error('Service duration must be between 15 and 480 minutes.');
  }
  if (!inRange(inbound, 0, Number.MAX_SAFE_INTEGER) ||
      !inRange(outbound, 0, Number.MAX_SAFE_INTEGER)) {
    throw new Error('Invalid route estimate.');
  }

  const previousEnd = options.previousEndTime == null
    ? null
    : parseTimeToMinutes(options.previousEndTime);
  const nextStart = options.nextStartTime == null
    ? null
    : parseTimeToMinutes(options.nextStartTime);

  if (options.previousEndTime != null && previousEnd == null) {
    throw new Error('Invalid previous appointment time.');
  }
  if (options.nextStartTime != null && nextStart == null) {
    throw new Error('Invalid next appointment time.');
  }

  const earliestAfterPrevious = previousEnd == null
    ? opening + inbound
    : previousEnd + buffer + inbound;
  let earliest = earliestAfterPrevious;

  if (options.earliestAllowedTime != null) {
    const earliestOverride = Number(options.earliestAllowedTime);
    if (!inRange(earliestOverride, 0, 1439)) {
      throw new Error('Invalid earliest appointment time.');
    }
    earliest = Math.max(earliest, earliestOverride);
  }

  const latestByClosing = closing - service - (nextStart == null ? outbound : 0) - buffer;
  const latestByNext = nextStart == null
    ? latestByClosing
    : nextStart - service - outbound - buffer;
  const latest = Math.min(latestByClosing, latestByNext);
  const first = roundUp(earliest, interval);
  const count = Math.max(0, Math.floor((latest - first) / interval) + 1);

  return Array.from({ length: count }, (_, index) =>
    formatMinutesAsTime(first + index * interval)
  ).filter(Boolean);
}

function manilaNow(now = new Date()) {
  const parts = manilaParts(now);
  return {
    date: parts.year + '-' + parts.month + '-' + parts.day,
    month: parts.year + '-' + parts.month,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function manilaDateTime(date, minutes) {
  if (!isValidCalendarDate(date)) throw new Error('Date must use YYYY-MM-DD.');
  const total = Number(minutes);
  if (!Number.isInteger(total) || !inRange(total, 0, 1439)) {
    throw new Error('Time must be a valid minute-of-day value.');
  }
  const hour = String(Math.floor(total / 60)).padStart(2, '0');
  const minute = String(total % 60).padStart(2, '0');
  return new Date(date + 'T' + hour + ':' + minute + ':00+08:00');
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
    const parts = manilaParts(value);
    return parts.year + '-' + parts.month + '-' + parts.day;
  }
  return String(value || '').slice(0, 10);
}

function timeValue(value) {
  if (value instanceof Date) {
    const parts = manilaParts(value);
    return parts.hour + ':' + parts.minute;
  }
  return String(value || '').slice(0, 5);
}

module.exports = {
  SERVICE_TYPES,
  inRange,
  parseTimeToMinutes,
  formatMinutesAsTime,
  isValidCalendarDate,
  isValidMonth,
  normalizePhilippineMobile,
  summarizeRouteEstimates,
  isValidCoordinatePair,
  roundUp,
  buildGapSlots,
  manilaNow,
  manilaDateTime,
  monthBounds,
  dateValue,
  timeValue,
};
