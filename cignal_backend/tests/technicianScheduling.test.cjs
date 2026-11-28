'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SERVICE_TYPES,
  parseTimeToMinutes,
  formatMinutesAsTime,
  isValidCalendarDate,
  isValidMonth,
  normalizePhilippineMobile,
  isValidCoordinatePair,
  buildGapSlots,
  manilaDateTime,
  monthBounds,
} = require('../utils/technicianScheduling');

test('service catalogue is aligned with the subscriber technician request form', () => {
  assert.deepEqual(SERVICE_TYPES, [
    'Signal / Dish Repair',
    'Dish Realignment',
    'Cable Replacement',
    'Box Replacement',
    'New Installation',
    'Relocation',
    'Other',
  ]);
});

test('time parsing and formatting reject out-of-range values', () => {
  assert.equal(parseTimeToMinutes('07:30'), 450);
  assert.equal(parseTimeToMinutes('18:00'), 1080);
  assert.equal(parseTimeToMinutes('24:00'), null);
  assert.equal(parseTimeToMinutes('07:75'), null);
  assert.equal(formatMinutesAsTime(450), '07:30');
  assert.equal(formatMinutesAsTime(1440), null);
});

test('calendar date and month validation handles leap days and invalid months', () => {
  assert.equal(isValidCalendarDate('2028-02-29'), true);
  assert.equal(isValidCalendarDate('2027-02-29'), false);
  assert.equal(isValidCalendarDate('2026-13-01'), false);
  assert.equal(isValidMonth('2026-11'), true);
  assert.equal(isValidMonth('2026-13'), false);
  assert.deepEqual(monthBounds('2026-12'), {
    start: '2026-12-01',
    next: '2027-01-01',
    year: 2026,
    monthNumber: 12,
  });
});

test('Philippine mobile validation accepts only the approved formats', () => {
  assert.equal(normalizePhilippineMobile('09171234567'), '09171234567');
  assert.equal(normalizePhilippineMobile('+639171234567'), '+639171234567');
  assert.equal(normalizePhilippineMobile('639171234567'), null);
  assert.equal(normalizePhilippineMobile('0917123456'), null);
  assert.equal(normalizePhilippineMobile('08171234567'), null);
});

test('coordinate validation accepts valid map pins and rejects invalid coordinates', () => {
  assert.equal(isValidCoordinatePair(13.9, 120.75), true);
  assert.equal(isValidCoordinatePair(-90, 180), true);
  assert.equal(isValidCoordinatePair(91, 120), false);
  assert.equal(isValidCoordinatePair(13, -181), false);
  assert.equal(isValidCoordinatePair('', 120), false);
});

test('gap slots respect 7 AM to 6 PM, duration, interval, and travel buffer', () => {
  const slots = buildGapSlots({
    openingTime: '07:00',
    closingTime: '18:00',
    slotIntervalMinutes: 30,
    travelBufferMinutes: 15,
    serviceDurationMinutes: 60,
  });
  assert.equal(slots[0], '07:00');
  assert.equal(slots[slots.length - 1], '16:30');
  assert.equal(slots.length, 20);
});

test('gap slots include inbound travel and the next appointment boundary', () => {
  const slots = buildGapSlots({
    openingTime: '07:00',
    closingTime: '18:00',
    slotIntervalMinutes: 30,
    travelBufferMinutes: 15,
    serviceDurationMinutes: 60,
    travelToCustomerMinutes: 30,
    travelToNextMinutes: 20,
    nextStartTime: '10:00',
  });
  assert.deepEqual(slots, ['07:30', '08:00']);
});

test('gap slot generation rejects invalid configuration and impossible appointments', () => {
  assert.throws(() => buildGapSlots({ serviceDurationMinutes: 0 }), /Service duration/);
  assert.throws(() => buildGapSlots({ serviceDurationMinutes: 60, openingTime: '18:00', closingTime: '07:00' }), /operating hours/);
  assert.deepEqual(buildGapSlots({
    serviceDurationMinutes: 480,
    openingTime: '07:00',
    closingTime: '18:00',
    travelBufferMinutes: 180,
    travelToCustomerMinutes: 1,
  }), []);
});

test('Manila date-time conversion uses UTC+08:00 and validates the date', () => {
  const value = manilaDateTime('2026-11-28', 450);
  assert.equal(value.toISOString(), '2026-11-27T23:30:00.000Z');
  assert.throws(() => manilaDateTime('2026-02-30', 450), /YYYY-MM-DD/);
});
