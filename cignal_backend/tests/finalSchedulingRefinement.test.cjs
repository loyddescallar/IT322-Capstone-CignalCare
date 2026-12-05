// No database or network access. Exercises display logic and source contracts.
'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('modal has a responsive layout, one body scroll and visible confirmation footer',()=>{
  const ui=read('Cignal_Frontend/src/pages/admin/AdminTechnicianRequests.jsx');
  assert.match(ui,/max-w-5xl/);
  assert.match(ui,/lg:grid-cols-/);
  assert.match(ui,/min-h-0 flex-1 overflow-y-auto/);
  assert.match(ui,/shrink-0 space-y-2 border-t/);
  assert.doesNotMatch(ui,/max-h-36 flex-wrap/);
  assert.match(ui,/Appointment window/);
  assert.doesNotMatch(ui,/More time options/);
  assert.match(ui,/reviewRequired&&!overrideReason\.trim\(\)/);
  assert.match(ui,/!availabilityChecked\|\|blockedAvailability/);
});
test('public demo routes are opt-in and private addresses are not sent to public geocoder',()=>{
  const route=read('cignal_backend/services/technicianRoutingService.js');
  assert.match(route,/TECHNICIAN_PUBLIC_DEMO_ROUTING/);
  assert.match(route,/if \(publicGeocoder\) throw/);
  assert.match(route,/if \(publicRouter && !publicDemoEnabled\(\)\) throw/);
  assert.match(route,/1100 - \(Date.now\(\) - lastPublicRequest\)/);
  assert.match(route,/durationSeconds < 0 \|\| distanceMeters < 0/);
});
