// Local-only regression contract checks; no network or database access.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'../..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const frontend = 'Cignal_Frontend/src/pages/';
test('FD-01 valid profile mobile is editable and optional alternative can be cleared',()=>{
  const tech=read(frontend+'user/UserTechnicianRequest.jsx');
  const report=read(frontend+'user/UserReportProblem.jsx');
  assert.match(tech,/normalizePhilippineMobile\(user\.phone\)/);
  assert.match(tech,/contactPhone:\s*savedMobile/);
  assert.match(tech,/altContact: ''/);
  assert.match(report,/updateContact\('alternativePhone',''\)/);
  assert.match(report,/samePhilippineMobile\(contact\.phone, contact\.alternativePhone\)/);
  assert.match(tech,/samePhilippineMobile\(form\.contactPhone, form\.altContact\)/);
});
test('FD-02 unavailable trust remains fail-closed',()=>{
  const login=read(frontend+'auth/AdminLogin.jsx');
  assert.match(login,/trustedDeviceAvailable && \(/);
  assert.match(login,/!trustedDeviceAvailable &&/);
  assert.match(login,/trustDevice: trustedDeviceAvailable && trustDevice/);
});
test('FD-03 advanced settings preserve existing inputs and backend enforcement',()=>{
  const ui=read(frontend+'admin/AdminTechnicianSchedule.jsx');
  assert.match(ui,/<details[\s\S]*?Advanced settings[\s\S]*?travel_buffer_minutes[\s\S]*?<\/details>/);
  const model=read('cignal_backend/models/technicianSchedulingModel.js');
  for (const code of ['SCHEDULE_CAPACITY','SCHEDULE_OVERLAP','SCHEDULE_BLOCKED','SCHEDULE_OUTSIDE_HOURS']) assert.ok(model.includes(code));
});
test('FD-05 estimates are scoped to administrators and unknown routes require review',()=>{
  const model=read('cignal_backend/models/technicianSchedulingModel.js');
  const ctrl=read('cignal_backend/controllers/technicianSchedulingController.js');
  const ui=read(frontend+'admin/AdminTechnicianRequests.jsx');
  assert.match(ctrl,/includeSlotDetails: isAdmin\(req\)/);
  assert.match(model,/options\.includeSlotDetails \? \{ slotDetails \} : \{\}/);
  assert.match(model,/inboundMinutes: inbound\?\.durationMinutes \?\? null/);
  assert.match(model,/routeSummary\.routeEstimateStatus !== 'complete' && !reason/);
  assert.match(ui,/checkId!==slotCheckRef\.current/);
  assert.match(ui,/maps\/dir\/\?api=1&destination=/);
});
