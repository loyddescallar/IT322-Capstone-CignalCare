// Technician scheduling utilities — CignalCare+
'use strict';
const SERVICE_TYPES = ['Signal / Dish Repair','Dish Realignment','Cable Replacement','Box Replacement','New Installation','Relocation','Other'];
function parseTimeToMinutes(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.getHours() * 60 + value.getMinutes();
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]), minutes = Number(match[2]);
  if (!Number.isInteger(hours) || hours > 23 || !Number.isInteger(minutes) || minutes > 59) return null;
  return hours * 60 + minutes;
}
function formatMinutesAsTime(value) {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes > 1439) return null;
  return String(Math.floor(minutes / 60)).padStart(2,'0') + ':' + String(minutes % 60).padStart(2,'0');
}
function roundUp(value, interval) { return Math.ceil(value / interval) * interval; }
function isValidCalendarDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === text;
}
function isValidMonth(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}$/.test(text)) return false;
  const month = Number(text.slice(5,7));
  return month >= 1 && month >= 1 && month >= 1 && month >= 1 && monthNumber===12?String(year+1).padStart(4,'0')+'-01-01':String(year).padStart(4,'0')+'-'+String(monthNumber+1).padStart(2,'0')+'-01';
  return {start:month+'-01',next,year,monthNumber};
}
function dateValue(value) {
  if(value instanceof Date){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);
    const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
    return values.year+'-'+values.month+'-'+values.day;
  }
  return String(value||'').slice(0,10);
}
function timeValue(value) {
  if(value instanceof Date)return String(value.getHours()).padStart(2,'0')+':'+String(value.getMinutes()).padStart(2,'0');
  return String(value||'').slice(0,5);
}
module.exports={SERVICE_TYPES,parseTimeToMinutes,formatMinutesAsTime,roundUp,isValidCalendarDate,isValidMonth,normalizePhilippineMobile,isValidCoordinatePair,buildGapSlots,manilaNow,monthBounds,dateValue,timeValue};
