// Appointment windows share the daily cap. Exact internal service times remain in the existing schema.
const WINDOWS = Object.freeze([
  Object.freeze({id:'morning', title:'Morning', start:420, end:660, anchor:'07:00', label:'7:00 AM – 11:00 AM'}),
  Object.freeze({id:'afternoon', title:'Afternoon', start:720, end:1080, anchor:'12:00', label:'12:00 PM – 6:00 PM'}),
]);
function minutes(value) {
  const match = /^(?:([01]\d|2[0-3])):([0-5]\d)(?::[0-5]\d)?$/.exec(String(value || ''));
  return match ? Number(match[1])*60+Number(match[2]) : null;
}
function formatAppointmentTime(value) {
  const n=minutes(value); if(n===null)return '';
  const h=Math.floor(n/60); return `${h%12||12}:${String(n%60).padStart(2,'0')} ${h>=12?'PM':'AM'}`;
}
function getWindow(id) { return WINDOWS.find(w=>w.id===id)||null; }
function windowForTime(value) {
  const n=minutes(value); return n===null?null:WINDOWS.find(w=>n>=w.start&&n<w.end)||null;
}
function windowForService(value,duration) {
  const n=minutes(value), d=Number(duration), w=windowForTime(value);
  return w&&Number.isInteger(d)&&d>0&&n+d<=w.end?w:null;
}
function slotsForWindow(slots,id,duration) {
  return [...new Set(Array.isArray(slots)?slots:[])].filter(s=>windowForService(s,duration)?.id===id).sort((a,b)=>minutes(a)-minutes(b));
}
function preferredWindowText(value) {
  const w=windowForTime(value); return w?`${w.title} (${w.label})`:formatAppointmentTime(value);
}
function confirmedWindowText(start,end) {
  const a=String(start||''), b=String(end||'');
  const first=minutes(a.slice(11,16)), last=minutes(b.slice(11,16));
  const w=a.slice(0,10)===b.slice(0,10)&&first!==null&&last!==null?windowForService(a.slice(11,16),last-first):null;
  // Older appointments crossing a window boundary keep their actual recorded time.
  return w?`${w.title} (${w.label})`:formatAppointmentTime(a.slice(11,16));
}
function preferredRecordText(value) {
  const w=windowForTime(value);
  if(!w)return formatAppointmentTime(value);
  // New requests use window start as the internal preference anchor; earlier
  // exact preferences remain in the database and are not rewritten.
  return `${w.title} (${w.label})${String(value||'').slice(0,5)===w.anchor?'':` · Recorded preference: ${formatAppointmentTime(value)}`}`;
}

module.exports = { WINDOWS, minutes, formatAppointmentTime, getWindow, windowForTime, windowForService, slotsForWindow, preferredWindowText, confirmedWindowText, preferredRecordText };
