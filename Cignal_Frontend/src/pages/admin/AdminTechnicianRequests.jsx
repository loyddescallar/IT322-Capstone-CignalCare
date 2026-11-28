import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Wrench, Calendar, Phone, MapPin, Image, ExternalLink, CalendarDays, ListChecks } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import customerApi from '../../api/customerApi';
import { matchesAdminLocation, technicianLocationKpis } from '../../utils/adminKpiLocation';
import AdminTechnicianSchedule from './AdminTechnicianSchedule';
import { hasRecordedTechnicianAppointment, hasUnrecordedTechnicianAppointment } from '../../utils/technicianAppointmentDisplay';

const STATUSES=['Submitted','Under Review','Scheduled','Completed','Cancelled'];
const LOCATIONS=['Balayan','Calaca','Lian','Calatagan','Nasugbu','Lemery','Tuy'];
const sCfg={Submitted:{badge:'bg-red-100 text-red-700',dot:'bg-red-500'},'Under Review':{badge:'bg-amber-100 text-amber-700',dot:'bg-amber-400'},Scheduled:{badge:'bg-blue-100 text-blue-700',dot:'bg-blue-500'},Completed:{badge:'bg-green-100 text-green-700',dot:'bg-green-500'},Cancelled:{badge:'bg-slate-100 text-slate-600',dot:'bg-slate-400'}};

function sourceLabel(source) {
  if (source === 'load_request_signal_check') return 'Load Request Signal Check';
  return source || 'Manual Request';
}

function dateInputValue(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function timeInputValue(value) {
  if (!value) return '';
  return String(value).slice(0, 5);
}

export default function AdminTechnicianRequests() {
  const navigate=useNavigate();
  const [requests,setRequests]=useState([]); const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState(''); const [kpiFilter,setKpiFilter]=useState('Total'); const [locF,setLocF]=useState('All');
  const [selected,setSelected]=useState(null); const [techName,setTechName]=useState(''); const [adminNote,setAdminNote]=useState(''); const [newStatus,setNewStatus]=useState(''); const [saving,setSaving]=useState(false);
  const [photoModal,setPhotoModal]=useState(null);
  const [activeTab,setActiveTab]=useState('requests');
  const [scheduleDate,setScheduleDate]=useState('');
  const [scheduleTime,setScheduleTime]=useState('');
  const [overrideReason,setOverrideReason]=useState('');
  const [saveError,setSaveError]=useState('');
  const [scheduleSlots,setScheduleSlots]=useState([]);
  const [slotLoading,setSlotLoading]=useState(false);
  const [slotMessage,setSlotMessage]=useState('');
  const [slotError,setSlotError]=useState('');
  const [loadError,setLoadError]=useState('');

  const load=async()=>{ setLoading(true); try{const r=await axiosClient.get('/technicians/requests/admin'); setRequests(r.data?.requests||[]);setLoadError('');}catch(e){console.error(e);setLoadError(e.response?.data?.error||'Unable to load technician requests.');}finally{setLoading(false);} };
  useEffect(()=>{load();},[]);

  const filtered=useMemo(()=>{ const q=search.toLowerCase(); return requests.filter(r => kpiFilter === 'Total' ||
    (kpiFilter === 'From Load Check' ? r.source === 'load_request_signal_check' :
      (kpiFilter === 'Submitted' ? ['Submitted','Pending'].includes(r.status) : r.status === kpiFilter)))
    .filter(r=>matchesAdminLocation(r.location,locF)).filter(r=>[
    r.issueDescription,
    r.accountNumber,
    r.contactName,
    r.source,
    r.screen_issue,
  ].join(' ').toLowerCase().includes(q)); },[requests,search,kpiFilter,locF]);
  const locationKpis=useMemo(()=>technicianLocationKpis(requests, locF),[requests,locF]);
  const kpis=[
    {label:'Total',value:locationKpis.Total,dot:'bg-slate-400',color:'text-slate-800'},
    {label:'Submitted',value:locationKpis.Submitted,dot:'bg-red-500',color:'text-red-600'},
    {label:'Under Review',value:locationKpis['Under Review'],dot:'bg-amber-400',color:'text-amber-600'},
    {label:'Scheduled',value:locationKpis.Scheduled,dot:'bg-blue-500',color:'text-blue-600'},
    {label:'Completed',value:locationKpis.Completed,dot:'bg-green-500',color:'text-green-600'},
    {label:'Cancelled',value:locationKpis.Cancelled,dot:'bg-slate-500',color:'text-slate-600'},
    {label:'From Load Check',value:locationKpis['From Load Check'],dot:'bg-purple-500',color:'text-purple-600'},
  ];
  const openModal=r=>{setSelected(r);setNewStatus(r.status === 'Pending' ? 'Submitted' : r.status);setTechName(r.technician_name||'');setAdminNote(r.admin_note||'');setScheduleDate(dateInputValue(r.preferred_date_local || r.preferred_date));setScheduleTime(timeInputValue(r.preferred_time));setOverrideReason(r.schedule_override_reason||'');setSaveError('');setScheduleSlots([]);setSlotMessage('');setSlotError('');};
  const handleSave=async()=>{
    if(!selected)return;
    setSaving(true);setSaveError('');
    try{
      if(newStatus==='Scheduled'){
        if(!scheduleDate||!scheduleTime){setSaveError('Choose the confirmed appointment date and time.');setSaving(false);return;}
        await axiosClient.post('/technicians/requests/admin/'+selected.id+'/schedule',{date:scheduleDate,time:scheduleTime,technician_name:techName||null,override_reason:overrideReason||null,admin_note:adminNote||null,reschedule:selected.status==='Scheduled'});
      }else{
        await axiosClient.patch('/technicians/requests/admin/'+selected.id,{status:newStatus,technician_name:techName||null,admin_note:adminNote||null});
      }
      await load();
      setSelected(null);
    }catch(e){console.error(e);setSaveError(e.response?.data?.error||'Unable to save technician request.');}
    finally{setSaving(false);}
  };
  const navigateToCustomer=async(accountNumber)=>{ try{const r=await customerApi.getCustomerLookup(accountNumber); if(r.data?.user?.id)navigate('/admin/customers/'+r.data.user.id);}catch(e){console.error(e);} };
  const loadSuggestedSlots=async()=>{
    if(!selected||!scheduleDate){setSlotError('Choose an appointment date first.');return;}
    setSlotLoading(true);setSlotError('');setSlotMessage('');
    try{
      const inferred=String(selected.issueDescription||'').match(/^\[([^\]]+)\]/)?.[1]||'Other';
      const params={date:scheduleDate,service_type:selected.service_type||inferred,address:selected.service_address||selected.subscriber_address||'',exclude_request_id:selected.id};
      if(selected.latitude!=null&&selected.longitude!=null){params.latitude=selected.latitude;params.longitude=selected.longitude;}
      const response=await axiosClient.get('/technicians/availability',{params});
      const slots=response.data?.slots||[];setScheduleSlots(slots);
      const routeWarning=response.data?.routeEstimateWarning;
      const slotSummary=slots.length?`${slots.length} available start time(s). Select one below.`:(response.data?.reason==='blocked'?'This date is blocked.':response.data?.reason==='capacity'?'Daily capacity has been reached.':'No suggested slots are available for this date.');
      setSlotMessage(routeWarning?`${slotSummary} ${routeWarning}`:slotSummary);
    }catch(e){setScheduleSlots([]);setSlotError(e.response?.data?.error||'Unable to load available slots.');}
    finally{setSlotLoading(false);}
  };

  return (
    <div className="space-y-4">
      <div><h1 className="text-lg font-bold text-gray-800">Technician Requests</h1><p className="text-xs text-gray-500 mt-0.5">Field service requests, confirmed appointments, and technician availability</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={()=>setActiveTab('requests')} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${activeTab==='requests'?'bg-[#cc0000] text-white':'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}><ListChecks size={15}/> Requests</button>
        <button type="button" onClick={()=>setActiveTab('schedule')} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${activeTab==='schedule'?'bg-[#cc0000] text-white':'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}><CalendarDays size={15}/> Schedule & Settings</button>
      </div>

      {activeTab==='schedule' ? <AdminTechnicianSchedule /> : <>
      {loadError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{loadError} <button type="button" onClick={load} className="ml-2 font-bold underline">Retry</button></div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
        {kpis.map(s=><button type="button" key={s.label} aria-pressed={kpiFilter===s.label} onClick={()=>setKpiFilter(prev=>prev===s.label?'Total':s.label)} className={`w-full rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600 ${kpiFilter===s.label?'border-[#cc0000] ring-2 ring-red-100':'border-gray-100'}`}>
          <div className="mb-2 flex items-center gap-2"><div className={`h-2 w-2 rounded-full ${s.dot}`}/><p className="text-xs text-gray-500">{s.label}</p></div>
          <p className={`text-2xl font-bold ${s.color}`}>{loading?'...':s.value}</p>
        </button>)}
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <div className="flex w-full min-w-0 items-center gap-2 rounded-xl bg-gray-100 px-3 py-2 sm:max-w-xs sm:flex-1"><Search size={14} className="text-gray-400"/><input type="text" placeholder="Search issue, account, contact..." value={search} onChange={e=>setSearch(e.target.value)} className="bg-transparent text-xs text-gray-600 placeholder-gray-400 outline-none w-full"/></div>
          <div className="flex gap-1.5 flex-wrap">{['All',...LOCATIONS].map(loc=><button key={loc} onClick={()=>setLocF(loc)} className={`text-xs px-2.5 py-1.5 rounded-xl font-medium transition-colors ${locF===loc?'bg-[#cc0000] text-white':'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>{loc}</button>)}</div>
          <span className="w-full text-xs text-gray-400 sm:ml-auto sm:w-auto">{filtered.length} requests · {kpiFilter}</span>
        </div>
        <div className="overflow-x-auto"><table className="min-w-[1080px] w-full text-xs">
          <thead><tr className="border-b border-gray-100 bg-gray-50">{['#','Issue','Source','Account No.','Contact','Location','Appointment / Preferred','Photo','Technician','Status','Actions'].map(h=><th key={h} className="text-left py-2.5 px-3 text-gray-500 font-semibold uppercase tracking-wide" style={{fontSize:'10px'}}>{h}</th>)}</tr></thead>
          <tbody>
            {loading?<tr><td colSpan={11} className="py-10 text-center text-gray-400">Loading...</td></tr>
            :filtered.length===0?<tr><td colSpan={11} className="py-10 text-center text-gray-400">No requests found.</td></tr>
            :filtered.map(r=>{const displayStatus=r.status==='Pending'?'Submitted':r.status; const s=sCfg[displayStatus]||sCfg.Submitted;return(
              <tr key={r.id} className="border-b border-gray-50 hover:bg-gray-50 last:border-0">
                <td className="py-2 px-3 font-mono text-gray-400">{r.id}</td>
                <td className="py-2 px-3 font-semibold text-gray-800 max-w-[180px]"><p className="truncate">{r.issueDescription}</p>{r.incident_id&&<span className="mt-1 inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[9px] font-bold uppercase text-red-700">Linked Incident</span>}</td>
                <td className="py-2 px-3"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.source==='load_request_signal_check'?'bg-red-50 text-red-700':'bg-gray-100 text-gray-500'}`}>{sourceLabel(r.source)}</span>{r.screen_issue&&<p className="mt-1 text-[10px] text-gray-400">{r.screen_issue}</p>}</td>
                <td className="py-2 px-3"><button onClick={()=>navigateToCustomer(r.accountNumber)} className="font-mono text-gray-600 hover:text-[#cc0000] hover:underline">{r.accountNumber}</button></td>
                <td className="py-2 px-3 text-gray-600">{r.contactName}</td>
                <td className="py-2 px-3"><div className="flex items-center gap-1"><MapPin size={10} className="text-gray-400"/><span className="text-gray-500">{r.location||'—'}</span></div></td>
                <td className="py-2 px-3 text-gray-500">
                  {hasRecordedTechnicianAppointment(r) ? <span className="block font-semibold text-blue-700">Confirmed: {String(r.scheduled_start_local).slice(0, 16)}</span> : null}
                  {r.preferred_date && !hasRecordedTechnicianAppointment(r) ? <span className="block">Preferred: {dateInputValue(r.preferred_date_local || r.preferred_date)} {timeInputValue(r.preferred_time)}</span> : null}
                  {hasUnrecordedTechnicianAppointment(r) && <span className="mt-1 block text-[10px] font-semibold text-amber-700">Appointment details not recorded</span>}
                  {!r.preferred_date && !hasRecordedTechnicianAppointment(r) && !hasUnrecordedTechnicianAppointment(r) && '—'}
                </td>
                <td className="py-2 px-3">{r.screen_photo_url?<button onClick={()=>setPhotoModal({url:r.screen_photo_url,label:'TV Screen Photo'})} className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-2 py-1 text-xs font-semibold text-purple-600 hover:bg-purple-100"><Image size={11}/>View</button>:<span className="text-gray-300">None</span>}</td>
                <td className="py-2 px-3 text-gray-500">{r.technician_name||<span className="text-gray-300">Unassigned</span>}</td>
                <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${s.badge}`}>{displayStatus}</span></td>
                <td className="py-2 px-3"><button onClick={()=>openModal(r)} className="text-xs px-3 py-1 bg-[#cc0000] text-white rounded-xl hover:bg-red-700 font-semibold">Manage</button></td>
              </tr>
            );})}
          </tbody>
        </table></div>
      </div>
      {selected&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-4">
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl sm:max-h-[90dvh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100"><h2 className="text-sm font-bold text-gray-800">Manage Request #{selected.id}</h2><button onClick={()=>setSelected(null)} className="p-1 rounded-xl hover:bg-gray-100 text-gray-400"><X size={16}/></button></div>
            <div className="p-5 space-y-3">
              <div className="bg-gray-50 rounded-xl p-3 space-y-1.5">
                <div className="flex items-start gap-2"><Wrench size={12} className="text-[#cc0000] mt-0.5 flex-shrink-0"/><p className="text-xs text-gray-700 whitespace-pre-wrap">{selected.issueDescription}</p></div>
                <div className="flex items-center gap-2"><Phone size={12} className="text-gray-400"/><p className="text-xs text-gray-600">{selected.contactName} · {selected.contactPhone}</p></div>
                {selected.location&&<div className="flex items-center gap-2"><MapPin size={12} className="text-gray-400"/><p className="text-xs text-gray-600">{selected.location}</p></div>}
                {(selected.service_address||selected.subscriber_address)&&<div className="rounded-lg border border-gray-200 bg-white px-3 py-2"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{selected.service_address?'Service Address':'Account Address · Legacy Request'}</p><p className="mt-1 break-words text-xs leading-5 text-gray-700">{selected.service_address||selected.subscriber_address}</p></div>}
                {selected.latitude!=null&&selected.longitude!=null&&<div className="rounded-lg border border-gray-200 bg-white px-3 py-2"><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Exact Service Pin</p><p className="mt-1 break-all font-mono text-[11px] text-gray-600">{Number(selected.latitude).toFixed(6)}, {Number(selected.longitude).toFixed(6)}</p></div><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selected.latitude},${selected.longitude}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white hover:bg-black"><ExternalLink size={12}/> Open in Google Maps</a></div></div>}
                {selected.preferred_date&&<div className="flex items-center gap-2"><Calendar size={12} className="text-gray-400"/><p className="text-xs text-gray-600">Preferred: {dateInputValue(selected.preferred_date_local || selected.preferred_date)} {timeInputValue(selected.preferred_time)}</p></div>}
                {hasUnrecordedTechnicianAppointment(selected) && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Appointment details not recorded for this {selected.status.toLowerCase()} request. A preferred date is not a confirmed appointment.</p>}
                {(selected.source||selected.screen_issue)&&<div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2"><p className="text-xs font-bold text-red-700">{sourceLabel(selected.source)}</p>{selected.screen_issue&&<p className="mt-1 text-xs text-red-600">TV issue: {selected.screen_issue}</p>}</div>}
                {selected.screen_photo_url&&<button onClick={()=>setPhotoModal({url:selected.screen_photo_url,label:'TV Screen Photo'})} className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-600 hover:bg-purple-100"><Image size={12}/> View TV screen photo</button>}
              </div>
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Status</label><select value={newStatus} onChange={e=>{setNewStatus(e.target.value);setSaveError('');}} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000]">{STATUSES.map(s=><option key={s}>{s}</option>)}</select></div>
              {newStatus==='Scheduled'&&<div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3"><div><p className="text-xs font-bold text-blue-800">Confirm Appointment</p><p className="mt-1 text-[10px] leading-4 text-blue-700">The server checks service duration, operating hours, travel gaps, daily capacity, blocked dates, and overlapping appointments before confirming.</p></div><div className="grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold text-gray-600">Appointment date<input type="date" value={scheduleDate} onChange={e=>{setScheduleDate(e.target.value);setScheduleSlots([]);setSlotMessage('');setSlotError('');}} className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs"/></label><label className="text-[10px] font-semibold text-gray-600">Start time<input type="time" value={scheduleTime} onChange={e=>setScheduleTime(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs"/></label></div><div className="mt-2"><button type="button" onClick={loadSuggestedSlots} disabled={slotLoading} className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-[10px] font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-60">{slotLoading?'Checking availability…':'Load available slots'}</button>{slotMessage&&<p className="mt-2 text-[10px] text-blue-700">{slotMessage}</p>}{slotError&&<p role="alert" className="mt-2 text-[10px] text-red-600">{slotError}</p>}{scheduleSlots.length>0&&<div className="mt-2 flex flex-wrap gap-1.5">{scheduleSlots.map(slot=><button key={slot} type="button" onClick={()=>setScheduleTime(slot)} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold ${scheduleTime===slot?'border-[#cc0000] bg-red-50 text-[#cc0000]':'border-blue-200 bg-white text-blue-700 hover:bg-blue-50'}`}>{slot}</button>)}</div>}</div><div><label className="block text-[10px] font-semibold text-gray-600">Override reason <span className="font-normal text-gray-400">(only if approving outside suggested availability)</span></label><textarea value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} rows={2} maxLength={500} placeholder="Explain why this appointment needs an override." className="mt-1 w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"/></div></div>}
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Assign Technician</label><input value={techName} onChange={e=>setTechName(e.target.value)} placeholder="Enter technician name" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000]"/></div>
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Admin Note</label><textarea value={adminNote} onChange={e=>setAdminNote(e.target.value)} rows={2} placeholder="Optional notes..." className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000] resize-none"/></div>
              {saveError&&<p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{saveError}</p>}
              <div className="flex flex-col gap-2 sm:flex-row"><button onClick={handleSave} disabled={saving} className="flex-1 bg-[#cc0000] hover:bg-red-700 text-white text-xs py-2.5 rounded-xl font-semibold disabled:opacity-60">{saving?'Saving...':newStatus==='Scheduled'?(selected.status==='Scheduled'?'Reschedule Appointment':'Confirm Schedule'):'Save Changes'}</button><button onClick={()=>setSelected(null)} className="flex-1 border border-gray-200 text-xs py-2.5 rounded-xl text-gray-600 hover:bg-gray-50">Cancel</button></div>
            </div>
          </div>
        </div>
      )}
      {photoModal&&<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-4"><div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[90dvh]"><div className="flex items-center justify-between border-b border-gray-100 px-5 py-4"><h2 className="text-sm font-bold text-gray-800">{photoModal.label}</h2><button onClick={()=>setPhotoModal(null)} className="rounded-xl p-1 text-gray-400 hover:bg-gray-100"><X size={16}/></button></div><div className="bg-gray-50 p-4"><img src={photoModal.url} alt={photoModal.label} className="mx-auto max-h-[70vh] rounded-xl object-contain"/></div></div></div>}
      </>}
    </div>
  );
}
