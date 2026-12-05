'use strict';
// FD-12: verified, read-only guidance for four previously evaluated subscriber questions.
// This module does not inspect personal records, write data, place bookings or confirm payments.
function getDefenseFaqReply(message = '') {
  const text = String(message || '').trim();
  if (!text || text.length > 1000) return null;
  // Individual status requests must go through account-scoped lookups instead.
  if (/(?:\bmy\b|\bmine\b|\baking\b|\bko\b).{0,50}\b(?:status|payment|ticket|request\s*#|appointment\s*#)\b/i.test(text) ||
      /\b(?:status|payment|ticket)\b.{0,50}\b(?:mine|my|akin|ko)\b/i.test(text)) return null;

  const cca = /\bcca\b/i.test(text) &&
    /(?:what\s+is|what(?:'s| is)\s+the|same\s+as|difference|smart\s*card|where\s+(?:can\s+i\s+)?find|how\s+(?:do\s+i\s+)?find|ano\s+(?:ang|yung)|paano\s+hanapin)/i.test(text);
  if (cca) return {
    key: 'cca',
    reply: '**CCA and Smart Card numbers are not the same identifier.** A CCA number is found on the bottom of a compatible Cignal set-top box. On a model that uses a removable Smart Card, its number appears on the back of the card. Some receivers also show the applicable identifier under **Menu/Settings → Diagnostics**. Use the number indicated for your receiver on the CignalCare+ CCA Inquiry page. Do not share passwords or verification codes. For identification guidance, see Cignal TV’s official Account Inquiry instructions.',
    quickReplies: ['Open CCA Inquiry', 'How do I request a prepaid load?'],
    actions: [{ label: 'Open CCA Inquiry', path: '/user/retrieve-info', color: 'blue' }],
  };

  const loading = /\b(?:load|reload|prepaid)\b/i.test(text) &&
    /(?:how\s+(?:do|can)\s+i|how\s+to|steps?|paano|process|procedure|submit|request)/i.test(text) &&
    !/\b(?:status|latest|track|history)\b/i.test(text);
  if (loading) return {
    key: 'load',
    reply: 'To submit a **prepaid load request** in CignalCare+: **(1)** Open **Load Request** and complete the TV/signal screen check first. If your screen shows *No Signal*, a smart-card problem, or another equipment issue, use Troubleshooting or request technical help instead of assuming a reload will fix it. **(2)** If eligible, choose an available prepaid plan and review the subscriber details and amount. **(3)** Choose the offered PayMongo checkout or supported manual payment-proof method, then review and submit. **(4)** Check **Load History** for the actual recorded payment and load status. A successful redirect from checkout alone does **not** prove payment confirmation; the system must receive the verified payment result or administrator review.',
    quickReplies: ['Open Load Request', 'View Load History'],
    actions: [{ label: 'Open Load Request', path: '/user/load-request', color: 'emerald' }, { label: 'View Load History', path: '/user/load-history', color: 'slate' }],
  };

  const tech = /\b(?:technician|appointment|service\s+visit)\b/i.test(text) &&
    /(?:how\s+(?:do|can)\s+i|how\s+to|paano|steps?|request|schedule|book|available|calendar|choose\s+(?:an?\s+)?(?:date|time))/i.test(text) &&
    !/\b(?:status|latest|track|history)\b/i.test(text);
  if (tech) return {
    key: 'technician',
    reply: 'To request a technician in CignalCare+: open **Request Technician**, choose the service type, describe the issue, and enter your contact information and service address. Use the **subscriber availability calendar** to choose a preferred date. You can check suggested time slots after providing the date, service type and address, then choose a suggested time or enter a preferred time for review. Submit the request. **A preferred date or suggested slot is not a confirmed booking**: the Administrator reviews daily capacity, service duration, travel allowance and availability before confirming a schedule. Service scheduling hours are **7:00 AM–6:00 PM**.',
    quickReplies: ['Request Technician', 'Open My Tickets'],
    actions: [{ label: 'Request Technician', path: '/user/technician-request', color: 'slate' }],
  };

  const outage = /\b(?:outage|network.wide|cignal.wide|service\s+interruption)\b/i.test(text) &&
    /(?:confirm|verify|is\s+there|are\s+there|there\s+is|can\s+you|could\s+you|official|may\s+outage|meron\s+bang|ano)/i.test(text);
  if (outage) return {
    key: 'outage',
    reply: '**I cannot confirm a Cignal-wide outage from CignalCare+ ticket patterns alone.** Repeated complaints in one area may indicate a possible local common issue, but they do not establish an official network-wide outage. An Administrator must review and confirm any local advisory. For provider-wide status, consult Cignal TV’s official support channels. If you have a signal problem, use **Troubleshooting** or file a ticket for review.',
    quickReplies: ['Open Troubleshooting', 'File a Ticket'],
    actions: [{ label: 'Open Troubleshooting', path: '/troubleshoot', color: 'blue' }, { label: 'File a Ticket', path: '/user/report-problem', color: 'red' }],
  };
  return null;
}
module.exports = { getDefenseFaqReply };
