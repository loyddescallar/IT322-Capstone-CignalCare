const {
  createRequest,
  getRequestsByUser,
  getAllRequests,
  getRequestById,
  updateRequestStatus,
} = require('../models/technicianModel');
const { findByAccountIdOrCca } = require('../models/userModel');
const { createNotification, createAdminNotification } = require('../models/notificationModel');
const { notifySafely } = require('../utils/safeNotification');
const { isAdmin, ownsAccount } = require('../utils/ownership');
const { uploadImageMaybe, isUploadStorageError } = require('../utils/cloudinaryUpload');
const { linkTechnicianIfActive } = require('../models/incidentModel');
const { normalizePhilippineMobile, isValidCalendarDate, manilaNow } = require('../utils/technicianScheduling');
const { getWindow } = require('../utils/appointmentWindows');

const ALLOWED_STATUS = ['Submitted', 'Under Review', 'Scheduled', 'Completed', 'Cancelled'];

async function createTechnicianRequest(req, res) {
  try {
    const {
      accountNumber,
      service_type,
      contactName,
      contactPhone,
      altContact,
      issueDescription,
      preferred_date,
      preferred_time,
      preferred_window,
      source,
      screen_issue,
      screen_photo,
      service_address,
      latitude,
      longitude,
    } = req.body;

    if (!accountNumber || !contactName || !contactPhone || !issueDescription) {
      return res.status(400).json({ error: 'Required fields missing' });
    }

    const customer = await findByAccountIdOrCca(String(accountNumber).trim());
    if (!customer) return res.status(404).json({ error: 'Customer account not found' });
    if (!isAdmin(req) && !ownsAccount(req, customer.accountNumber)) return res.status(403).json({ error: 'Forbidden' });

    const serviceAddress = String(service_address || customer.address || '').trim();
    if (!serviceAddress) {
      return res.status(400).json({ error: 'Service address is required' });
    }

    const hasLatitude = latitude !== null && latitude !== undefined && latitude !== '';
    const hasLongitude = longitude !== null && longitude !== undefined && longitude !== '';

    if (hasLatitude !== hasLongitude) {
      return res.status(400).json({ error: 'Latitude and longitude must be provided together.' });
    }

    let normalizedLatitude = null;
    let normalizedLongitude = null;

    if (hasLatitude && hasLongitude) {
      normalizedLatitude = Number(latitude);
      normalizedLongitude = Number(longitude);

      if (
        !Number.isFinite(normalizedLatitude) ||
        normalizedLatitude < -90 ||
        normalizedLatitude > 90 ||
        !Number.isFinite(normalizedLongitude) ||
        normalizedLongitude < -180 ||
        normalizedLongitude > 180
      ) {
        return res.status(400).json({ error: 'Invalid service location coordinates.' });
      }

      normalizedLatitude = Number(normalizedLatitude.toFixed(6));
      normalizedLongitude = Number(normalizedLongitude.toFixed(6));
    }

    // Preserve the contact number entered for this request; do not substitute
    // the account's possibly outdated profile phone. Accept only PH mobile formats.
    const submittedContactPhone = normalizePhilippineMobile(contactPhone);
    if (!submittedContactPhone) {
      return res.status(400).json({ error: 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).' });
    }
    const submittedAltContact = String(altContact || '').trim()
      ? normalizePhilippineMobile(altContact)
      : null;
    if (String(altContact || '').trim() && !submittedAltContact) {
      return res.status(400).json({ error: 'Enter a valid alternative Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).' });
    }
    const localPhone = (value) => value?.startsWith('+63') ? `0${value.slice(3)}` : value;
    if (submittedAltContact && localPhone(submittedAltContact) === localPhone(submittedContactPhone)) {
      return res.status(400).json({ error: 'Alternative mobile number must be different from the primary mobile number.' });
    }
    const serviceType = String(service_type || issueDescription.trim().match(/^\[([^\]]+)\]/)?.[1] || 'Other').trim();

    // Use the existing preferred_time field as a window anchor for new
    // requests. Legacy clients may still send an exact preferred time.
    const chosenWindow = preferred_window == null || preferred_window === '' ? null : getWindow(preferred_window);
    if (preferred_window != null && preferred_window !== '' && !chosenWindow) {
      return res.status(400).json({ error: 'Choose Morning or Afternoon.' });
    }
    if (chosenWindow && (!isValidCalendarDate(preferred_date) || preferred_date < manilaNow().date)) {
      return res.status(400).json({ error: 'Choose today or a future appointment date.' });
    }
    const screenPhotoUrl = await uploadImageMaybe(screen_photo, 'cignalcare/technician/screens');

    const id = await createRequest({
      user_id: customer.id,
      accountNumber: customer.accountNumber,
      contactName: contactName.trim(),
      contactPhone: submittedContactPhone,
      issueDescription: issueDescription.trim(),
      service_type: serviceType,
      preferred_date,
      preferred_time: chosenWindow ? chosenWindow.anchor : preferred_time,
      source: source || null,
      screen_issue: screen_issue || null,
      screen_photo_url: screenPhotoUrl || null,
      service_address: serviceAddress,
      latitude: normalizedLatitude,
      longitude: normalizedLongitude,
    });

    // The technician request is already persisted. If optional incident
    // association fails, still report the successful creation to the caller.
    let linkedIncident = null;
    try {
      linkedIncident = await linkTechnicianIfActive(id, customer.location, issueDescription.trim());
    } catch (incidentError) {
      console.warn('TECHNICIAN INCIDENT LINK WARNING:', incidentError?.message || incidentError);
    }

    await notifySafely('CREATE TECHNICIAN REQUEST', async () => {
      await createNotification({
        user_id: customer.id,
        account_number: customer.accountNumber,
        type: 'technician',
        message: `Your technician request #${id} was submitted and is now Submitted.`,
      });

      await createAdminNotification({
        type: 'admin_technician',
        message: `New technician request #${id} from ${customer.accountName}: ${issueDescription.trim()}.`,
      });
    });

    return res.status(201).json({ message: 'Request submitted', id, contactPhone: submittedContactPhone, incident: linkedIncident || null });
  } catch (err) {
    console.error('CREATE TECHNICIAN REQUEST ERROR', err);

    if (err?.code === 'SCHEMA_NOT_READY') {
      return res.status(503).json({ error: 'Local database schema is incomplete. Ask the developer to run the read-only C2 schema check.' });
    }
    if (isUploadStorageError(err)) {
      return res.status(err.statusCode || 503).json({ error: err.message });
    }

    if (
      err.message?.includes('Only JPG') ||
      err.message?.includes('Upload must be')
    ) {
      return res.status(400).json({ error: err.message });
    }

    return res.status(500).json({ error: 'Server error' });
  }
}

async function getMyTechnicianRequests(req, res) {
  try {
    const requests = await getRequestsByUser(req.user.id);
    return res.json({ requests });
  } catch (err) {
    console.error('GET MY TECHNICIAN REQUESTS ERROR', err);
    return res.status(500).json({ error: 'Server error' });
  }
}

async function getAllTechnicianRequests(req, res) {
  try {
    const requests = await getAllRequests();
    return res.json({ requests });
  } catch (err) {
    console.error('GET ALL TECHNICIAN REQUESTS ERROR', err);
    return res.status(500).json({ error: 'Server error' });
  }
}

async function updateTechnicianRequestStatus(req, res) {
  try {
    const { status, technician_name, admin_note } = req.body;

    if (!ALLOWED_STATUS.includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const request = await getRequestById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Technician request not found' });
    if (status === 'Scheduled') {
      return res.status(409).json({ error: 'Use the schedule confirmation action to assign an available appointment slot.' });
    }

    const nextTechnician = technician_name || null;
    const nextNote = admin_note || null;

    if (
      request.status === status &&
      String(request.technician_name || '') === String(nextTechnician || '') &&
      String(request.admin_note || '') === String(nextNote || '')
    ) {
      return res.json({
        message: 'Technician request already has these details',
        unchanged: true,
      });
    }

    await updateRequestStatus(req.params.id, status, nextTechnician, nextNote);

    await notifySafely('UPDATE TECHNICIAN REQUEST', () =>
      createNotification({
        user_id: request.user_id,
        account_number: request.accountNumber,
        type: 'technician_status',
        message: `Your technician request #${request.id} is now ${status}.${technician_name ? ` Assigned technician: ${technician_name}.` : ''}`,
      })
    );

    return res.json({ message: 'Request updated' });
  } catch (err) {
    console.error('UPDATE TECHNICIAN REQUEST STATUS ERROR', err);
    return res.status(500).json({ error: 'Server error' });
  }
}

module.exports = {
  createTechnicianRequest,
  getMyTechnicianRequests,
  getAllTechnicianRequests,
  updateTechnicianRequestStatus,
};
