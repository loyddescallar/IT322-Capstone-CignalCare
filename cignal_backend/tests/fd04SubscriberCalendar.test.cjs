'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSubscriberCalendarDays } = require('../utils/subscriberScheduleCalendar');
const root = path.join(__dirname, '..');

function statuses(args) {
  return Object.fromEntries(buildSubscriberCalendarDays(args).map(({ date, status }) => [date, status]));
}

test('FD-04: past, blocked, fully booked, limited and check-times dates are correctly marked', () => {
  const map = statuses({
    month: '2026-11', today: '2026-11-15', dailyCapacity: 4, serviceActive: true,
    bookedCounts: { '2026-11-16': 4, '2026-11-17': 3, '2026-11-18': 1 },
    blockedDates: ['2026-11-19'],
  });
  assert.equal(map['2026-11-14'], 'past');
  assert.equal(map['2026-11-15'], 'check_times');
  assert.equal(map['2026-11-16'], 'full');
  assert.equal(map['2026-11-17'], 'limited');
  assert.equal(map['2026-11-18'], 'check_times');
  assert.equal(map['2026-11-19'], 'blocked');
});

test('FD-04: paused service cannot claim date availability', () => {
  const map = statuses({ month: '2027-01', today: '2026-11-29', dailyCapacity: 8, serviceActive: false });
  assert.equal(map['2027-01-02'], 'service_unavailable');
});

test('FD-04: leap-year calendar uses exact dates without local timezone shifts', () => {
  const days = buildSubscriberCalendarDays({ month: '2028-02', today: '2026-11-29', dailyCapacity: 8 });
  assert.equal(days.length, 29);
  assert.equal(days.at(-1).date, '2028-02-29');
  assert.ok(days.every((item) => Object.keys(item).sort().join(',') === 'date,status'));
});

test('FD-04: capacity must remain restricted to the existing 1–10 policy', () => {
  assert.throws(() => buildSubscriberCalendarDays({ month: '2027-01', today: '2026-11-29', dailyCapacity: 0 }));
  assert.throws(() => buildSubscriberCalendarDays({ month: '2027-01', today: '2026-11-29', dailyCapacity: 11 }));
});

test('FD-04: subscriber endpoint is authenticated, admin calendar remains admin-only', () => {
  const src = fs.readFileSync(path.join(root, 'routes/technicianRoutes.js'), 'utf8');
  assert.match(src, /router\.get\('\/schedule\/subscriber-calendar', authRequired, schedulingController\.getSubscriberCalendar\)/);
  assert.match(src, /router\.get\('\/schedule\/calendar', authRequired, requireRole\('admin'\), schedulingController\.getCalendar\)/);
});

test('FD-04: subscriber calendar never returns appointment records or personal details', () => {
  const model = fs.readFileSync(path.join(root, 'models/technicianSchedulingModel.js'), 'utf8');
  const functionSource = model.match(/async function getSubscriberMonthAvailability\([\s\S]*?\n}\n/);
  assert.ok(functionSource);
  assert.match(functionSource[0], /COUNT\(\*\) AS booked/);
  assert.match(functionSource[0], /status IN \('Scheduled','Completed'\)/);
  assert.match(functionSource[0], /buildSubscriberCalendarDays/);
  assert.doesNotMatch(functionSource[0], /contactName|contactPhone|service_address|accountNumber|latitude|longitude/);
});

test('FD-04: subscriber UI uses live month statuses but only suggests, never confirms', () => {
  const component = fs.readFileSync(path.join(root, '../Cignal_Frontend/src/components/SubscriberAvailabilityCalendar.jsx'), 'utf8');
  const form = fs.readFileSync(path.join(root, '../Cignal_Frontend/src/pages/user/UserTechnicianRequest.jsx'), 'utf8');
  assert.match(component, /\/technicians\/schedule\/subscriber-calendar/);
  assert.match(component, /status === 'check_times' \|\| status === 'limited'/);
  assert.match(component, /onSelectDate\(date\)/);
  assert.match(form, /<SubscriberAvailabilityCalendar/);
  assert.match(form, /The final appointment is confirmed by the administrator/);
});
