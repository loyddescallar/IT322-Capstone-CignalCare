import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Wrench, Calendar, Phone, MapPin, Image, ExternalLink, CalendarDays, ListChecks } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import customerApi from '../../api/customerApi';
import { matchesAdminLocation, technicianLocationKpis } from '../../utils/adminKpiLocation';
import AdminTechnicianSchedule from './AdminTechnicianSchedule';
import { WINDOWS, windowForTime, windowForService, slotsForWindow, formatAppointmentTime, preferredRecordText } from '../../utils/appointmentWindows.mjs';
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
  const [slotDetails,setSlotDetails]=useState({});
  const [windowChoice,setWindowChoice]=useState('');
  const [serviceDuration,setServiceDuration]=useState(0);
  const [availabilityReason,setAvailabilityReason]=useState(null);
  const [availabilityChecked,setAvailabilityChecked]=useState(false);
  const slotCheckRef=useRef(0);
  const estimate=slotDetails[scheduleTime];
  const validWindowSelection=Boolean(windowChoice&&windowForService(scheduleTime,serviceDuration)?.id===windowChoice&&scheduleSlots.includes(scheduleTime));
  const blockedAvailability=Boolean(availabilityReason);
  const reviewRequired=Boolean(scheduleTime&&(!scheduleSlots.includes(scheduleTime)||estimate?.routeEstimateStatus!=='complete'));
  const needsRouteReview=Boolean(scheduleTime && estimate?.routeEstimateStatus !== 'complete');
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
  const openModal=r=>{setSelected(r);setNewStatus(r.status === 'Pending' ? 'Submitted' : r.status);setTechName(r.technician_name||'');setAdminNote(r.admin_note||'');setScheduleDate(dateInputValue(r.preferred_date_local || r.preferred_date));setScheduleTime('');setOverrideReason('');setWindowChoice(windowForTime(timeInputValue(r.preferred_time))?.id||'');setServiceDuration(0);setAvailabilityReason(null);setAvailabilityChecked(false);setSaveError('');setScheduleSlots([]);setSlotDetails({});setSlotMessage('');setSlotError('');slotCheckRef.current+=1;};
  const handleSave=async()=>{
    if(!selected)return;
    setSaving(true);setSaveError('');
    try{
      if(newStatus==='Scheduled'){
        if(!scheduleDate||!scheduleTime){setSaveError('Choose the confirmed appointment date and time.');setSaving(false);return;}
        if(slotLoading||!availabilityChecked||blockedAvailability||!validWindowSelection){setSaveError('Choose an available appointment window before confirming.');return;}
        if((!scheduleSlots.includes(scheduleTime)||needsRouteReview)&&!overrideReason.trim()){setSaveError('Review the travel route and enter a reason before confirming an unverified time.');return;}
        await axiosClient.post('/technicians/requests/admin/'+selected.id+'/schedule',{date:scheduleDate,time:scheduleTime,appointment_window:windowChoice,technician_name:techName||null,override_reason:overrideReason||null,admin_note:adminNote||null,reschedule:selected.status==='Scheduled'});
      }else{
        await axiosClient.patch('/technicians/requests/admin/'+selected.id,{status:newStatus,technician_name:techName||null,admin_note:adminNote||null});
      }
      await load();
      setSelected(null);
    }catch(e){console.error(e);setSaveError(e.response?.data?.error||'Unable to save technician request.');}
    finally{setSaving(false);}
  };
  const navigateToCustomer=async(accountNumber)=>{ try{const r=await customerApi.getCustomerLookup(accountNumber); if(r.data?.user?.id)navigate('/admin/customers/'+r.data.user.id);}catch(e){console.error(e);} };
  const loadSuggestedSlots=useCallback(async()=>{
    if(!selected||!scheduleDate){setSlotError('Choose an appointment date first.');return;}
    const checkId=++slotCheckRef.current;
    setSlotLoading(true);setAvailabilityChecked(false);setAvailabilityReason(null);setOverrideReason('');setSlotError('');setSlotMessage('');setScheduleTime('');setScheduleSlots([]);setSlotDetails({});setServiceDuration(0);
    try{
      const inferred=String(selected.issueDescription||'').match(/^\[([^\]]+)\]/)?.[1]||'Other';
      const params={date:scheduleDate,service_type:selected.service_type||inferred,address:selected.service_address||selected.subscriber_address||'',exclude_request_id:selected.id};
      if(selected.latitude!=null&&selected.longitude!=null){params.latitude=selected.latitude;params.longitude=selected.longitude;}
      const response=await axiosClient.get('/technicians/availability',{params});
      if(checkId!==slotCheckRef.current)return;
      const slots=response.data?.slots||[];setScheduleSlots(slots);
      setSlotDetails(response.data?.slotDetails||{});
      setAvailabilityReason(response.data?.reason||null);
      setAvailabilityChecked(true);
      setServiceDuration(Number(response.data?.serviceDurationMinutes||0));
      const routeWarning=response.data?.routeEstimateWarning;
      const slotSummary=slots.length?`${slots.length} available start time(s). Select one below.`:(response.data?.reason==='blocked'?'This date is blocked.':response.data?.reason==='capacity'?'Daily capacity has been reached.':'No suggested slots are available for this date.');
      setSlotMessage(slots.length?(routeWarning?'Windows are provisional until travel is reviewed.':'Available windows loaded.'):slotSummary);
    }catch(e){if(checkId!==slotCheckRef.current)return;setScheduleSlots([]);setSlotDetails({});setSlotError(e.response?.data?.error||'Unable to load available slots.');}
    finally{if(checkId===slotCheckRef.current)setSlotLoading(false);}
  },[selected,scheduleDate]);
  useEffect(()=>{
    if(selected && newStatus==='Scheduled' && scheduleDate)loadSuggestedSlots();
    else {setSlotLoading(false);setAvailabilityChecked(false);setAvailabilityReason(null);setScheduleSlots([]);setSlotDetails({});}
    return ()=>{slotCheckRef.current+=1;};
  },[selected,newStatus,scheduleDate,loadSuggestedSlots]);
  useEffect(()=>{
    const choices=slotsForWindow(scheduleSlots,windowChoice,serviceDuration);
    const recorded=selected?.status==='Scheduled'&&String(selected.scheduled_start_local||'').slice(0,10)===scheduleDate?String(selected.scheduled_start_local).slice(11,16):'';
    setScheduleTime(previous=>choices.includes(previous)?previous:(choices.includes(recorded)?recorded:(choices[0]||'')));
  },[scheduleSlots,windowChoice,serviceDuration,selected,scheduleDate]);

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
                  {hasRecordedTechnicianAppointment(r) ? <span className="block font-semibold text-blue-700">Confirmed: {String(r.scheduled_start_local).slice(0, 10)} {formatAppointmentTime(String(r.scheduled_start_local).slice(11,16))}</span> : null}
                  {r.preferred_date && !hasRecordedTechnicianAppointment(r) ? <span className="block">Preferred: {dateInputValue(r.preferred_date_local || r.preferred_date)} {preferredRecordText(r.preferred_time)}</span> : null}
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
          <div className={`flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[90dvh] ${newStatus==='Scheduled'?'max-w-5xl':'max-w-xl'}`}>
            <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-4"><h2 className="text-base font-bold text-gray-800">{newStatus==='Scheduled'?'Schedule appointment':'Manage request'} #{selected.id}</h2><button onClick={()=>setSelected(null)} className="p-1 rounded-xl hover:bg-gray-100 text-gray-400"><X size={16}/></button></div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <div className={`grid gap-4 ${newStatus==='Scheduled'?'lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]':''}`}>
              <div className="min-w-0 space-y-3">
              <div className="bg-gray-50 rounded-xl p-3 space-y-1.5">
                <div className="flex items-start gap-2"><Wrench size={12} className="text-[#cc0000] mt-0.5 flex-shrink-0"/><p className="text-xs text-gray-700 whitespace-pre-wrap">{selected.issueDescription}</p></div>
                <div className="flex items-center gap-2"><Phone size={12} className="text-gray-400"/><p className="text-xs text-gray-600">{selected.contactName} · {selected.contactPhone}</p></div>
                {selected.location&&<div className="flex items-center gap-2"><MapPin size={12} className="text-gray-400"/><p className="text-xs text-gray-600">{selected.location}</p></div>}
                {(selected.service_address||selected.subscriber_address)&&<div className="rounded-lg border border-gray-200 bg-white px-3 py-2"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{selected.service_address?'Service Address':'Account Address · Legacy Request'}</p><p className="mt-1 break-words text-xs leading-5 text-gray-700">{selected.service_address||selected.subscriber_address}</p></div>}
                {selected.latitude!=null&&selected.longitude!=null&&<div className="rounded-lg border border-gray-200 bg-white px-3 py-2"><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Exact Service Pin</p><p className="mt-1 break-all font-mono text-[11px] text-gray-600">{Number(selected.latitude).toFixed(6)}, {Number(selected.longitude).toFixed(6)}</p></div><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selected.latitude},${selected.longitude}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white hover:bg-black"><ExternalLink size={12}/> Open in Google Maps</a></div></div>}
                {selected.preferred_date&&<div className="flex items-center gap-2"><Calendar size={12} className="text-gray-400"/><p className="text-xs text-gray-600">Preferred: {dateInputValue(selected.preferred_date_local || selected.preferred_date)} {preferredRecordText(selected.preferred_time)}</p></div>}
                {hasUnrecordedTechnicianAppointment(selected) && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Appointment details not recorded for this {selected.status.toLowerCase()} request. A preferred date is not a confirmed appointment.</p>}
                {(selected.source||selected.screen_issue)&&<div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2"><p className="text-xs font-bold text-red-700">{sourceLabel(selected.source)}</p>{selected.screen_issue&&<p className="mt-1 text-xs text-red-600">TV issue: {selected.screen_issue}</p>}</div>}
                {selected.screen_photo_url&&<button onClick={()=>setPhotoModal({url:selected.screen_photo_url,label:'TV Screen Photo'})} className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-600 hover:bg-purple-100"><Image size={12}/> View TV screen photo</button>}
              </div>
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Status</label><select value={newStatus} onChange={e=>{setNewStatus(e.target.value);setSaveError('');}} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000]">{STATUSES.map(s=><option key={s}>{s}</option>)}</select></div>
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Assign Technician</label><input value={techName} onChange={e=>setTechName(e.target.value)} placeholder="Enter technician name" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000]"/></div>
              <details className="rounded-lg border border-gray-100 p-2"><summary className="cursor-pointer text-xs font-semibold text-gray-600">Optional administrator note{adminNote?' (contains note)':''}</summary><div className="mt-2">
              <div><label className="block text-xs text-gray-500 font-medium mb-1" style={{fontSize:'10px'}}>Admin Note</label><textarea value={adminNote} onChange={e=>setAdminNote(e.target.value)} rows={2} placeholder="Optional notes..." className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#cc0000] resize-none"/></div>
              </div></details>
              </div>
              {newStatus==='Scheduled'&&<section className="min-w-0 space-y-4 rounded-xl border border-blue-100 bg-blue-50/40 p-3 sm:p-4">
                <div><p className="text-sm font-bold text-gray-800">Appointment details</p><p className="mt-1 text-xs text-gray-500">Choose a date and window. The system plans the actual service time.</p></div>
                <label className="block text-xs font-semibold text-gray-600">Appointment date<input type="date" value={scheduleDate} onChange={e=>{slotCheckRef.current+=1;setScheduleDate(e.target.value);setScheduleTime('');setScheduleSlots([]);setSlotDetails({});setSlotMessage('');setSlotError('');setOverrideReason('');setAvailabilityReason(null);setAvailabilityChecked(false);}} className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm"/></label>
                <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-gray-600">Appointment window</p><button type="button" onClick={loadSuggestedSlots} disabled={!scheduleDate||slotLoading} className="text-xs font-semibold text-blue-700 underline disabled:opacity-50">Refresh</button></div>
                {slotLoading&&<p role="status" className="text-xs text-blue-700">Checking availability and routes…</p>}
                {slotMessage&&<p className="text-xs text-blue-700">{slotMessage}</p>}
                {slotError&&<p role="alert" className="text-xs text-red-600">{slotError}</p>}
                <div className="grid gap-2 sm:grid-cols-2">{WINDOWS.map(w=>{const valid=slotsForWindow(scheduleSlots,w.id,serviceDuration);return <button key={w.id} type="button" disabled={!availabilityChecked||blockedAvailability||!valid.length||slotLoading} aria-pressed={windowChoice===w.id} onClick={()=>{setWindowChoice(w.id);setScheduleTime(valid[0]);setOverrideReason('');}} className={`rounded-xl border p-3 text-left disabled:opacity-50 ${windowChoice===w.id?'border-[#cc0000] bg-red-50':'border-gray-200 bg-white'}`}><span className="block text-sm font-bold text-gray-800">{w.title}</span><span className="mt-1 block text-xs text-gray-600">{w.label}</span><span className="mt-2 block text-[11px] font-semibold text-gray-500">{slotLoading?'Checking…':!availabilityChecked?'Select a date':valid.length?'Available for review':'Unavailable'}</span></button>;})}</div>
                {availabilityChecked&&!blockedAvailability&&!scheduleTime&&<p className="text-xs text-gray-600">Choose an available window. If neither fits, select another date.</p>}
                {estimate&&scheduleTime&&<div className="rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-700">
                  <p className="font-bold text-gray-800">Automatic scheduling summary</p>
                  <p className="mt-1 text-gray-500">Internal planned start: <strong>{formatAppointmentTime(scheduleTime)}</strong> · {estimate.serviceDurationMinutes} min service</p>
                  <div className="mt-3 grid grid-cols-2 gap-2"><div><p className="text-gray-500">Inbound road distance</p><p className="font-semibold">{estimate.inboundDistanceKm==null?'Unavailable':`${estimate.inboundDistanceKm} km`}</p></div><div><p className="text-gray-500">Inbound travel</p><p className="font-semibold">{estimate.inboundMinutes==null?`${estimate.provisionalInboundMinutes ?? '—'} min provisional`:`${estimate.inboundMinutes} min`}</p></div><div><p className="text-gray-500">Next stop / office</p><p className="font-semibold">{estimate.outboundMinutes==null?`${estimate.provisionalOutboundMinutes ?? '—'} min provisional`:`${estimate.outboundMinutes} min`}</p></div><div><p className="text-gray-500">Gap buffers (in / out)</p><p className="font-semibold">{estimate.inboundBufferMinutes} / {estimate.outboundBufferMinutes} min</p></div></div>
                  <p className="mt-2 text-[11px] text-gray-500">{estimate.routeEstimateStatus==='complete'?'OSRM estimates · © OpenStreetMap contributors · no live traffic':'Provisional allowances are not measured travel times.'}</p>
                </div>}
                {(selected.latitude!=null&&selected.longitude!=null||selected.service_address||selected.subscriber_address)&&<a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selected.latitude!=null&&selected.longitude!=null?`${selected.latitude},${selected.longitude}`:(selected.service_address||selected.subscriber_address))}&travelmode=driving`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 hover:underline"><ExternalLink size={14}/> Open directions in Google Maps</a>}
                {reviewRequired&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-bold text-amber-800">Travel review required</p><p className="mt-1 text-xs text-amber-700">Check that the route and travel allowance are sufficient. If not, choose a different window or date.</p><label className="mt-2 block text-xs font-semibold text-gray-700">Verified travel review<textarea value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} rows={2} maxLength={500} placeholder="Record how you verified sufficient travel time" className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"/></label></div>}
              </section>}
              </div>
            </div>
            <div className="shrink-0 space-y-2 border-t border-gray-100 bg-white px-4 py-3 sm:px-5">
              {saveError&&<p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{saveError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row"><button onClick={handleSave} disabled={saving||(newStatus==='Scheduled'&&(!scheduleDate||!validWindowSelection||slotLoading||!availabilityChecked||blockedAvailability||(reviewRequired&&!overrideReason.trim())))} className="flex-1 bg-[#cc0000] hover:bg-red-700 text-white text-xs py-2.5 rounded-xl font-semibold disabled:opacity-60">{saving?'Saving...':newStatus==='Scheduled'?(selected.status==='Scheduled'?'Reschedule Appointment':'Confirm Schedule'):'Save Changes'}</button><button onClick={()=>setSelected(null)} className="flex-1 border border-gray-200 text-xs py-2.5 rounded-xl text-gray-600 hover:bg-gray-50">Cancel</button></div>
            </div>
          </div>
        </div>
      )}
      {photoModal&&<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-4"><div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[90dvh]"><div className="flex items-center justify-between border-b border-gray-100 px-5 py-4"><h2 className="text-sm font-bold text-gray-800">{photoModal.label}</h2><button onClick={()=>setPhotoModal(null)} className="rounded-xl p-1 text-gray-400 hover:bg-gray-100"><X size={16}/></button></div><div className="bg-gray-50 p-4"><img src={photoModal.url} alt={photoModal.label} className="mx-auto max-h-[70vh] rounded-xl object-contain"/></div></div></div>}
      </>}
    </div>
  );
}
