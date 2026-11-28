'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { buildGapSlots } = require('../utils/technicianScheduling');

const frontend = path.resolve(__dirname, '../../Cignal_Frontend/src');
const admin = fs.readFileSync(path.join(frontend, 'pages/admin/AdminTechnicianRequests.jsx'), 'utf8');
const subscriber = fs.readFileSync(path.join(frontend, 'pages/user/UserTickets.jsx'), 'utf8');
const helperFile = path.join(frontend, 'utils/technicianAppointmentDisplay.js');
let helperPromise = import(pathToFileURL(helperFile).href);
const complete = {
  status: 'Scheduled', scheduled_start_local: '2026-12-02 08:00:00',
  scheduled_end_local: '2026-12-02 09:30:00', service_duration_minutes: 90,
};

test('FD-03/05: legacy Scheduled and Completed records are not presented as confirmed dated appointments', async () => {
  const { hasRecordedTechnicianAppointment, hasUnrecordedTechnicianAppointment } = await helperPromise;
  for (const status of ['Scheduled', 'Completed']) {
    const row = { status, scheduled_start_local: null, scheduled_end_local: null, service_duration_minutes: null };
    assert.equal(hasRecordedTechnicianAppointment(row), false);
    assert.equal(hasUnrecordedTechnicianAppointment(row), true);
  }
});

test('FD-03/05: a complete appointment is recognized without altering its status', async () => {
  const { hasRecordedTechnicianAppointment, hasUnrecordedTechnicianAppointment } = await helperPromise;
  assert.equal(hasRecordedTechnicianAppointment(complete), true);
  assert.equal(hasUnrecordedTechnicianAppointment(complete), false);
  assert.equal(hasRecordedTechnicianAppointment({ ...complete, status: 'Completed' }), true);
});

test('FD-03/05: partial dates or invalid duration never claim confirmation', async () => {
  const { hasRecordedTechnicianAppointment } = await helperPromise;
  for (const change of [
    { scheduled_start_local: null }, { scheduled_end_local: null },
    { service_duration_minutes: null }, { service_duration_minutes: 0 },
    { scheduled_start_local: 'unparseable' },
  ]) assert.equal(hasRecordedTechnicianAppointment({ ...complete, ...change }), false);
  assert.equal(hasRecordedTechnicianAppointment({ ...complete, status: 'Submitted' }), false);
});

test('FD-03/05: admin UI makes missing details explicit while preserving the original status badge', () => {
  assert.match(admin, /hasUnrecordedTechnicianAppointment\(r\)/);
  assert.match(admin, /Appointment details not recorded/);
  assert.match(admin, /\{displayStatus\}/);
  assert.match(admin, /Confirmed:.*scheduled_start_local/);
});

test('FD-03/05: subscriber UI distinguishes historical preferred dates from pending confirmation', () => {
  assert.match(subscriber, /hasUnrecordedTechnicianAppointment\(request\)/);
  assert.match(subscriber, /Appointment details not recorded/);
  assert.match(subscriber, /hasRecordedTechnicianAppointment\(request\)/);
  assert.match(subscriber, /Preferred date \(not a confirmed appointment\):/);
  assert.match(subscriber, /Preferred schedule \(awaiting confirmation\):/);
});

test('FD-05: 90-minute service plus travel buffer cannot overlap the next appointment', () => {
  const slots = buildGapSlots({
    openingTime: '07:00', closingTime: '18:00', slotIntervalMinutes: 30,
    serviceDurationMinutes: 90, travelBufferMinutes: 15,
    previousEndTime: '09:00', nextStartTime: '12:30',
    travelToCustomerMinutes: 15, travelToNextMinutes: 25,
  });
  assert.deepEqual(slots, ['09:30', '10:00']);
});

test('FD-05: service, return travel and buffer must fit before closing', () => {
  const slots = buildGapSlots({
    openingTime: '07:00', closingTime: '18:00', slotIntervalMinutes: 30,
    serviceDurationMinutes: 120, travelBufferMinutes: 15,
    travelToCustomerMinutes: 30, travelToNextMinutes: 30,
  });
  assert.equal(slots.at(-1), '15:00');
});
