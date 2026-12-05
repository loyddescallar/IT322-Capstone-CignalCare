'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getDefenseFaqReply } = require('../services/chatbotDefenseFaq');
const ctrl = fs.readFileSync(path.join(__dirname, '../controllers/chatbotController.js'), 'utf8');

test('FD-12 CCA answer distinguishes receiver identifier from removable smart-card identifier', () => {
  const faq = getDefenseFaqReply('What is a CCA number? Is it the same as a smart card number?');
  assert.equal(faq.key, 'cca');
  assert.match(faq.reply, /not the same identifier/i);
  assert.match(faq.reply, /bottom of a compatible Cignal set-top box/i);
  assert.match(faq.reply, /back of the card/i);
});
test('FD-12 prepaid request explains signal check, payment verification and safe fallbacks', () => {
  const faq = getDefenseFaqReply('How do I submit a prepaid load request?');
  assert.equal(faq.key, 'load');
  assert.match(faq.reply, /screen check first/i);
  assert.match(faq.reply, /Load History/i);
  assert.match(faq.reply, /does \*\*not\*\* prove payment confirmation/i);
});
test('FD-12 technician guidance explains calendar and administrator confirmation', () => {
  const faq = getDefenseFaqReply('How do I request a technician and choose an available appointment?');
  assert.equal(faq.key, 'technician');
  assert.match(faq.reply, /availability calendar/i);
  assert.match(faq.reply, /not a confirmed booking/i);
  assert.match(faq.reply, /travel allowance/i);
});
test('FD-12 outage guidance does not infer network-wide outages', () => {
  const faq = getDefenseFaqReply('Can you confirm whether there is a Cignal-wide outage?');
  assert.equal(faq.key, 'outage');
  assert.match(faq.reply, /cannot confirm a Cignal-wide outage/i);
  assert.match(faq.reply, /Administrator must review/i);
});
test('FD-12 does not override private status requests or unrelated discussion', () => {
  for (const q of ['What is my technician request status?', 'How do I check my payment status?', 'Hello', 'My ticket status', '']) {
    assert.equal(getDefenseFaqReply(q), null, q);
  }
});
test('FD-12 FAQ bypass occurs only after quota guard and never handles quota denial', () => {
  assert.match(ctrl, /getDefenseFaqReply.*require\('\.\.\/services\/chatbotDefenseFaq'\)/);
  const section = ctrl.slice(ctrl.indexOf('async function sendChatbotMessage'), ctrl.indexOf('async function prepareSupportDraft'));
  const quota = section.indexOf("req.aiAccess?.reason !== 'quota'");
  const guard = section.indexOf('getDefenseFaqReply(message)');
  assert.ok(quota !== -1 && guard > quota);
  assert.match(section, /source: 'built-in-support'/);
  assert.match(section, /if \(req\.aiAccess\?\.reason === 'quota'\)/);
});
