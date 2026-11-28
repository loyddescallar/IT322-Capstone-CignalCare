// Distinguish the saved workflow status from evidence of a dated appointment.
// Legacy/seeded rows may be Scheduled or Completed without confirmed times.
export function hasRecordedTechnicianAppointment(request) {
  if (!['Scheduled', 'Completed'].includes(request?.status)) return false;
  const start = String(request?.scheduled_start_local || '');
  const end = String(request?.scheduled_end_local || '');
  const duration = Number(request?.service_duration_minutes);
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(start)
    && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(end)
    && Number.isFinite(duration) && duration > 0;
}

export function hasUnrecordedTechnicianAppointment(request) {
  return ['Scheduled', 'Completed'].includes(request?.status)
    && !hasRecordedTechnicianAppointment(request);
}
