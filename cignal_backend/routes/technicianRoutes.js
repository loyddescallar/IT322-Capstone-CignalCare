const express = require('express');
const router = express.Router();
const {
  createTechnicianRequest,
  getMyTechnicianRequests,
  getAllTechnicianRequests,
  updateTechnicianRequestStatus,
} = require('../controllers/technicianController');
const schedulingController = require('../controllers/technicianSchedulingController');
const { authRequired, requireRole } = require('../middleware/auth');
const { createAbuseRateLimit } = require('../middleware/abuseRateLimit');

router.get('/availability', authRequired, schedulingController.getTechnicianAvailability);
router.get('/schedule/subscriber-calendar', authRequired, schedulingController.getSubscriberCalendar);
router.get('/schedule/settings', authRequired, requireRole('admin'), schedulingController.getSettings);
router.put('/schedule/settings', authRequired, requireRole('admin'), schedulingController.saveSettings);
router.get('/schedule/calendar', authRequired, requireRole('admin'), schedulingController.getCalendar);
router.post('/schedule/blocks', authRequired, requireRole('admin'), schedulingController.createBlockedDate);
router.delete('/schedule/blocks/:id', authRequired, requireRole('admin'), schedulingController.deleteBlockedDate);

router.post('/requests', authRequired, createAbuseRateLimit('technicianCreate'), createTechnicianRequest);
router.get('/requests/my', authRequired, getMyTechnicianRequests);
router.get('/requests/admin', authRequired, requireRole('admin'), getAllTechnicianRequests);
router.post('/requests/admin/:id/schedule', authRequired, requireRole('admin'), schedulingController.scheduleTechnicianRequest);
router.patch('/requests/admin/:id', authRequired, requireRole('admin'), updateTechnicianRequestStatus);

module.exports = router;
