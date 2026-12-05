'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..');
const page = fs.readFileSync(path.join(root, 'Cignal_Frontend/src/pages/admin/AdminAnalytics.jsx'), 'utf8');
const helper = async () => (await import(pathToFileURL(path.join(root, 'Cignal_Frontend/src/utils/revenueContributions.js')).href)).rankRevenueContributions;

test('FD-07: ranked revenue shares use total collected sales for location comparison', async () => {
  const rank = await helper();
  const data = Object.freeze([
    Object.freeze({ location: 'Calaca', revenue: 1250, count: 5 }),
    Object.freeze({ location: 'Balayan', revenue: 2750, count: 11 }),
  ]);
  const result = rank(data, 4000);
  assert.deepEqual(result.map((x) => [x.location, x.share, x.count]), [
    ['Balayan', 68.8, 11], ['Calaca', 31.3, 5],
  ]);
  assert.deepEqual(data.map((x) => x.location), ['Calaca', 'Balayan']);
});

test('FD-07: prepaid plan shares exclude service collections', async () => {
  const rank = await helper();
  const result = rank([{label:'A',revenue:600,count:6}, {label:'B',revenue:400,count:4}], 1000);
  assert.equal(result[0].share, 60);
  assert.equal(result[1].share, 40);
  assert.equal(rank([{label:'No Sales',revenue:0,count:0}], 0)[0].share, null);
  assert.deepEqual(rank([], 100), []);
});

test('FD-07: redundant location bar and duplicate plans bar/table are replaced', () => {
  assert.match(page, /<Section title="Revenue by Location"/);
  assert.match(page, /totalRevenue={k.totalRevenue}/);
  assert.match(page, /<Section title="Top-Selling Prepaid Plans"/);
  assert.match(page, /totalRevenue={k.prepaidRevenue}/);
  assert.doesNotMatch(page, /<HorizontalBars items={data?.salesByLocation/);
  assert.doesNotMatch(page, /<HorizontalBars items={data?.salesByPlan/);
  assert.match(page, /RankedRevenueTable/);
  assert.match(page, /recorded location, not necessarily the physical place/);
});

test('FD-07: genuinely useful trend, hotspot and service-demand charts remain', () => {
  assert.match(page, /<Section title="Collected Sales Trend"/);
  assert.match(page, /<Section title="Location Hotspots"/);
  assert.match(page, /<Section title="Service Demand by Location"/);
  assert.match(page, /<Section title="Sales & Support Trend"/);
});
