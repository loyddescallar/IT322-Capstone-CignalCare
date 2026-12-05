import { useEffect, useMemo, useState } from 'react';
import { formatAppointmentTime } from '../../utils/appointmentWindows.mjs';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Save, ShieldCheck, Trash2, Ban } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import LocationPinPicker from '../../components/LocationPinPicker';

const SERVICE_TYPES = [
  'Signal / Dish Repair', 'Dish Realignment', 'Cable Replacement',
  'Box Replacement', 'New Installation', 'Relocation', 'Other',
];
const DEFAULT_DURATIONS = {
  'Signal / Dish Repair': 90, 'Dish Realignment': 60, 'Cable Replacement': 60,
  'Box Replacement': 45, 'New Installation': 120, Relocation: 120, Other: 60,
};
const todayMonth = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit',
}).format(new Date());
const todayDate = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const dateLabel = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', {
  month: 'long', day: 'numeric', year: 'numeric',
}) : '';

function blankSettings() {
  return {
    opening_time: '07:00', closing_time: '18:00', slot_interval_minutes: 30,
    travel_buffer_minutes: 15, daily_capacity: 8,
    office_address: 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines',
    office_latitude: '', office_longitude: '', routing_provider: 'osrm',
  };
}

export default function AdminTechnicianSchedule() {
  const [month, setMonth] = useState(todayMonth());
  const [selectedDate, setSelectedDate] = useState(todayDate());
  const [settings, setSettings] = useState(blankSettings());
  const [showDispatchMap, setShowDispatchMap] = useState(false);
  const [durations, setDurations] = useState(DEFAULT_DURATIONS);
  const [appointments, setAppointments] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [blockDate, setBlockDate] = useState(todayDate());
  const [blockReason, setBlockReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [settingsResponse, calendarResponse] = await Promise.all([
        axiosClient.get('/technicians/schedule/settings'),
        axiosClient.get('/technicians/schedule/calendar', { params: { month } }),
      ]);
      const nextSettings = settingsResponse.data?.settings || {};
      setSettings({
        ...blankSettings(), ...nextSettings,
        opening_time: String(nextSettings.opening_time || '07:00').slice(0, 5),
        closing_time: String(nextSettings.closing_time || '18:00').slice(0, 5),
        office_latitude: nextSettings.office_latitude ?? '',
        office_longitude: nextSettings.office_longitude ?? '',
      });
      setDurations(settingsResponse.data?.durations || DEFAULT_DURATIONS);
      setAppointments(calendarResponse.data?.appointments || []);
      setBlocks(calendarResponse.data?.blocks || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load technician schedule. Confirm that the scheduling migration has been applied.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [month]);

  const monthParts = month.split('-').map(Number);
  const year = monthParts[0];
  const monthNumber = monthParts[1];
  const monthTitle = new Date(year, monthNumber - 1, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const appointmentMap = useMemo(() => {
    const map = {};
    appointments.forEach((item) => {
      const date = String(item.scheduled_start_local || '').slice(0, 10);
      if (!date) return;
      map[date] = [...(map[date] || []), item];
    });
    return map;
  }, [appointments]);
  const blockMap = useMemo(() => Object.fromEntries(blocks.map((item) => [String(item.blocked_date).slice(0, 10), item])), [blocks]);
  const selectedAppointments = appointmentMap[selectedDate] || [];
  const selectedBlock = blockMap[selectedDate];

  const changeMonth = (amount) => {
    const date = new Date(year, monthNumber - 1 + amount, 1);
    setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
  };
  const clockOptions = (current) => [...new Set([...Array.from({length:288}, (_,i)=>`${String(Math.floor(i/12)).padStart(2,'0')}:${String((i%12)*5).padStart(2,'0')}`), String(current||'').slice(0,5)])].filter(Boolean).sort();
  const updateSetting = (event) => setSettings((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  const saveSettings = async (event) => {
    event.preventDefault();
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const response = await axiosClient.put('/technicians/schedule/settings', {
        ...settings,
        slot_interval_minutes: Number(settings.slot_interval_minutes),
        travel_buffer_minutes: Number(settings.travel_buffer_minutes),
        daily_capacity: Number(settings.daily_capacity),
        office_latitude: settings.office_latitude === '' ? null : Number(settings.office_latitude),
        office_longitude: settings.office_longitude === '' ? null : Number(settings.office_longitude),
        durations: SERVICE_TYPES.map((service_type) => ({
          service_type,
          duration_minutes: Number(durations[service_type] || DEFAULT_DURATIONS[service_type]),
          is_active: true,
        })),
      });
      setSettings((previous) => ({ ...previous, ...(response.data?.settings || {}) }));
      setNotice('Schedule settings saved successfully.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save schedule settings.');
    } finally {
      setSaving(false);
    }
  };

  const addBlock = async (event) => {
    event.preventDefault();
    setBlocking(true);
    setNotice('');
    setError('');
    try {
      await axiosClient.post('/technicians/schedule/blocks', { date: blockDate, reason: blockReason });
      setBlockReason('');
      setSelectedDate(blockDate);
      setNotice('Date blocked. Subscribers will no longer see available slots for that date.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to block that date.');
    } finally {
      setBlocking(false);
    }
  };

  const removeBlock = async (id) => {
    try {
      await axiosClient.delete(`/technicians/schedule/blocks/${id}`);
      setNotice('Blocked date removed.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to remove blocked date.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="text-lg font-bold text-gray-800">Technician Schedule</h2><p className="mt-1 text-xs text-gray-500">Confirmed field appointments, operating hours, service durations, and unavailable dates.</p></div>
        <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700"><Clock size={14} className="mr-1 inline"/> {formatAppointmentTime(settings.opening_time)} – {formatAppointmentTime(settings.closing_time)} · {settings.daily_capacity} appointments/day</div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,.7fr)]">
        <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h3 className="text-sm font-bold text-gray-800">Monthly Calendar</h3><p className="mt-0.5 text-xs text-gray-500">Select a day to view confirmed appointments.</p></div>
            <div className="flex items-center gap-2"><button type="button" onClick={() => changeMonth(-1)} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50" aria-label="Previous month"><ChevronLeft size={16}/></button><span className="min-w-28 text-center text-sm font-semibold text-gray-700">{monthTitle}</span><button type="button" onClick={() => changeMonth(1)} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50" aria-label="Next month"><ChevronRight size={16}/></button></div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wide text-gray-400">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day) => <div key={day} className="py-2">{day}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }, (_, index) => <div key={`empty-${index}`} className="min-h-20 rounded-xl bg-gray-50/60"/>)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const date = `${month}-${String(day).padStart(2, '0')}`;
              const count = appointmentMap[date]?.length || 0;
              const blocked = blockMap[date];
              const active = selectedDate === date;
              return <button key={date} type="button" onClick={() => setSelectedDate(date)} className={`min-h-20 rounded-xl border p-2 text-left transition ${active ? 'border-[#cc0000] bg-red-50 ring-1 ring-red-100' : blocked ? 'border-amber-200 bg-amber-50 hover:bg-amber-100' : 'border-gray-100 bg-white hover:border-gray-300 hover:bg-gray-50'}`}>
                <span className={`text-xs font-semibold ${active ? 'text-[#cc0000]' : 'text-gray-700'}`}>{day}</span>
                {blocked && <span className="mt-2 block truncate text-[9px] font-semibold text-amber-700">Blocked</span>}
                {count > 0 && <span className="mt-2 inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[9px] font-bold text-blue-700">{count} job{count === 1 ? '' : 's'}</span>}
              </button>;
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-[10px] text-gray-500"><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-blue-500"/> Confirmed appointments</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400"/> Blocked date</span></div>
        </section>

        <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center gap-2"><CalendarDays size={17} className="text-[#cc0000]"/><div><h3 className="text-sm font-bold text-gray-800">{dateLabel(selectedDate)}</h3><p className="text-xs text-gray-500">{selectedAppointments.length} scheduled/completed appointment(s)</p></div></div>
          {selectedBlock && <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><div className="flex gap-2"><Ban size={15} className="mt-0.5 text-amber-700"/><div><p className="text-xs font-bold text-amber-800">Unavailable date</p><p className="mt-1 text-xs text-amber-700">{selectedBlock.reason}</p></div></div><button type="button" onClick={() => removeBlock(selectedBlock.id)} className="rounded-lg p-1 text-amber-700 hover:bg-amber-100" title="Remove block"><Trash2 size={14}/></button></div>}
          {loading ? <p className="py-8 text-center text-xs text-gray-400">Loading appointments…</p> : selectedAppointments.length === 0 ? <p className="rounded-xl bg-gray-50 px-3 py-8 text-center text-xs text-gray-400">No confirmed appointments for this date.</p> : <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {selectedAppointments.map((item) => <div key={item.id} className="rounded-xl border border-gray-100 p-3"><div className="flex items-start justify-between gap-2"><p className="text-xs font-bold text-gray-800">{formatAppointmentTime(String(item.scheduled_start_local || '').slice(11,16))} – {formatAppointmentTime(String(item.scheduled_end_local || '').slice(11,16))}</p><span className="rounded-full bg-blue-50 px-2 py-0.5 text-[9px] font-bold text-blue-700">{item.status === 'Completed' ? 'Completed' : 'Scheduled'}</span></div><p className="mt-1 text-xs font-semibold text-gray-700">{item.contactName || item.accountNumber || `Request #${item.id}`}</p><p className="mt-0.5 text-[10px] text-gray-500">{item.service_type || 'Technician service'} · {item.technician_name || 'Technician not assigned'}</p><p className="mt-1 flex items-start gap-1 text-[10px] text-gray-500"><MapPin size={11} className="mt-0.5 shrink-0"/>{item.service_address || item.location || 'Address not available'}</p>{item.route_provider === 'partial_osrm' && <p className="mt-2 text-[10px] text-amber-700">Partial route estimate — provisional allowance and manual review were required.</p>}{item.route_provider === 'buffer_only' && <p className="mt-2 text-[10px] text-amber-700">Route estimate unavailable — provisional allowance and manual review were required.</p>}{item.latitude != null && item.longitude != null && <a className="mt-2 inline-block text-[10px] font-semibold text-blue-700 hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer">Open service pin</a>}</div>)}
          </div>}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <form onSubmit={saveSettings} onInvalid={event => { const panel = event.target.closest?.('details'); if (panel) panel.open = true; }} className="space-y-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-[#cc0000]"/><div><h3 className="text-sm font-bold text-gray-800">Scheduling Rules</h3><p className="text-xs text-gray-500">Daily capacity is shared across Morning (7 AM–11 AM) and Afternoon (12 PM–6 PM). The service must fit one window; 11 AM–12 PM is unavailable for service.</p></div></div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-gray-600">Opening time<select name="opening_time" value={String(settings.opening_time).slice(0,5)} onChange={updateSetting} required className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm">{clockOptions(settings.opening_time).map(t=><option key={t} value={t}>{formatAppointmentTime(t)}</option>)}</select></label>
            <label className="text-xs font-medium text-gray-600">Closing time<select name="closing_time" value={String(settings.closing_time).slice(0,5)} onChange={updateSetting} required className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm">{clockOptions(settings.closing_time).map(t=><option key={t} value={t}>{formatAppointmentTime(t)}</option>)}</select></label>
            <label className="col-span-2 text-xs font-medium text-gray-600">Daily appointment capacity (1–10)<input name="daily_capacity" type="number" min="1" max="10" value={settings.daily_capacity} onChange={updateSetting} required className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label>
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800"><p className="font-bold">Automatic travel allowance</p><p className="mt-1">{settings.office_latitude!==''&&settings.office_longitude!==''?'Dispatch coordinates saved.':'One-time setup: save the dispatch map coordinates in Advanced settings. Demo routes require dispatch and subscriber location pins.'}</p><p className="mt-1">{settings.routing_provider === 'osrm' ? 'Road travel estimates when available' : 'Buffer-only mode — manual route review required'} · {settings.travel_buffer_minutes} min scheduling buffer. Service durations and travel checks are calculated automatically.</p></div>
          <details className="rounded-xl border border-gray-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-gray-700">Advanced settings</summary>
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-gray-600">Slot interval (minutes)<input name="slot_interval_minutes" type="number" min="5" max="120" step="5" value={settings.slot_interval_minutes} onChange={updateSetting} required className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label>
            <label className="text-xs font-medium text-gray-600">Travel buffer (minutes)<input name="travel_buffer_minutes" type="number" min="0" max="180" value={settings.travel_buffer_minutes} onChange={updateSetting} required className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label>
              </div>
          <label className="block text-xs font-medium text-gray-600">Dispatch / office address<input name="office_address" value={settings.office_address} onChange={updateSetting} required maxLength="500" className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label>
          <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium text-gray-600">Office latitude (optional)<input name="office_latitude" type="number" step="any" value={settings.office_latitude} onChange={updateSetting} className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label><label className="text-xs font-medium text-gray-600">Office longitude (optional)<input name="office_longitude" type="number" step="any" value={settings.office_longitude} onChange={updateSetting} className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label></div>
          <button type="button" onClick={()=>setShowDispatchMap(v=>!v)} className="text-xs font-semibold text-blue-700 underline">{showDispatchMap?'Hide dispatch map':'Set dispatch location on map'}</button>
          {showDispatchMap&&<LocationPinPicker value={settings.office_latitude!==''&&settings.office_longitude!==''&&settings.office_latitude!=null&&settings.office_longitude!=null?{latitude:Number(settings.office_latitude),longitude:Number(settings.office_longitude)}:null} onChange={pin=>setSettings(p=>({...p,office_latitude:pin?.latitude??'',office_longitude:pin?.longitude??''}))}/>}
          <label className="block text-xs font-medium text-gray-600">Routing mode<select name="routing_provider" value={settings.routing_provider} onChange={updateSetting} className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"><option value="osrm">OSRM route estimates (when available)</option><option value="buffer_only">Travel buffer only</option></select></label>
          <div className="border-t border-gray-100 pt-4"><h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-600">Service durations</h4><div className="grid gap-3 sm:grid-cols-2">{SERVICE_TYPES.map((service) => <label key={service} className="text-xs text-gray-600">{service}<div className="mt-1 flex items-center gap-2"><input type="number" min="15" max="480" step="5" value={durations[service] || DEFAULT_DURATIONS[service]} onChange={(event) => setDurations((previous) => ({ ...previous, [service]: event.target.value }))} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"/><span className="text-[10px] text-gray-400">min</span></div></label>)}</div></div>
            </div>
          </details>
          <button type="submit" disabled={saving || loading} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#cc0000] px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"><Save size={15}/>{saving ? 'Saving…' : 'Save Scheduling Rules'}</button>
        </form>

        <div className="space-y-4">
          <form onSubmit={addBlock} className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-2"><Ban size={17} className="text-amber-600"/><div><h3 className="text-sm font-bold text-gray-800">Block an Unavailable Date</h3><p className="text-xs text-gray-500">Prevent new appointments on holidays, events, or unavailable days.</p></div></div>
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium text-gray-600">Date<input type="date" min={todayDate()} value={blockDate} onChange={(event) => setBlockDate(event.target.value)} required className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label><label className="text-xs font-medium text-gray-600">Reason<input value={blockReason} onChange={(event) => setBlockReason(event.target.value)} minLength={3} maxLength={240} required placeholder="Holiday / company event" className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"/></label></div>
            <button type="submit" disabled={blocking} className="w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60">{blocking ? 'Blocking…' : 'Block Date'}</button>
          </form>
          <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5"><h3 className="text-sm font-bold text-gray-800">Blocked dates this month</h3>{blocks.length === 0 ? <p className="mt-3 rounded-xl bg-gray-50 p-4 text-center text-xs text-gray-400">No blocked dates this month.</p> : <div className="mt-3 space-y-2">{blocks.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 p-3"><div><p className="text-xs font-semibold text-gray-700">{dateLabel(String(item.blocked_date).slice(0,10))}</p><p className="mt-0.5 text-[10px] text-gray-500">{item.reason}</p></div><button type="button" onClick={() => removeBlock(item.id)} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label="Remove blocked date"><Trash2 size={14}/></button></div>)}</div>}</section>
        </div>
      </div>
    </div>
  );
}
