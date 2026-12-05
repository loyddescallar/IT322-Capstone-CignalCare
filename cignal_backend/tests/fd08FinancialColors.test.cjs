'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('FD-08: collected prepaid revenue and completed amounts use neutral financial colors', () => {
  const page = read('Cignal_Frontend/src/pages/admin/AdminTransactions.jsx');
  assert.match(page, /label: 'Prepaid Load Revenue', value: peso\(summary\.sales\), color: 'text-slate-900'/);
  assert.match(page, /className="px-3 py-2 font-bold text-slate-900">\{peso\(tx\.amount\)\}<\/td>/);
  assert.match(page, /Gross Profit \(₱40 \/ load\).*color: 'text-green-700'/);
});

test('FD-08: payment amount and completed counter transactions are not red', () => {
  const page = read('Cignal_Frontend/src/pages/admin/AdminPOS.jsx');
  assert.match(page, /field\.label === 'Amount' \? 'text-slate-900' : 'text-gray-800'/);
  assert.match(page, /className="text-sm font-bold text-slate-900">₱\{Number\(item\.amount \|\| 0\)\.toLocaleString\(\)\}<\/p>/);
  assert.match(page, /Short by ₱/); // Insufficient tender remains a red warning.
});

test('FD-08: blue sales trend and revenue icons remain correct after FD-07 table redesign', () => {
  const page = read('Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx');
  // Retain financial semantics: the collected sales trend and monetary KPI icons use blue.
  assert.match(page, /dataKey="sales" name="Sales Revenue" stroke="#2563eb" fill="#dbeafe"/);
  assert.equal((page.match(/label="Collected Sales"[^\n]+tone="blue"/g) || []).length, 2);
  // FD-07 intentionally replaces duplicate revenue bars with ranked contribution tables.
  assert.match(page, /rows=\{data\?\.salesByLocation \|\| \[\]\}/);
  assert.match(page, /totalRevenue=\{k\.totalRevenue\}/);
  assert.match(page, /rows=\{data\?\.salesByPlan \|\| \[\]\}/);
  assert.match(page, /totalRevenue=\{k\.prepaidRevenue\}/);
  assert.doesNotMatch(page, /<HorizontalBars items=\{data\?\.salesByLocation/);
  assert.doesNotMatch(page, /<HorizontalBars items=\{data\?\.salesByPlan/);
});

test('FD-08: critical incidents and error colors remain red', () => {
  const tx = read('Cignal_Frontend/src/pages/admin/AdminTransactions.jsx');
  const analytics = read('Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx');
  assert.match(tx, /border-red-200 bg-red-50 p-3 text-xs text-red-700/);
  assert.match(analytics, /Active service incidents/);
  assert.match(analytics, /Confirmed incidents should be reviewed/);
});

test('FD-08 all-page monetary values have neutral colors; revenue and profit semantic colors are consistent', () => {
  const dashboard = read('Cignal_Frontend/src/pages/admin/AdminDashboard.jsx');
  const analytics = read('Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx');
  const profile = read('Cignal_Frontend/src/pages/admin/AdminCustomerProfile.jsx');
  const loadRequests = read('Cignal_Frontend/src/pages/admin/AdminLoadRequests.jsx');
  const plans = read('Cignal_Frontend/src/pages/admin/AdminPlans.jsx');
  const pos = read('Cignal_Frontend/src/pages/admin/AdminPOS.jsx');
  const history = read('Cignal_Frontend/src/pages/user/UserLoadHistory.jsx');
  const request = read('Cignal_Frontend/src/pages/user/UserLoadRequest.jsx');
  const info = read('Cignal_Frontend/src/pages/user/UserRetrieveInfo.jsx');
  assert.match(dashboard, /label="Sales Today"[^\n]*tone="blue"/);
  assert.match(analytics, /label="Service Revenue"[^\n]*tone="violet"/);
  assert.match(analytics, /label="Prepaid Gross Profit"[^\n]*tone="green"/);
  assert.match(profile, /color: 'text-slate-900',\s*icon: <CreditCard size=\{13\}/);
  assert.match(loadRequests, /font-bold text-slate-900">₱\{Number\(request\.amount/);
  assert.match(plans, /font-bold text-slate-900">\{formatPeso\(plan\.amount\)/);
  assert.match(pos, /font-semibold text-slate-900">₱\{Number\(item\.amount\)/);
  assert.match(history, /font-bold text-slate-900">₱\{Number\(request\.amount/);
  assert.equal((request.match(/text-slate-900">\{formatPeso\((?:selectedPlan|plan)\.amount\)\}/g) || []).length, 3);
  assert.match(info, /font-bold text-slate-900">₱\{Number\(transaction\.loadAmount/);
  assert.match(pos, /Short by ₱/); // Insufficient tender remains an error.
});
