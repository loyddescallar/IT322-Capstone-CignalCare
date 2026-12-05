// No database, external routing or credentials needed.
'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const w=require('../utils/appointmentWindows');
const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('complete service fits one window; lunch and cross-boundary services are rejected',()=>{
 assert.equal(w.windowForService('07:00',60).id,'morning');
 assert.equal(w.windowForService('10:00',60).id,'morning');
 assert.equal(w.windowForService('10:30',60),null);
 assert.equal(w.windowForService('11:00',30),null);
 assert.equal(w.windowForService('11:30',30),null);
 assert.equal(w.windowForService('12:00',120).id,'afternoon');
 assert.equal(w.windowForService('17:00',60).id,'afternoon');
 assert.equal(w.windowForService('17:30',60),null);
 assert.equal(w.windowForService('18:00',15),null);
 assert.equal(w.windowForService('25:00',30),null);
 assert.equal(w.windowForService('08:00',0),null);
});
test('window choices never invent time slots and use 12-hour display',()=>{
 const slots=['10:30','09:30','12:30','07:30','07:30','17:30'];
 assert.deepEqual(w.slotsForWindow(slots,'morning',90),['07:30','09:30']);
 assert.deepEqual(w.slotsForWindow(slots,'afternoon',90),['12:30']);
 assert.equal(w.formatAppointmentTime('00:00'),'12:00 AM');
 assert.equal(w.formatAppointmentTime('12:00'),'12:00 PM');
 assert.equal(w.formatAppointmentTime('17:30:00'),'5:30 PM');
 assert.equal(w.preferredRecordText('08:30'),'Morning (7:00 AM – 11:00 AM) · Recorded preference: 8:30 AM');
 assert.equal(w.confirmedWindowText('2026-12-07 10:30:00','2026-12-07 12:00:00'),'10:30 AM');
});
test('frontend and backend use identical window boundaries',async()=>{
 const f=await import(pathToFileURL(path.join(root,'Cignal_Frontend/src/utils/appointmentWindows.mjs')).href);
 assert.deepEqual(f.WINDOWS,w.WINDOWS);
 for(const t of ['07:00','10:00','10:30','11:00','12:00','17:30','18:00'])assert.deepEqual(f.windowForService(t,60),w.windowForService(t,60));
});
test('server validates window before confirmation and retains existing controls',()=>{
 const model=read('cignal_backend/models/technicianSchedulingModel.js');
 assert.match(model,/if \(!windowForService\(slot, duration\)\) continue/);
 assert.match(model,/appointmentWindow != null && !slotAvailable/);
 assert.match(model,/selectedWindow\.id !== appointmentWindow/);
 assert.match(model,/fallbackMinutes = Math\.max\(30/);
 for(const code of ['SCHEDULE_CAPACITY','SCHEDULE_OVERLAP','SCHEDULE_BLOCKED','SCHEDULE_OUTSIDE_HOURS','SCHEDULE_STALE'])assert.ok(model.includes(code));
 const ctrl=read('cignal_backend/controllers/technicianSchedulingController.js');
 assert.match(ctrl,/appointmentWindow: req\.body\?\.appointment_window/);
 assert.match(ctrl,/schedule\.appointmentWindowLabel/);
 const create=read('cignal_backend/controllers/technicianController.js');
 assert.match(create,/chosenWindow \? chosenWindow\.anchor : preferred_time/);
});
test('subscriber and admin use windows, internal exact time and review remain connected',()=>{
 const admin=read('Cignal_Frontend/src/pages/admin/AdminTechnicianRequests.jsx'), user=read('Cignal_Frontend/src/pages/user/UserTechnicianRequest.jsx');
 assert.match(admin,/appointment_window:windowChoice/);
 assert.match(admin,/validWindowSelection/);
 assert.match(admin,/max-w-5xl/);
 assert.match(admin,/shrink-0 space-y-2 border-t/);
 assert.match(admin,/reviewRequired&&/);
 assert.doesNotMatch(admin,/More time options|Manual start time/);
 assert.match(user,/preferred_window: form\.preferredWindow/);
 assert.match(user,/response\.data\?\.appointmentWindows/);
 assert.match(user,/<SubscriberAvailabilityCalendar/);
 assert.doesNotMatch(user,/name="preferredTime"/);
});
