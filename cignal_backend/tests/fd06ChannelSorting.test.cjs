'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const utilityPath = path.join(root, 'Cignal_Frontend/src/utils/channelSorting.js');
const getUtility = async () => (await import(pathToFileURL(utilityPath).href)).sortChannelsByName;

// This tests the actual frontend helper, not a duplicate sorting implementation.
test('FD-06: A-Z sorting is case-insensitive and uses natural numeric order', async () => {
  const sortChannelsByName = await getUtility();
  const channels = [
    { name: 'zulu', category: 'News' },
    { name: 'Channel 10', category: 'News' },
    { name: 'BBC News', category: 'News' },
    { name: 'alpha', category: 'News' },
    { name: 'Channel 2', category: 'News' },
  ];
  assert.deepEqual(sortChannelsByName(channels).map((x) => x.name),
    ['alpha', 'BBC News', 'Channel 2', 'Channel 10', 'zulu']);
});

test('FD-06: sorting does not modify original plan channels or item objects', async () => {
  const sortChannelsByName = await getUtility();
  const first = Object.freeze({ name: 'Zulu', category: 'Sports' });
  const second = Object.freeze({ name: 'Alpha', category: 'Kids' });
  const source = Object.freeze([first, second]);
  const ordered = sortChannelsByName(source);
  assert.deepEqual(ordered.map((x) => x.name), ['Alpha', 'Zulu']);
  assert.deepEqual(source.map((x) => x.name), ['Zulu', 'Alpha']);
  assert.equal(ordered[0], second);
  assert.deepEqual(sortChannelsByName([]), []);
});

test('FD-06: filtering by category retains categories and sorts within each one', async () => {
  const sortChannelsByName = await getUtility();
  const channels = [
    { name: 'Z Sports', category: 'Sports' },
    { name: 'Z News', category: 'News' },
    { name: 'A Sports', category: 'Sports' },
    { name: 'A News', category: 'News' },
  ];
  const sports = sortChannelsByName(channels.filter((ch) => ch.category === 'Sports'));
  const news = sortChannelsByName(channels.filter((ch) => ch.category === 'News'));
  assert.deepEqual(sports.map((x) => x.name), ['A Sports', 'Z Sports']);
  assert.deepEqual(news.map((x) => x.name), ['A News', 'Z News']);
  assert.ok(sports.every((x) => x.category === 'Sports'));
  assert.ok(news.every((x) => x.category === 'News'));
  assert.equal(channels.length, 4);
});

test('FD-06: both subscriber and admin lineup displays use the shared sorter', () => {
  const userPage = fs.readFileSync(path.join(root, 'Cignal_Frontend/src/pages/user/UserDashboard.jsx'), 'utf8');
  const adminPage = fs.readFileSync(path.join(root, 'Cignal_Frontend/src/pages/admin/AdminPlans.jsx'), 'utf8');
  for (const page of [userPage, adminPage]) {
    assert.match(page, /import \{ sortChannelsByName \} from '\.\.\/\.\.\/utils\/channelSorting'/);
  }
  assert.match(userPage, /const filteredChannels = sortChannelsByName\(/);
  assert.match(adminPage, /const modalChannels = sortChannelsByName\(/);
  assert.match(adminPage, /modalChannels\.filter\(\(channel\) => \(channel\.category \|\| 'Others'\) === category\)/);
});
