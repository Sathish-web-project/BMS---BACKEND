import { Router } from 'express';
import { workController } from '../controllers/work.controller';
import { authenticateJWT } from '../middleware/auth.middleware';
import { authorizePermission, authorizeAnyPermission } from '../middleware/rbac.middleware';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = Router();

const uploadDir = path.join(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + path.extname(file.originalname));
  }
});

const upload = multer({ storage });

router.use(authenticateJWT);

router.get('/tasks', authorizePermission('Tasks', 'view'), workController.getTasks);
router.post('/tasks', authorizePermission('Tasks', 'create'), workController.createTask);
router.put('/tasks/:id', authorizePermission('Tasks', 'edit'), workController.updateTask);
router.delete('/tasks/:id', authorizePermission('Tasks', 'delete'), workController.deleteTask);
router.post('/tasks/:id/comments', authorizePermission('Tasks', 'edit'), workController.addTaskComment);
router.post('/tasks/:id/attachments', authorizePermission('Tasks', 'edit'), upload.array('files', 10), workController.uploadTaskAttachments);

router.get('/meetings', authorizePermission('Meetings', 'view'), workController.getMeetings);
router.post('/meetings', authorizePermission('Meetings', 'create'), workController.createMeeting);
router.put('/meetings/:id', authorizePermission('Meetings', 'edit'), workController.updateMeeting);
router.delete('/meetings/:id', authorizePermission('Meetings', 'delete'), workController.deleteMeeting);
router.post('/meetings/:id/reschedule', authorizePermission('Meetings', 'edit'), workController.rescheduleMeeting);
router.post('/meetings/:id/invite', authorizePermission('Meetings', 'edit'), workController.sendMeetingInvitations);
router.post('/meetings/:id/notes', authorizePermission('Meetings', 'edit'), workController.updateMeetingNotes);
router.post('/meetings/:id/convert-task', authorizePermission('Tasks', 'create'), workController.convertMeetingToTask);

router.get('/projects', authorizePermission('Projects', 'view'), workController.getProjects);
router.post('/projects', authorizePermission('Projects', 'create'), workController.createProject);
router.put('/projects/:id', authorizePermission('Projects', 'edit'), workController.updateProject);
router.delete('/projects/:id', authorizePermission('Projects', 'delete'), workController.deleteProject);
router.post('/projects/:id/discussions', authorizePermission('Projects', 'edit'), workController.addProjectDiscussion);
router.post('/projects/:id/attachments', authorizeAnyPermission(['Project Documents', 'Projects'], 'create'), upload.array('files', 10), workController.uploadProjectAttachments);
router.put('/projects/:id/phase', authorizeAnyPermission(['Project Milestones', 'Projects'], 'edit'), workController.updateProjectPhase);

router.get('/automations', authorizePermission('Settings', 'view'), workController.getAutomations);
router.post('/automations', authorizePermission('Settings', 'edit'), workController.createAutomation);

router.get('/notifications', authorizePermission('Notifications', 'view'), workController.getNotifications);
router.put('/notifications/:id/read', authorizePermission('Notifications', 'edit'), workController.markNotificationRead);

export default router;
