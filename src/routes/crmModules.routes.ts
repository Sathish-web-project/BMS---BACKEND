import { Router } from 'express';
import { crmModulesController } from '../controllers/crmModules.controller';
import { portfolioController } from '../controllers/portfolio.controller';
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

const ALLOWED_PORTFOLIO_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'application/pdf',
]);

const portfolioUpload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_PORTFOLIO_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type (${file.mimetype}). Allowed: PNG, JPG, WEBP, GIF, SVG, MP4, WEBM, PDF.`));
    }
  },
});

// ================= PUBLIC PORTFOLIO WEBSITE API (NO AUTH, SANITIZED) =================
router.get('/public/portfolio', portfolioController.getPublicPortfolio);
router.get('/public/portfolio/:idOrSlug', portfolioController.getPublicPortfolioDetail);
router.post('/public/portfolio/:id/track', portfolioController.trackPublicEvent);
router.post('/public/portfolio/:id/enquiry', portfolioController.submitPublicEnquiry);

router.use(authenticateJWT);

// Services
router.get('/services', authorizePermission('Services', 'view'), crmModulesController.getServices);
router.post('/services', authorizePermission('Services', 'create'), crmModulesController.createService);
router.post('/services/ai-assist', authorizePermission('Services', 'create'), crmModulesController.aiServiceAssist);
router.put('/services/:id', authorizePermission('Services', 'edit'), crmModulesController.updateService);
router.delete('/services/:id', authorizePermission('Services', 'delete'), crmModulesController.deleteService);
router.post('/services/:id/image', authorizePermission('Services', 'edit'), upload.single('image'), crmModulesController.uploadServiceImage);

// Service Categories, Packages, Proposals & Activities
router.get('/service-categories', authorizePermission('Services', 'view'), crmModulesController.getServiceCategories);
router.post('/service-categories', authorizePermission('Services', 'manage'), crmModulesController.createServiceCategory);
router.put('/service-categories/:id', authorizePermission('Services', 'manage'), crmModulesController.updateServiceCategory);
router.delete('/service-categories/:id', authorizePermission('Services', 'manage'), crmModulesController.deleteServiceCategory);

router.get('/service-packages', authorizePermission('Services', 'view'), crmModulesController.getServicePackages);
router.post('/service-packages', authorizePermission('Services', 'create'), crmModulesController.createServicePackage);
router.put('/service-packages/:id', authorizePermission('Services', 'edit'), crmModulesController.updateServicePackage);
router.delete('/service-packages/:id', authorizePermission('Services', 'delete'), crmModulesController.deleteServicePackage);

router.get('/service-proposals', authorizePermission('Services', 'view'), crmModulesController.getServiceProposals);
router.post('/service-proposals', authorizePermission('Services', 'create'), crmModulesController.createServiceProposal);
router.put('/service-proposals/:id', authorizePermission('Services', 'edit'), crmModulesController.updateServiceProposal);
router.delete('/service-proposals/:id', authorizePermission('Services', 'delete'), crmModulesController.deleteServiceProposal);
router.post('/service-proposals/:id/send-email', authorizePermission('Services', 'edit'), crmModulesController.sendServiceProposalEmail);
router.post('/service-proposals/:id/convert', authorizePermission('Services', 'approve'), crmModulesController.convertProposalToWorkflow);

router.get('/service-activities', authorizePermission('Services', 'view'), crmModulesController.getServiceActivities);

// Portfolio (Advanced Portfolio Management System)
router.get('/portfolio', authorizePermission('Portfolio', 'view'), portfolioController.getPortfolio);
router.post('/portfolio', authorizePermission('Portfolio', 'create'), portfolioController.createPortfolio);
router.get('/portfolio/importable-projects', authorizePermission('Portfolio', 'view'), portfolioController.getImportableProjects);
router.post('/portfolio/import-project', authorizePermission('Portfolio', 'create'), portfolioController.importCompletedProject);
router.post('/portfolio/featured/reorder', authorizePermission('Portfolio', 'edit'), portfolioController.reorderFeaturedPortfolio);
router.post('/portfolio/ai-assist', authorizePermission('Portfolio', 'create'), portfolioController.aiPortfolioAssist);
router.get('/portfolio/ai-conversations', authorizePermission('Portfolio', 'view'), portfolioController.getAiConversations);
router.post('/portfolio/ai-conversations', authorizePermission('Portfolio', 'create'), portfolioController.saveAiConversation);
router.get('/portfolio-analytics', authorizePermission('Portfolio', 'view'), portfolioController.getAnalytics);
router.get('/portfolio-activities', authorizePermission('Portfolio', 'view'), portfolioController.getActivities);
router.get('/portfolio-notifications', authorizePermission('Portfolio', 'view'), portfolioController.getNotifications);
router.put('/portfolio-notifications/:id', authorizePermission('Portfolio', 'edit'), portfolioController.updateNotification);
router.get('/portfolio-settings', authorizePermission('Portfolio', 'view'), portfolioController.getSettings);
router.put('/portfolio-settings', authorizePermission('Portfolio', 'manage'), portfolioController.updateSettings);
router.get('/portfolio-media', authorizePermission('Portfolio', 'view'), portfolioController.getAllMedia);
router.get('/portfolio-categories', authorizePermission('Portfolio', 'view'), portfolioController.getCategories);
router.post('/portfolio-categories', authorizePermission('Portfolio', 'manage'), portfolioController.createCategory);
router.post('/portfolio-categories/reorder', authorizePermission('Portfolio', 'manage'), portfolioController.reorderCategories);
router.put('/portfolio-categories/:id', authorizePermission('Portfolio', 'manage'), portfolioController.updateCategory);
router.delete('/portfolio-categories/:id', authorizePermission('Portfolio', 'manage'), portfolioController.deleteCategory);
router.get('/portfolio-case-studies', authorizePermission('Portfolio', 'view'), portfolioController.getCaseStudies);
router.post('/portfolio-case-studies', authorizePermission('Portfolio', 'create'), portfolioController.createCaseStudy);
router.put('/portfolio-case-studies/:id', authorizePermission('Portfolio', 'edit'), portfolioController.updateCaseStudy);
router.delete('/portfolio-case-studies/:id', authorizePermission('Portfolio', 'delete'), portfolioController.deleteCaseStudy);
router.put('/portfolio/:id', authorizePermission('Portfolio', 'edit'), portfolioController.updatePortfolio);
router.delete('/portfolio/:id', authorizePermission('Portfolio', 'delete'), portfolioController.deletePortfolio);
router.post('/portfolio/:id/duplicate', authorizePermission('Portfolio', 'create'), portfolioController.duplicatePortfolio);
router.post('/portfolio/:id/workflow', authorizePermission('Portfolio', 'approve'), portfolioController.transitionWorkflow);
router.post('/portfolio/:id/track-preview', authorizePermission('Portfolio', 'view'), portfolioController.trackInternalPreview);
router.post('/portfolio/:id/media', authorizePermission('Portfolio', 'edit'), portfolioUpload.array('files', 12), portfolioController.uploadPortfolioMedia);
router.put('/portfolio/:id/media', authorizePermission('Portfolio', 'edit'), portfolioController.updatePortfolioMedia);
router.post('/portfolio/:id/prep-task', authorizePermission('Portfolio', 'edit'), portfolioController.createPrepTask);
router.post('/portfolio/:id/share', authorizePermission('Portfolio', 'view'), portfolioController.shareWithSalesEntity);

// Clients
router.get('/clients', authorizeAnyPermission(['Client Management', 'Contacts'], 'view'), crmModulesController.getClients);
router.post('/clients', authorizeAnyPermission(['Client Management', 'Contacts'], 'create'), crmModulesController.createClient);
router.post('/clients/ai-insights', authorizeAnyPermission(['Client Management', 'Contacts'], 'view'), crmModulesController.aiClientInsights);
router.put('/clients/:id', authorizeAnyPermission(['Client Management', 'Contacts'], 'edit'), crmModulesController.updateClient);
router.delete('/clients/:id', authorizeAnyPermission(['Client Management', 'Contacts'], 'delete'), crmModulesController.deleteClient);
router.post('/clients/:id/documents', authorizeAnyPermission(['Client Management', 'Contacts'], 'edit'), upload.array('files', 10), crmModulesController.uploadClientDocuments);

// Pipeline Deals
router.get('/deals', authorizeAnyPermission(['Leads', 'Client Management'], 'view'), crmModulesController.getPipelineDeals);
router.post('/deals', authorizeAnyPermission(['Leads', 'Client Management'], 'create'), crmModulesController.createPipelineDeal);
router.put('/deals/:id', authorizeAnyPermission(['Leads', 'Client Management'], 'edit'), crmModulesController.updatePipelineDeal);
router.delete('/deals/:id', authorizeAnyPermission(['Leads', 'Client Management'], 'delete'), crmModulesController.deletePipelineDeal);
router.post('/deals/:id/win-automation', authorizeAnyPermission(['Leads', 'Client Management'], 'approve'), crmModulesController.winDealAutomation);

// Notifications & Preferences
router.get('/notifications', authorizePermission('Notifications', 'view'), crmModulesController.getAllNotifications);
router.post('/notifications', authorizePermission('Notifications', 'create'), crmModulesController.createNotificationItem);
router.put('/notifications/bulk-status', authorizePermission('Notifications', 'edit'), crmModulesController.bulkUpdateNotificationStatus);
router.post('/notifications/bulk-delete', authorizePermission('Notifications', 'delete'), crmModulesController.bulkDeleteNotifications);
router.put('/notifications/:id/status', authorizePermission('Notifications', 'edit'), crmModulesController.updateNotificationStatus);
router.delete('/notifications/:id', authorizePermission('Notifications', 'delete'), crmModulesController.deleteNotificationItem);
router.get('/notification-preferences', authorizePermission('Notifications', 'view'), crmModulesController.getNotificationPreferences);
router.put('/notification-preferences', authorizePermission('Notifications', 'manage'), crmModulesController.saveNotificationPreferences);

export default router;
