import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import axiosClient from '../api/axiosClient';

function manilaToday() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftMonth(month, offset) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

const STATUS = {
  check_times: { label: 'Check times', style: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
  limited: { label: 'Limited capacity', style: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100' },
  full: { label: 'Fully booked', style: 'border-gray-200 bg-gray-100 text-gray-400' },
  blocked: { label: 'Blocked', style: 'border-gray-200 bg-gray-100 text-gray-400' },
  past: { label: 'Past date', style: 'border-gray-100 bg-gray-50 text-gray-300' },
  service_unavailable: { label: 'Service unavailable', style: 'border-gray-200 bg-gray-100 text-gray-400' },
};

export default function SubscriberAvailabilityCalendar({ selectedDate, serviceType, onSelectDate }) {
  const [month, setMonth] = useState(() => selectedDate?.slice(0, 7) || manilaToday().slice(0, 7));
  const [calendar, setCalendar] = useState({ days: [], loading: true, error: '' });
  const today = manilaToday();
  const currentMonth = today.slice(0, 7);

  useEffect(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(selectedDate || '')) setMonth(selectedDate.slice(0, 7));
  }, [selectedDate]);

  useEffect(() => {
    let active = true;
    setCalendar({ days: [], loading: true, error: '' });
    axiosClient.get('/technicians/schedule/subscriber-calendar', {
      params: { month, service_type: serviceType },
    }).then(({ data }) => {
      if (active) setCalendar({ days: Array.isArray(data?.days) ? data.days : [], loading: false, error: '' });
    }).catch(() => {
      if (active) setCalendar({ days: [], loading: false, error: 'Unable to load date availability. You can still enter a preferred date and ask the team to confirm.' });
    });
    return () => { active = false; };
  }, [month, serviceType]);

  const { padding, dates, monthLabel } = useMemo(() => {
    const [year, number] = month.split('-').map(Number);
    const first = new Date(Date.UTC(year, number - 1, 1));
    const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
    return {
      padding: first.getUTCDay(),
      dates: Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`),
      monthLabel: new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first),
    };
  }, [month]);
  const byDate = new Map(calendar.days.map((item) => [item.date, item.status]));

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4" aria-label="Subscriber date availability calendar">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><CalendarDays size={16} className="text-blue-700"/><h3 className="text-xs font-bold text-slate-800">Date availability — {monthLabel}</h3></div>
        <div className="flex gap-1">
          <button type="button" aria-label="Previous month" disabled={month <= currentMonth} onClick={() => setMonth((prev) => shiftMonth(prev, -1))} className="rounded-md border border-slate-200 p-1.5 disabled:opacity-30"><ChevronLeft size={16}/></button>
          <button type="button" aria-label="Next month" onClick={() => setMonth((prev) => shiftMonth(prev, 1))} className="rounded-md border border-slate-200 p-1.5"><ChevronRight size={16}/></button>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-slate-500">A selectable date does not guarantee a time slot. Exact travel, service duration, and administrator confirmation still apply.</p>
      {calendar.error && <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">{calendar.error}</p>}
      {calendar.loading && <p role="status" className="mt-2 text-[11px] text-slate-500">Loading date indicators…</p>}
      <div className="mt-3 grid grid-cols-7 gap-1" role="group" aria-label="Dates">
        {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day) => <span key={day} className="py-1 text-center text-[10px] font-semibold text-slate-500">{day}</span>)}
        {Array.from({ length: padding }, (_, index) => <span key={`padding-${index}`} aria-hidden="true" />)}
        {dates.map((date) => {
          const status = byDate.get(date);
          const description = STATUS[status] || { label: 'Not verified', style: 'border-gray-200 bg-gray-50 text-gray-400' };
          const selectable = !calendar.loading && !calendar.error && (status === 'check_times' || status === 'limited');
          return <button key={date} type="button" disabled={!selectable} aria-label={`${date}: ${description.label}`} aria-pressed={selectedDate === date} title={`${date} — ${description.label}`} onClick={() => onSelectDate(date)} className={`min-h-10 rounded-lg border p-1 text-xs font-bold transition ${description.style} ${selectedDate === date ? 'ring-2 ring-blue-600 ring-offset-1' : ''} disabled:cursor-not-allowed`}>
            {Number(date.slice(-2))}
          </button>;
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-600">
        <span>🟢 Check times</span><span>🟠 Limited</span><span>⚪ Full / blocked</span>
      </div>
    </div>
  );
}
