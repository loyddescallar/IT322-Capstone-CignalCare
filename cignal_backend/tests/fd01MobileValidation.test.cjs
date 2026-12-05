// FD-01: formats, contact distinction, server validation, and UI guard regression.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { normalizeSupportDetails } = require('../utils/ticketSupportValidation');
const { normalizePhilippineMobile: serverPhone } = require('../utils/technicianScheduling');

const src = path.resolve(__dirname, '../../Cignal_Frontend/src');
const report = fs.readFileSync(path.join(src, 'pages/user/UserReportProblem.jsx'), 'utf8');
const technician = fs.readFileSync(path.join(src, 'pages/user/UserTechnicianRequest.jsx'), 'utf8');
const backendTech = fs.readFileSync(path.join(__dirname, '../controllers/technicianController.js'), 'utf8');
const helperPromise = import(pathToFileURL(path.join(src, 'utils/philippineMobile.js')).href);
const baseTicket = { group: 'signal', issueCode: 'no_signal', preferredMethod: 'chat' };

test('FD-01 accepts precisely the approved PH mobile formats', async () => {
  const { normalizePhilippineMobile } = await helperPromise;
  for (const value of ['09171234567', '+639171234567']) {
    assert.ok(normalizePhilippineMobile(value));
    assert.ok(serverPhone(value));
  }
  for (const value of ['9171234567', '639171234567', '0917123456', '08171234567', '+6391712345678', 'hello']) {
    assert.equal(normalizePhilippineMobile(value), null);
    assert.equal(serverPhone(value), null);
    assert.throws(() => normalizeSupportDetails({...baseTicket, phone: value}), /valid Philippine mobile number/);
  }
});

test('FD-01 equivalent national/international formats count as the same phone', async () => {
  const { samePhilippineMobile } = await helperPromise;
  assert.equal(samePhilippineMobile('09171234567', '+639171234567'), true);
  assert.equal(samePhilippineMobile('09171234567', '09991234567'), false);
  assert.equal(samePhilippineMobile('', '09171234567'), false);
});

test('FD-01 support tickets reject identical primary and alternative numbers server-side', () => {
  assert.throws(() => normalizeSupportDetails({...baseTicket, phone:'09171234567', alternativePhone:'+639171234567'}), /different/);
  const good = normalizeSupportDetails({...baseTicket, phone:'09171234567', alternativePhone:'09991234567'});
  assert.equal(good.phone, '+639171234567');
  assert.equal(good.alternativePhone, '+639991234567');
  assert.equal(normalizeSupportDetails({...baseTicket, alternativePhone:'09991234567'}).alternativePhone, '+639991234567');
});

test('FD-01 both forms prevent duplicate contacts before submission', () => {
  assert.match(report, /samePhilippineMobile\(contact\.phone, contact\.alternativePhone\)/);
  assert.match(technician, /samePhilippineMobile\(form\.contactPhone, form\.altContact\)/);
  assert.match(report, /normalizePhilippineMobile\(contact\.phone\)/);
  assert.match(backendTech, /alternative mobile number must be different/i);
});
