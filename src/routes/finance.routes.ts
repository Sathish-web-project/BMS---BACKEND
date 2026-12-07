import { Router } from 'express';
import { financeController } from '../controllers/finance.controller';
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

// Public webhook route (verified via x-razorpay-signature HMAC-SHA256)
router.post('/payments/razorpay/webhook', financeController.handleRazorpayWebhook);

router.use(authenticateJWT);

// Expenses
router.get('/expenses', authorizePermission('Expenses', 'view'), financeController.getExpenses);
router.post('/expenses', authorizePermission('Expenses', 'create'), financeController.createExpense);
router.post('/expenses/extract-receipt', authorizePermission('Expenses', 'create'), upload.single('receipt'), financeController.extractReceipt);
router.put('/expenses/:id', authorizePermission('Expenses', 'edit'), financeController.updateExpense);
router.post('/expenses/:id/approve', authorizePermission('Expenses', 'approve'), financeController.approveExpense);
router.post('/expenses/:id/receipt', authorizePermission('Expenses', 'edit'), upload.single('receipt'), financeController.uploadExpenseReceipt);
router.delete('/expenses/:id', authorizePermission('Expenses', 'delete'), financeController.deleteExpense);

// Invoices
router.get('/invoices', authorizePermission('Invoice', 'view'), financeController.getInvoices);
router.post('/invoices', authorizePermission('Invoice', 'create'), financeController.createInvoice);
router.post('/invoices/ai-from-project', authorizePermission('Invoice', 'create'), financeController.aiGenerateInvoiceFromProject);
router.put('/invoices/:id', authorizePermission('Invoice', 'edit'), financeController.updateInvoice);
router.post('/invoices/:id/send', authorizePermission('Invoice', 'edit'), financeController.sendInvoice);
router.post('/invoices/:id/duplicate', authorizePermission('Invoice', 'create'), financeController.duplicateInvoice);
router.post('/invoices/:id/remind', authorizePermission('Invoice', 'edit'), financeController.remindInvoice);
router.post('/invoices/:id/cancel', authorizePermission('Invoice', 'edit'), financeController.cancelInvoice);
router.delete('/invoices/:id', authorizePermission('Invoice', 'delete'), financeController.deleteInvoice);

// Payments
router.get('/payments/gateway-config', authorizePermission('Payment', 'view'), financeController.getPaymentGatewayConfig);
router.post('/payments/razorpay/order', authorizePermission('Payment', 'create'), financeController.createRazorpayOrder);
router.post('/payments/razorpay/verify', authorizePermission('Payment', 'create'), financeController.verifyRazorpayPayment);
router.get('/payments', authorizePermission('Payment', 'view'), financeController.getPayments);
router.post('/payments', authorizePermission('Payment', 'create'), financeController.createPayment);
router.put('/payments/:id', authorizePermission('Payment', 'edit'), financeController.updatePayment);
router.delete('/payments/:id', authorizePermission('Payment', 'delete'), financeController.deletePayment);
router.post('/payments/:id/refund', authorizePermission('Payment', 'approve'), financeController.refundPayment);

export default router;
