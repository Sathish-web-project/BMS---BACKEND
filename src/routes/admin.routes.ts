import { Router } from 'express';
import { adminController } from '../controllers/admin.controller';
import { authenticateJWT } from '../middleware/auth.middleware';
import { authorizePermission } from '../middleware/rbac.middleware';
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

// Team Management (Employees)
router.get('/employees', authorizePermission('Team Management', 'view'), adminController.getEmployees);
router.post('/employees', authorizePermission('Team Management', 'create'), adminController.createEmployee);
router.put('/employees/:id', authorizePermission('Team Management', 'edit'), adminController.updateEmployee);
router.delete('/employees/:id', authorizePermission('Team Management', 'delete'), adminController.deleteEmployee);
router.post('/employees/:id/photo', authorizePermission('Team Management', 'edit'), upload.single('photo'), adminController.uploadEmployeePhoto);
router.post('/employees/:id/documents', authorizePermission('Team Management', 'edit'), upload.array('files', 10), adminController.uploadEmployeeDocuments);

// Departments
router.get('/departments', authorizePermission('Team Management', 'view'), adminController.getDepartments);
router.post('/departments', authorizePermission('Team Management', 'create'), adminController.createDepartment);
router.put('/departments/:id', authorizePermission('Team Management', 'edit'), adminController.updateDepartment);
router.delete('/departments/:id', authorizePermission('Team Management', 'delete'), adminController.deleteDepartment);

// Designations
router.get('/designations', authorizePermission('Designation', 'view'), adminController.getDesignations);
router.post('/designations', authorizePermission('Designation', 'create'), adminController.createDesignation);
router.post('/designations/bulk-import', authorizePermission('Designation', 'create'), adminController.bulkImportDesignations);
router.put('/designations/:id', authorizePermission('Designation', 'edit'), adminController.updateDesignation);
router.delete('/designations/:id', authorizePermission('Designation', 'delete'), adminController.deleteDesignation);
router.get('/designation-categories', authorizePermission('Designation', 'view'), adminController.getDesignationCategories);
router.post('/designation-categories', authorizePermission('Designation', 'create'), adminController.createDesignationCategory);

// Roles & Permissions
router.get('/roles/my-permissions', adminController.getMyPermissions);
router.get('/roles/templates', authorizePermission('Roles & Permission', 'view'), adminController.getRoleTemplates);
router.get('/roles', authorizePermission('Roles & Permission', 'view'), adminController.getRoles);
router.post('/roles', authorizePermission('Roles & Permission', 'create'), adminController.createRole);
router.post('/roles/bulk-assign', authorizePermission('Roles & Permission', 'assign'), adminController.bulkAssignRole);
router.post('/roles/remove-assignment', authorizePermission('Roles & Permission', 'assign'), adminController.removeRoleAssignment);
router.post('/roles/:id/duplicate', authorizePermission('Roles & Permission', 'create'), adminController.duplicateRole);
router.put('/roles/:id', authorizePermission('Roles & Permission', 'edit'), adminController.updateRole);
router.delete('/roles/:id', authorizePermission('Roles & Permission', 'delete'), adminController.deleteRole);
router.get('/access-logs', authorizePermission('Roles & Permission', 'view'), adminController.getAccessLogs);
router.post('/access-logs', adminController.createAccessLog);

// Users
router.get('/users', authorizePermission('Users', 'view'), adminController.getUsers);
router.post('/users', authorizePermission('Users', 'create'), adminController.createUser);
router.post('/users/bulk-action', authorizePermission('Users', 'edit'), adminController.bulkUserAction);
router.put('/users/:id', authorizePermission('Users', 'edit'), adminController.updateUser);
router.post('/users/:id/avatar', authorizePermission('Users', 'edit'), upload.single('avatar'), adminController.uploadUserAvatar);
router.post('/users/:id/unlock', authorizePermission('Users', 'edit'), adminController.unlockUser);
router.post('/users/:id/reset-password', authorizePermission('Users', 'edit'), adminController.resetUserPassword);
router.post('/users/:id/invite', authorizePermission('Users', 'edit'), adminController.inviteUser);
router.get('/users/:id/login-history', authorizePermission('Users', 'view'), adminController.getUserLoginHistory);
router.post('/users/:id/revoke-sessions', authorizePermission('Users', 'edit'), adminController.revokeUserSessions);
router.delete('/users/:id', authorizePermission('Users', 'delete'), adminController.deleteUser);
router.get('/login-activity', authorizePermission('Users', 'view'), adminController.getAllLoginActivity);

export default router;
