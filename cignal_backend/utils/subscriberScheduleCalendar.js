'use strict';

// Read-only monthly indicators. Only a date and status are returned to a subscriber.
// A day labelled "check_times" is NOT a guaranteed appointment or an available slot.
function buildSubscriberCalendarDays({ month, today, dailyCapacity, bookedCounts = {}, blockedDates = [], serviceActive = true }) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid calendar month.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('Invalid current date.');
  const capacity = Number(dailyCapacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10) throw new Error('Invalid daily capacity.');

  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const blocked = new Set(blockedDates);
  const days = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const count = Number(bookedCounts[date] || 0);
    let status = 'check_times';
    if (date < today) status = 'past';
    else if (blocked.has(date)) status = 'blocked';
    else if (!serviceActive) status = 'service_unavailable';
    else if (count >= capacity) status = 'full';
    else if (count > 0 && capacity - count <= 2) status = 'limited';
    days.push({ date, status });
  }
  return days;
}

module.exports = { buildSubscriberCalendarDays };
