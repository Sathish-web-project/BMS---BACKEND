import { Router } from 'express';
import { settingsController } from '../controllers/settings.controller';
import { authenticateJWT } from '../middleware/auth.middleware';
import { authorizePermission, authorizeAnyPermission } from '../middleware/rbac.middleware';

const router = Router();

router.use(authenticateJWT);

// Company (read allowed for authenticated branding display; updates require Settings edit)
router.get('/company', settingsController.getCompanySettings.bind(settingsController));
router.put('/company', authorizePermission('Settings', 'edit'), settingsController.updateCompanySettings.bind(settingsController));
router.post('/company/branches', authorizePermission('Settings', 'edit'), settingsController.saveCompanyBranch.bind(settingsController));
router.put('/company/branches/:id', authorizePermission('Settings', 'edit'), settingsController.saveCompanyBranch.bind(settingsController));
router.delete('/company/branches/:id', authorizePermission('Settings', 'manage'), settingsController.deleteCompanyBranch.bind(settingsController));

// Users & Roles + Client Portal helpers
router.get('/roles', authorizeAnyPermission(['Roles & Permission', 'Settings'], 'view'), settingsController.getSettingsRoles.bind(settingsController));
router.get('/client-portal', authorizePermission('Settings', 'view'), settingsController.getClientPortalSettings.bind(settingsController));
router.put('/client-portal', authorizePermission('Settings', 'manage'), settingsController.updateClientPortalSettings.bind(settingsController));

// Integrations
router.get('/integrations', authorizePermission('Settings', 'view'), settingsController.getIntegrations.bind(settingsController));
router.put('/integrations/:id/connect', authorizePermission('Settings', 'edit'), settingsController.connectIntegration.bind(settingsController));
router.post('/integrations/:id/disconnect', authorizePermission('Settings', 'edit'), settingsController.disconnectIntegration.bind(settingsController));
router.post('/integrations/:id/test', authorizePermission('Settings', 'view'), settingsController.testIntegration.bind(settingsController));

// Billing
router.get('/billing', authorizeAnyPermission(['Settings', 'Invoice', 'Payment'], 'view'), settingsController.getBilling.bind(settingsController));
router.get('/billing/dashboard', authorizeAnyPermission(['Settings', 'Invoice', 'Payment'], 'view'), settingsController.getBillingDashboard.bind(settingsController));
router.put('/billing/info', authorizeAnyPermission(['Settings', 'Invoice'], 'edit'), settingsController.updateBillingInfo.bind(settingsController));
router.put('/billing/plan', authorizePermission('Settings', 'manage'), settingsController.updateSubscriptionPlan.bind(settingsController));
router.post('/billing/plan/upgrade-order', authorizePermission('Settings', 'manage'), settingsController.createSubscriptionUpgradeOrder.bind(settingsController));
router.post('/billing/plan/verify-upgrade', authorizePermission('Settings', 'manage'), settingsController.verifySubscriptionUpgradePayment.bind(settingsController));
router.post('/billing/subscription-status', authorizePermission('Settings', 'manage'), settingsController.updateSubscriptionStatus.bind(settingsController));
router.put('/billing/razorpay', authorizePermission('Settings', 'manage'), settingsController.updateRazorpayGatewayConfig.bind(settingsController));
router.put('/billing/upi', authorizePermission('Settings', 'manage'), settingsController.updateUpiAppsConfig.bind(settingsController));
router.post('/billing/payment-methods', authorizePermission('Settings', 'manage'), settingsController.addPaymentMethod.bind(settingsController));
router.put('/billing/payment-methods/:id/toggle', authorizePermission('Settings', 'manage'), settingsController.togglePaymentMethod.bind(settingsController));
router.put('/billing/payment-methods/:id/default', authorizePermission('Settings', 'manage'), settingsController.setDefaultPaymentMethod.bind(settingsController));
router.delete('/billing/payment-methods/:id', authorizePermission('Settings', 'manage'), settingsController.removePaymentMethod.bind(settingsController));
router.post('/billing/clients/adjustments', authorizeAnyPermission(['Settings', 'Invoice', 'Payment'], 'create'), settingsController.addClientAdjustment.bind(settingsController));
router.put('/billing/reminders', authorizeAnyPermission(['Settings', 'Invoice'], 'edit'), settingsController.updateBillingReminders.bind(settingsController));
router.post('/billing/reminders/run', authorizeAnyPermission(['Settings', 'Invoice', 'Payment'], 'edit'), settingsController.runBillingReminders.bind(settingsController));

// Security
router.get('/security', authorizePermission('Settings', 'view'), settingsController.getSecuritySettings.bind(settingsController));
router.put('/security', authorizePermission('Settings', 'manage'), settingsController.updateSecuritySettings.bind(settingsController));
router.post('/security/recovery-codes', authorizePermission('Settings', 'view'), settingsController.generateRecoveryCodes.bind(settingsController));
router.delete('/sessions/:id', authorizePermission('Settings', 'manage'), settingsController.revokeSession.bind(settingsController));

// API Keys & Webhooks
router.get('/api-keys', authorizePermission('Settings', 'view'), settingsController.getApiKeys.bind(settingsController));
router.post('/api-keys', authorizePermission('Settings', 'manage'), settingsController.createApiKey.bind(settingsController));
router.post('/api-keys/:id/regenerate', authorizePermission('Settings', 'manage'), settingsController.regenerateApiKey.bind(settingsController));
router.delete('/api-keys/:id', authorizePermission('Settings', 'manage'), settingsController.revokeApiKey.bind(settingsController));
router.put('/webhooks', authorizePermission('Settings', 'manage'), settingsController.updateWebhookConfig.bind(settingsController));
router.post('/webhooks/test', authorizePermission('Settings', 'manage'), settingsController.testWebhookDelivery.bind(settingsController));
router.post('/webhooks/retry/:deliveryId', authorizePermission('Settings', 'manage'), settingsController.retryWebhookDelivery.bind(settingsController));

export default router;
