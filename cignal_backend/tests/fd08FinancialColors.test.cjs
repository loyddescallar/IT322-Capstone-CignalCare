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

test('FD-08: analytics revenue chart, revenue bars, and sales icons use blue', () => {
  const page = read('Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx');
  assert.match(page, /dataKey="sales" name="Sales Revenue" stroke="#2563eb" fill="#dbeafe"/);
  assert.match(page, /items=\{data\?\.salesByLocation \|\| \[\]\}.*valueKey="revenue" format=\{peso\} tone="#2563eb"/);
  assert.match(page, /items=\{data\?\.salesByPlan \|\| \[\]\}.*valueKey="revenue" format=\{peso\} tone="#2563eb"/);
  assert.equal((page.match(/label="Collected Sales"[^\n]+tone="blue"/g) || []).length, 2);
});

test('FD-08: critical incidents and error colors remain red', () => {
  const tx = read('Cignal_Frontend/src/pages/admin/AdminTransactions.jsx');
  const analytics = read('Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx');
  assert.match(tx, /border-red-200 bg-red-50 p-3 text-xs text-red-700/);
  assert.match(analytics, /Active service incidents/);
  assert.match(analytics, /Confirmed incidents should be reviewed/);
});
