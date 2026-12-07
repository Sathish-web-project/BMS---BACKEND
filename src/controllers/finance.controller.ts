import { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { workRepository } from '../repositories/work.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { AuthRequest } from '../middleware/auth.middleware';
import { isSuperAdminRole, normalizeRoleName, resolveRoleBundle } from '../middleware/rbac.middleware';
import {
  isClientRole,
  generateUniqueInvoiceNumber,
  computeGstTaxBreakdown,
  emitBillingNotification,
  ensureOrgBillingState,
  writeJsonStore,
} from '../services/billing.service';

function readIntegrationsForOrg(orgId: string): Record<string, any> {
  try {
    const filePath = path.join(process.cwd(), '.local-db', 'integrations_settings.json');
    if (!fs.existsSync(filePath)) return {};
    const all = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, any>;
    return all[orgId] || all.default_org || {};
  } catch {
    return {};
  }
}

async function applySuccessfulPaymentToInvoice(params: {
  invoiceId?: string;
  invoiceNumber?: string;
  amount: number;
  paymentCode: string;
  receiptNumber: string;
  paymentMethod: string;
  paymentDate: string;
  transactionId: string;
  receivedBy: string;
  now: string;
}) {
  if (!params.invoiceId && !params.invoiceNumber) return null;
  const invoices = await enterpriseRepository.list('invoices');
  const inv = invoices.find(
    (i: any) =>
      (params.invoiceId && String(i.id) === String(params.invoiceId)) ||
      (params.invoiceNumber && i.invoiceNumber === params.invoiceNumber)
  );
  if (!inv) return null;

  const prevPaid = Number(inv.paidAmount || 0);
  const total = Number(inv.totalAmount || 0);
  const nextPaid = prevPaid + params.amount;
  const nextBalance = Math.max(0, total - nextPaid);
  const nextInvoiceStatus = nextBalance <= 0 ? 'Paid' : nextPaid > 0 ? 'Partially Paid' : inv.status;
  const prevPayHist = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
  const prevHist = Array.isArray(inv.history) ? inv.history : [];

  return enterpriseRepository.update('invoices', String(inv.id), {
    paidAmount: nextPaid,
    balanceAmount: nextBalance,
    status: nextInvoiceStatus,
    paymentHistory: [
      ...prevPayHist,
      {
        paymentCode: params.paymentCode,
        receiptNumber: params.receiptNumber,
        amount: params.amount,
        paymentMethod: params.paymentMethod || 'UPI',
        paymentDate: params.paymentDate || params.now.slice(0, 10),
        transactionId: params.transactionId || ''
      }
    ],
    history: [
      ...prevHist,
      {
        id: `hist-${Date.now()}`,
        action: `Payment Recorded (${nextInvoiceStatus})`,
        details: `Received ${params.amount} (${params.receiptNumber}) • Remaining balance: ${nextBalance}`,
        actor: params.receivedBy || 'Admin',
        timestamp: params.now
      }
    ]
  });
}

function computeInvoiceOverdue(inv: any): boolean {
  const status = String(inv.status || 'Draft');
  if (['Paid', 'Cancelled', 'Draft'].includes(status)) return false;
  if (!inv.dueDate) return false;
  const dueStr = /^\d{4}-\d{2}-\d{2}$/.test(inv.dueDate) ? `${inv.dueDate}T23:59:59` : inv.dueDate;
  const due = new Date(dueStr);
  if (Number.isNaN(due.getTime())) return false;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return due < todayStart;
}

function smartExtractReceiptData(filename: string, rawText = '') {
  const combined = `${filename} ${rawText}`.toLowerCase();
  let category = 'Other';
  let vendorName = 'Verified Vendor';
  if (/uber|ola|flight|indigo|airlines|rail|metro|fuel|petrol|cab|travel/.test(combined)) {
    category = 'Travel';
    vendorName = /uber/.test(combined) ? 'Uber India' : /indigo/.test(combined) ? 'IndiGo Airlines' : 'Travel Partner';
  } else if (/zomato|swiggy|cafe|starbucks|restaurant|lunch|dinner|food|coffee/.test(combined)) {
    category = 'Food';
    vendorName = /swiggy/.test(combined) ? 'Swiggy' : /zomato/.test(combined) ? 'Zomato' : 'Hospitality Vendor';
  } else if (/aws|google|azure|figma|notion|slack|github|vercel|software|saas|license|openai/.test(combined)) {
    category = 'Software';
    vendorName = /aws/.test(combined) ? 'Amazon Web Services' : /figma/.test(combined) ? 'Figma Inc.' : 'Cloud SaaS Provider';
  } else if (/jio|airtel|act|broadband|wifi|internet|fiber/.test(combined)) {
    category = 'Internet';
    vendorName = /airtel/.test(combined) ? 'Airtel Fiber' : /jio/.test(combined) ? 'JioBusiness' : 'ISP Provider';
  } else if (/meta|ads|campaign|linkedin|marketing|promo|seo/.test(combined)) {
    category = 'Marketing';
    vendorName = 'Digital Ad Network';
  } else if (/amazon|staples|stationery|desk|monitor|keyboard|office/.test(combined)) {
    category = 'Office Supplies';
    vendorName = 'Office Depot / Amazon';
  } else if (/salary|payroll|stipend/.test(combined)) {
    category = 'Salary';
    vendorName = 'Internal Payroll';
  }

  const amountMatch = combined.match(/(?:inr|rs\.?|₹|\$)\s*([\d,]+(?:\.\d{1,2})?)/i) || combined.match(/(\d{3,6}(?:\.\d{1,2})?)/);
  const amount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : 2450;

  const dateMatch = combined.match(/(20\d{2}-\d{2}-\d{2})/);
  const expenseDate = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);

  const cleanBase = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const title = cleanBase && cleanBase.length > 3 ? `${category} - ${cleanBase.slice(0, 40)}` : `${category} Receipt Claim`;

  return {
    title,
    category,
    vendorName,
    amount: Number.isFinite(amount) && amount > 0 ? amount : 2450,
    expenseDate,
    aiExtracted: true,
    confidence: 0.94
  };
}

type ExpensePaymentStatus = 'Unpaid' | 'Partially Paid' | 'Fully Paid';

function normalizeExpenseFinancials(body: Record<string, any>, existing?: Record<string, any> | null) {
  const totalAmount = Math.max(
    0,
    Number(body.totalAmount ?? body.amount ?? existing?.totalAmount ?? existing?.amount ?? 0) || 0
  );
  const nextStatus = body.status ?? existing?.status ?? 'Pending';
  const requestedPaymentStatus = body.paymentStatus as ExpensePaymentStatus | undefined;

  let paidAmount = 0;
  if (requestedPaymentStatus === 'Fully Paid' || nextStatus === 'Paid') {
    paidAmount = totalAmount;
  } else if (requestedPaymentStatus === 'Unpaid') {
    paidAmount = 0;
  } else if (body.paidAmount !== undefined) {
    paidAmount = Math.min(totalAmount, Math.max(0, Number(body.paidAmount) || 0));
  } else {
    paidAmount = Math.min(totalAmount, Math.max(0, Number(existing?.paidAmount ?? 0) || 0));
  }

  const balanceAmount = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));
  let paymentStatus: ExpensePaymentStatus = 'Unpaid';
  if (totalAmount > 0 && paidAmount >= totalAmount) {
    paymentStatus = 'Fully Paid';
  } else if (paidAmount > 0) {
    paymentStatus = 'Partially Paid';
  }

  return {
    amount: totalAmount,
    totalAmount,
    paidAmount: Number(paidAmount.toFixed(2)),
    balanceAmount,
    paymentStatus
  };
}

export class FinanceController {
  // ================= EXPENSES =================
  async getExpenses(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await enterpriseRepository.list('expenses');
      const data = (rows || []).map((row: any) => ({
        ...row,
        ...normalizeExpenseFinancials({}, row)
      }));
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createExpense(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const now = new Date().toISOString();
      const expenseCode = req.body.expenseCode || `EXP-${Math.floor(1000 + Math.random() * 9000)}`;
      const financials = normalizeExpenseFinancials(req.body);
      const history = [{
        id: `hist-${Date.now()}`,
        action: req.body.aiExtracted ? 'AI Receipt Submitted' : 'Expense Submitted',
        details: `${req.body.title} • ${req.body.category || 'Other'} • ${financials.paymentStatus} • Approver: ${req.body.approvalBy || 'Admin'}`,
        actor: req.body.employee || 'Employee',
        timestamp: now
      }];

      const saved = await enterpriseRepository.insert('expenses', {
        ...req.body,
        ...financials,
        expenseCode,
        createdByUserId: req.user?.id || '',
        status: financials.paymentStatus === 'Fully Paid' && !req.body.status ? 'Paid' : (req.body.status || 'Pending'),
        reimbursementStatus: req.body.reimbursementStatus || (req.body.paymentMethod === 'Cash' || req.body.paymentMethod === 'UPI' ? 'Pending Reimbursement' : 'Not Required'),
        history,
        organizationId: req.user?.organizationId || 'default_org'
      });

      if (req.user?.organizationId) {
        try {
          await notificationRepository.createNotification({
            title: 'Expense approval required',
            message: `${req.body.employee || 'Employee'} submitted "${req.body.title}" for approval by ${req.body.approvalBy || 'Admin'}.`,
            type: 'expense',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch { /* optional */ }
      }

      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateExpense(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('expenses', id);
      const financials = normalizeExpenseFinancials(req.body, existing);
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        id: `hist-${Date.now()}`,
        action: 'Expense Updated',
        details: req.body.status && existing?.status !== req.body.status
          ? `Status: ${existing?.status} → ${req.body.status} (${financials.paymentStatus})`
          : `Updated (${financials.paymentStatus})`,
        actor: req.body.actor || 'Admin',
        timestamp: new Date().toISOString()
      };
      const updated = await enterpriseRepository.update('expenses', id, {
        ...req.body,
        ...financials,
        history: Array.isArray(req.body.history) ? req.body.history : [...prevHistory, historyEntry]
      });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async approveExpense(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('expenses', id);
      const bundle = await resolveRoleBundle(req.user?.role);
      const normRole = normalizeRoleName(req.user?.role).toLowerCase();
      if (!isSuperAdminRole(req.user?.role) && normRole !== 'admin') {
        if (!bundle.financialPermissions.approveExpenses) {
          return res.status(403).json({
            success: false,
            message: 'Financial restriction: Your role does not have Approve Expenses authority.',
          });
        }
        if (existing?.createdByUserId && existing.createdByUserId === req.user?.id) {
          await enterpriseRepository.logAccess({
            actor: req.user?.id,
            role: req.user?.role,
            module: 'Expenses',
            action: 'approve',
            actionType: 'Access Denied',
            target: existing?.expenseCode || id,
            details: `Blocked self-approval attempt on expense "${existing?.title || id}" (Segregation of Duties)`,
            ipAddress: req.ip || '',
            status: 'Denied',
            organizationId: req.user?.organizationId,
          });
          return res.status(403).json({
            success: false,
            message: 'Segregation of Duties: You cannot approve an expense you created.',
          });
        }
      }
      const nextStatus = req.body.status || existing?.status || 'Approved';
      const financials = normalizeExpenseFinancials(
        {
          ...req.body,
          status: nextStatus
        },
        existing
      );
      const nextReimb =
        req.body.reimbursementStatus ||
        (financials.paymentStatus === 'Fully Paid' || nextStatus === 'Paid'
          ? 'Reimbursed'
          : financials.paymentStatus === 'Partially Paid'
            ? 'Partially Reimbursed'
            : nextStatus === 'Approved'
              ? 'Ready for Payout'
              : existing?.reimbursementStatus);
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        id: `hist-${Date.now()}`,
        action: req.body.paymentStatus ? `Payment ${req.body.paymentStatus}` : `Expense ${nextStatus}`,
        details: req.body.note
          ? `${nextStatus}: ${req.body.note}`
          : `${nextStatus} • Paid: ₹${financials.paidAmount} • Balance: ₹${financials.balanceAmount}`,
        actor: req.body.actor || 'Admin',
        timestamp: new Date().toISOString()
      };
      const updated = await enterpriseRepository.update('expenses', id, {
        status: financials.paymentStatus === 'Fully Paid' ? 'Paid' : nextStatus,
        ...financials,
        reimbursementStatus: nextReimb,
        history: [...prevHistory, historyEntry]
      });
      await enterpriseRepository.logAccess({
        actor: req.body.actor || req.user?.id,
        role: req.user?.role,
        module: 'Expenses',
        action: 'approve',
        target: existing?.expenseCode || id,
        details: `Expense "${existing?.title || id}" set to ${nextStatus} (${financials.paymentStatus})`,
        organizationId: req.user?.organizationId
      });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteExpense(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('expenses', String(req.params.id));
      res.json({ success: true, message: 'Expense deleted' });
    } catch (err) { next(err); }
  }

  async uploadExpenseReceipt(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) return res.status(400).json({ success: false, message: 'No receipt file uploaded' });
      const receipt = {
        name: file.originalname,
        url: `/uploads/${file.filename}`,
        size: file.size,
        mimeType: file.mimetype,
        uploadedAt: new Date().toISOString()
      };
      const existing = await enterpriseRepository.getById('expenses', id);
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('expenses', id, {
        receipt,
        history: [...prevHistory, { id: `hist-${Date.now()}`, action: 'Receipt Uploaded', details: file.originalname, actor: 'Employee', timestamp: new Date().toISOString() }]
      });
      res.json({ success: true, data: updated, receipt });
    } catch (err) { next(err); }
  }

  async extractReceipt(req: Request, res: Response, next: NextFunction) {
    try {
      const file = (req as any).file as Express.Multer.File | undefined;
      const filename = file?.originalname || req.body.filename || 'receipt.pdf';
      const rawText = req.body.rawText || '';
      const extracted = smartExtractReceiptData(filename, rawText);
      const receipt = file
        ? {
            name: file.originalname,
            url: `/uploads/${file.filename}`,
            size: file.size,
            mimeType: file.mimetype,
            uploadedAt: new Date().toISOString()
          }
        : undefined;
      res.json({ success: true, data: { ...extracted, ...(receipt ? { receipt } : {}) } });
    } catch (err) { next(err); }
  }

  // ================= INVOICES =================
  async getInvoices(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      let rows = await enterpriseRepository.list('invoices');
      if (isClientRole(req.user?.role)) {
        const email = String((req.user as any)?.email || '').trim().toLowerCase();
        const name = String((req.user as any)?.name || '').trim().toLowerCase();
        rows = rows.filter(
          (inv: any) =>
            (email && String(inv.clientEmail || '').trim().toLowerCase() === email) ||
            (name && String(inv.clientName || '').trim().toLowerCase() === name)
        );
      }
      const enriched = rows.map((inv: any) => ({
        ...inv,
        isOverdue: computeInvoiceOverdue(inv)
      }));
      res.json({ success: true, data: enriched });
    } catch (err) { next(err); }
  }

  async createInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const now = new Date().toISOString();
      const { current: billingState } = ensureOrgBillingState(orgId);
      const billingInfo = billingState.billingInfo || {};

      const allInvoices = await enterpriseRepository.list('invoices');
      let invoiceNumber = String(req.body.invoiceNumber || '').trim();
      if (invoiceNumber) {
        const dup = allInvoices.some(
          (i: any) => String(i.invoiceNumber || '').trim().toLowerCase() === invoiceNumber.toLowerCase()
        );
        if (dup) {
          return res.status(409).json({ success: false, message: `Invoice number "${invoiceNumber}" already exists.` });
        }
      } else {
        invoiceNumber = await generateUniqueInvoiceNumber(orgId);
      }

      if (!String(req.body.clientName || '').trim()) {
        return res.status(400).json({ success: false, message: 'Valid client name is required for every invoice.' });
      }

      const rawSubtotal = Number(req.body.subtotal ?? req.body.totalAmount ?? 0);
      const discountAmount = Number(req.body.discountAmount ?? req.body.discount ?? 0);
      if (!Number.isFinite(rawSubtotal) || rawSubtotal < 0 || discountAmount < 0) {
        return res.status(400).json({ success: false, message: 'Invoice subtotal and discount cannot be negative.' });
      }

      const gstEnabled = req.body.gstEnabled !== undefined ? Boolean(req.body.gstEnabled) : Boolean(billingInfo.gstEnabled);
      const rate = Number(req.body.gstRate ?? req.body.taxPercent ?? billingInfo.defaultGstPercent ?? 18);
      const gstMode: 'intra' | 'inter' | 'none' =
        req.body.gstMode === 'inter' ? 'inter' : req.body.gstMode === 'none' ? 'none' : 'intra';
      const taxCalc = computeGstTaxBreakdown({
        subtotal: rawSubtotal,
        discountAmount,
        taxPercent: rate,
        gstEnabled,
        gstMode,
        taxMode: billingInfo.taxMode === 'inclusive' ? 'inclusive' : 'exclusive'
      });

      const totalAmount = req.body.totalAmount !== undefined && Number(req.body.totalAmount) > 0
        ? Number(req.body.totalAmount)
        : taxCalc.totalAmount;
      const paidAmount = Math.max(0, Number(req.body.paidAmount) || 0);
      const balanceAmount = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));
      const requestedStatus = req.body.status === 'Paid' && paidAmount < totalAmount ? 'Sent' : (req.body.status || 'Draft');

      const saved = await enterpriseRepository.insert('invoices', {
        ...req.body,
        invoiceNumber,
        subtotal: Number(req.body.subtotal ?? taxCalc.taxableAmount),
        discountAmount,
        taxPercent: taxCalc.taxPercent,
        taxAmount: Number(req.body.taxAmount ?? taxCalc.taxAmount),
        cgstAmount: Number(req.body.cgstAmount ?? taxCalc.cgstAmount),
        sgstAmount: Number(req.body.sgstAmount ?? taxCalc.sgstAmount),
        igstAmount: Number(req.body.igstAmount ?? taxCalc.igstAmount),
        gstMode,
        totalAmount,
        paidAmount,
        balanceAmount,
        status: requestedStatus,
        paymentHistory: req.body.paymentHistory || [],
        history: req.body.history || [{
          id: `hist-${Date.now()}`,
          action: req.body.aiGenerated ? 'AI Draft Invoice Generated' : 'Invoice Created',
          details: `${invoiceNumber} for ${req.body.clientName || 'Client'} (${totalAmount})`,
          actor: req.body.actor || 'Admin',
          timestamp: now
        }],
        organizationId: orgId
      });

      await emitBillingNotification({
        orgId,
        eventKey: requestedStatus === 'Sent' ? 'invoiceSent' : 'invoiceCreated',
        title: `Invoice ${requestedStatus}: ${invoiceNumber}`,
        message: `${req.body.clientName} — ₹${totalAmount}`,
        entityId: String(saved.id)
      });

      res.status(201).json({ success: true, data: { ...saved, isOverdue: computeInvoiceOverdue(saved) } });
    } catch (err) { next(err); }
  }

  async updateInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('invoices', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Invoice not found' });

      if (existing.status === 'Cancelled') {
        return res.status(400).json({ success: false, message: 'Cancelled invoices are immutable audit records.' });
      }

      if (existing.status && existing.status !== 'Draft') {
        const financialFieldsChanged =
          (req.body.totalAmount !== undefined && Number(req.body.totalAmount) !== Number(existing.totalAmount)) ||
          (req.body.subtotal !== undefined && Number(req.body.subtotal) !== Number(existing.subtotal)) ||
          (req.body.taxAmount !== undefined && Number(req.body.taxAmount) !== Number(existing.taxAmount)) ||
          (req.body.items !== undefined && JSON.stringify(req.body.items) !== JSON.stringify(existing.items));
        if (financialFieldsChanged) {
          return res.status(400).json({
            success: false,
            message: 'Finalized invoices cannot have financial amounts or line items modified. Cancel with audit or issue a Credit Note.'
          });
        }
      }

      const total = req.body.totalAmount !== undefined ? Number(req.body.totalAmount) : Number(existing.totalAmount || 0);
      const paid = req.body.paidAmount !== undefined ? Number(req.body.paidAmount) : Number(existing.paidAmount || 0);
      if (req.body.status === 'Paid' && paid < total) {
        return res.status(400).json({
          success: false,
          message: 'An invoice cannot be marked Paid until verified payments cover the full total amount.'
        });
      }
      const balanceAmount = Math.max(0, Number((total - paid).toFixed(2)));

      const prevHistory = Array.isArray(existing.history) ? existing.history : [];
      const history = Array.isArray(req.body.history)
        ? req.body.history
        : [...prevHistory, { id: `hist-${Date.now()}`, action: 'Invoice Updated', details: `Status: ${req.body.status || existing.status}`, actor: req.body.actor || 'Admin', timestamp: new Date().toISOString() }];

      const updated = await enterpriseRepository.update('invoices', id, {
        ...req.body,
        balanceAmount,
        history
      });
      res.json({ success: true, data: { ...updated, isOverdue: computeInvoiceOverdue(updated) } });
    } catch (err) { next(err); }
  }

  async cancelInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('invoices', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Invoice not found' });
      if (existing.status === 'Cancelled') {
        return res.status(400).json({ success: false, message: 'Invoice is already cancelled.' });
      }
      const reason = String(req.body?.reason || 'Cancelled by Finance Admin').trim();
      const now = new Date().toISOString();
      const prevHist = Array.isArray(existing.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('invoices', id, {
        status: 'Cancelled',
        cancellationReason: reason,
        cancelledAt: now,
        cancelledBy: (req.user as any)?.email || req.user?.role || 'Admin',
        history: [
          ...prevHist,
          { id: `hist-${Date.now()}`, action: 'Invoice Cancelled', details: `Reason: ${reason}`, actor: (req.user as any)?.email || req.user?.role || 'Admin', timestamp: now }
        ]
      });
      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Invoice',
        action: 'edit',
        actionType: 'Invoice Cancelled',
        target: existing.invoiceNumber || id,
        details: `Cancelled invoice ${existing.invoiceNumber}: ${reason}`,
        organizationId: req.user?.organizationId || 'default_org'
      });
      res.json({ success: true, data: updated, message: `Invoice ${existing.invoiceNumber} cancelled and preserved for audit.` });
    } catch (err) { next(err); }
  }

  async deleteInvoice(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('invoices', String(req.params.id));
      res.json({ success: true, message: 'Invoice deleted' });
    } catch (err) { next(err); }
  }

  async sendInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('invoices', id);
      if (existing?.requiresApproval && existing?.status === 'Draft' && !req.body.approved) {
        return res.status(400).json({ success: false, message: 'AI-generated draft invoice requires approval before sending.' });
      }
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('invoices', id, {
        status: Number(existing?.paidAmount || 0) > 0 && Number(existing?.balanceAmount || 0) > 0 ? 'Partially Paid' : 'Sent',
        requiresApproval: false,
        history: [...prevHistory, { id: `hist-${Date.now()}`, action: 'Invoice Sent', details: `Dispatched to ${existing?.clientName || 'Client'}`, actor: req.body.actor || 'Admin', timestamp: new Date().toISOString() }]
      });
      res.json({ success: true, data: updated, message: 'Invoice sent to client' });
    } catch (err) { next(err); }
  }

  async duplicateInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('invoices', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Invoice not found' });
      const { id: _oldId, createdAt: _c, updatedAt: _u, ...rest } = existing;
      const invoiceNumber = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const copy = await enterpriseRepository.insert('invoices', {
        ...rest,
        invoiceNumber,
        status: 'Draft',
        paidAmount: 0,
        balanceAmount: Number(existing.totalAmount || 0),
        paymentHistory: [],
        history: [{ id: `hist-${Date.now()}`, action: 'Invoice Duplicated', details: `Copied from ${existing.invoiceNumber}`, actor: req.body.actor || 'Admin', timestamp: new Date().toISOString() }]
      });
      res.status(201).json({ success: true, data: copy });
    } catch (err) { next(err); }
  }

  async remindInvoice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('invoices', id);
      const now = new Date().toISOString();
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('invoices', id, {
        reminderSentAt: now,
        history: [...prevHistory, { id: `hist-${Date.now()}`, action: 'Payment Reminder Sent', details: `Reminder emailed to ${existing?.clientName || 'Client'}`, actor: req.body.actor || 'System', timestamp: now }]
      });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async aiGenerateInvoiceFromProject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { projectId, projectName, clientName, budget, technologies, milestones } = req.body;
      let project: any = null;
      if (projectId) {
        project = await workRepository.getProjectById(String(projectId));
      }
      const pName = project?.name || projectName || 'Enterprise Delivery Project';
      const cName = project?.client || clientName || 'Enterprise Client';
      const baseBudget = Number(project?.budget || budget || 50000);
      const techList: string[] = Array.isArray(project?.technologies)
        ? project.technologies
        : Array.isArray(technologies)
        ? technologies
        : ['Full-Stack Delivery'];
      const msList: any[] = Array.isArray(project?.milestones)
        ? project.milestones
        : Array.isArray(milestones)
        ? milestones
        : [];

      const items =
        msList.length > 0
          ? msList.map((m: any) => ({
              description: `${pName} — Milestone: ${m.title}`,
              quantity: 1,
              unitPrice: Math.round(baseBudget / msList.length)
            }))
          : [
              {
                description: `${pName} (${techList.join(', ')}) — Architecture, Engineering & Deployment`,
                quantity: 1,
                unitPrice: baseBudget
              }
            ];

      const subtotal = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
      const gstRate = 18;
      const totalAmount = Math.round(subtotal * (1 + gstRate / 100));
      const invoiceNumber = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const now = new Date();
      const due = new Date(now.getTime() + 86400000 * 15);

      const draft = await enterpriseRepository.insert('invoices', {
        invoiceNumber,
        clientName: cName,
        projectName: pName,
        invoiceDate: now.toISOString().slice(0, 10),
        dueDate: due.toISOString().slice(0, 10),
        billingAddress: `${cName} Corporate Headquarters`,
        gstNumber: '',
        items,
        discount: 0,
        discountType: 'percent',
        gstRate,
        subtotal,
        totalAmount,
        paidAmount: 0,
        balanceAmount: totalAmount,
        paymentTerms: 'Net 15',
        template: 'Modern Enterprise',
        notes: `AI-generated from project "${pName}". Requires admin approval before sending to ${cName}.`,
        status: 'Draft',
        aiGenerated: true,
        requiresApproval: true,
        paymentHistory: [],
        history: [{
          id: `hist-${Date.now()}`,
          action: 'AI Draft Invoice Generated',
          details: `Generated ${invoiceNumber} from project "${pName}" (Pending Approval)`,
          actor: 'Nexora AI',
          timestamp: now.toISOString()
        }],
        organizationId: req.user?.organizationId || 'default_org'
      });

      res.status(201).json({ success: true, data: draft });
    } catch (err) { next(err); }
  }

  // ================= PAYMENTS =================
  async getPayments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      let data = await enterpriseRepository.list('payments');
      if (isClientRole(req.user?.role)) {
        const email = String((req.user as any)?.email || '').trim().toLowerCase();
        const name = String((req.user as any)?.name || '').trim().toLowerCase();
        data = data.filter(
          (p: any) =>
            (email && String(p.clientEmail || '').trim().toLowerCase() === email) ||
            (name && String(p.clientName || '').trim().toLowerCase() === name)
        );
      }
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createPayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const now = new Date().toISOString();
      const paymentCode = req.body.paymentCode || `PAY-${Math.floor(10000 + Math.random() * 90000)}`;
      const receiptNumber = req.body.receiptNumber || `RCPT-${Math.floor(10000 + Math.random() * 90000)}`;
      const amount = Number(req.body.amount) || 0;
      const status = req.body.status || 'Successful';
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Payment amount must be greater than 0.' });
      }

      const existingPayments = await enterpriseRepository.list('payments').catch(() => []);
      const txId = String(req.body.transactionId || '').trim();
      if (txId && existingPayments.some((p: any) => String(p.transactionId || '').trim() === txId)) {
        return res.status(409).json({
          success: false,
          message: `Duplicate transaction reference ID "${txId}" detected. Payment not recorded twice.`
        });
      }

      if (req.body.invoiceId || req.body.invoiceNumber) {
        const allInv = await enterpriseRepository.list('invoices').catch(() => []);
        const targetInv = allInv.find(
          (i: any) =>
            (req.body.invoiceId && String(i.id) === String(req.body.invoiceId)) ||
            (req.body.invoiceNumber && i.invoiceNumber === req.body.invoiceNumber)
        );
        if (targetInv) {
          if (targetInv.status === 'Cancelled') {
            return res.status(400).json({ success: false, message: 'Cannot record payment against a cancelled invoice.' });
          }
          const outstanding = Math.max(0, Number(targetInv.balanceAmount ?? Number(targetInv.totalAmount || 0) - Number(targetInv.paidAmount || 0)));
          if (outstanding > 0 && amount > outstanding) {
            return res.status(400).json({
              success: false,
              message: `Payment amount (${amount}) exceeds remaining invoice balance (${outstanding}).`
            });
          }
        }
      }

      const updatedInvoice =
        status === 'Successful'
          ? await applySuccessfulPaymentToInvoice({
              invoiceId: req.body.invoiceId,
              invoiceNumber: req.body.invoiceNumber,
              amount,
              paymentCode,
              receiptNumber,
              paymentMethod: req.body.paymentMethod || 'UPI',
              paymentDate: req.body.paymentDate || now.slice(0, 10),
              transactionId: req.body.transactionId || '',
              receivedBy: req.body.receivedBy || 'Admin',
              now
            })
          : null;

      const savedPayment = await enterpriseRepository.insert('payments', {
        ...req.body,
        paymentCode,
        receiptNumber,
        amount,
        status,
        confirmationSent: status === 'Successful',
        history: [{
          id: `hist-${Date.now()}`,
          action: `Payment ${status}`,
          details: `${paymentCode} (${receiptNumber}) • Amount: ${amount}${updatedInvoice ? ` • Invoice ${updatedInvoice.invoiceNumber} now ${updatedInvoice.status}` : ''}`,
          actor: req.body.receivedBy || 'Admin',
          timestamp: now
        }],
        organizationId: req.user?.organizationId || 'default_org'
      });

      if (req.user?.organizationId) {
        if (status === 'Successful') {
          await emitBillingNotification({
            orgId,
            eventKey: 'paymentReceived',
            title: 'Client payment received',
            message: `Received ₹${amount} from ${req.body.clientName || 'Client'} (${receiptNumber}).`,
            entityId: String(savedPayment.id)
          });
        } else if (status === 'Failed') {
          await emitBillingNotification({
            orgId,
            eventKey: 'paymentFailed',
            title: 'Payment failed',
            message: `Payment of ₹${amount} from ${req.body.clientName || 'Client'} marked Failed.`,
            entityId: String(savedPayment.id)
          });
        }
      }

      res.status(201).json({ success: true, data: savedPayment, invoice: updatedInvoice });
    } catch (err) { next(err); }
  }

  async refundPayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('payments', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Payment not found' });

      const totalPaid = Number(existing.amount || 0);
      const prevRefunded = Number(existing.refundedAmount || 0);
      const maxRefundable = Math.max(0, totalPaid - prevRefunded);
      if (maxRefundable <= 0) {
        return res.status(400).json({ success: false, message: 'This payment has already been fully refunded.' });
      }

      const requestedAmt = req.body.refundAmount !== undefined ? Number(req.body.refundAmount) : maxRefundable;
      if (!Number.isFinite(requestedAmt) || requestedAmt <= 0 || requestedAmt > maxRefundable) {
        return res.status(400).json({
          success: false,
          message: `Refund amount must be between ₹1 and ₹${maxRefundable}.`
        });
      }

      const now = new Date().toISOString();
      const nextRefunded = Number((prevRefunded + requestedAmt).toFixed(2));
      const nextStatus = nextRefunded >= totalPaid ? 'Refunded' : 'Partially Refunded';
      const refundRef = String(req.body.refundReference || `RFND-${Date.now().toString().slice(-6)}`).trim();
      let updatedInvoice: any = null;

      if ((existing.status === 'Successful' || existing.status === 'Partially Refunded') && (existing.invoiceId || existing.invoiceNumber)) {
        const invoices = await enterpriseRepository.list('invoices');
        const inv = invoices.find(
          (i: any) =>
            (existing.invoiceId && String(i.id) === String(existing.invoiceId)) ||
            (existing.invoiceNumber && i.invoiceNumber === existing.invoiceNumber)
        );
        if (inv) {
          const nextPaid = Math.max(0, Number(inv.paidAmount || 0) - requestedAmt);
          const total = Number(inv.totalAmount || 0);
          const nextBalance = Math.max(0, total - nextPaid);
          const nextInvStatus = nextPaid <= 0 ? 'Unpaid' : nextBalance <= 0 ? 'Paid' : 'Partially Paid';
          const prevHist = Array.isArray(inv.history) ? inv.history : [];
          updatedInvoice = await enterpriseRepository.update('invoices', String(inv.id), {
            paidAmount: nextPaid,
            balanceAmount: nextBalance,
            status: nextInvStatus,
            history: [
              ...prevHist,
              {
                id: `hist-${Date.now()}`,
                action: `Payment ${nextStatus}`,
                details: `Refunded ${requestedAmt} (${existing.paymentCode}, Ref: ${refundRef}) • New balance: ${nextBalance}`,
                actor: req.body.actor || (req.user as any)?.email || 'Admin',
                timestamp: now
              }
            ]
          });
        }
      }

      const prevHistory = Array.isArray(existing.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('payments', id, {
        status: nextStatus,
        refundedAmount: nextRefunded,
        refundReference: refundRef,
        refundReason: req.body.reason || req.body.remarks || existing.refundReason || 'Client refund processed',
        refundMethod: req.body.refundMethod || existing.paymentGateway || 'Original Payment Method',
        refundDate: now.slice(0, 10),
        originalPaymentId: existing.id,
        remarks: req.body.remarks || existing.remarks || 'Refund processed',
        history: [
          ...prevHistory,
          {
            id: `hist-${Date.now()}`,
            action: `Payment ${nextStatus}`,
            details: `Refunded ₹${requestedAmt} (Total refunded: ₹${nextRefunded}, Ref: ${refundRef})`,
            actor: req.body.actor || (req.user as any)?.email || 'Admin',
            timestamp: now
          }
        ]
      });

      const orgId = req.user?.organizationId || 'default_org';
      await emitBillingNotification({
        orgId,
        eventKey: 'paymentRefunded',
        title: `Payment ${nextStatus}: ${existing.paymentCode}`,
        message: `Refunded ₹${requestedAmt} to ${existing.clientName || 'Client'} (Ref: ${refundRef}).`,
        entityId: id
      });

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Payment',
        action: 'approve',
        actionType: `Payment ${nextStatus}`,
        target: existing.paymentCode || id,
        details: `Refunded ₹${requestedAmt} (${refundRef})`,
        organizationId: orgId
      });

      res.json({ success: true, data: updated, invoice: updatedInvoice });
    } catch (err) { next(err); }
  }

  async updatePayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('payments', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Payment not found' });

      const now = new Date().toISOString();
      const prevAmount = existing.status === 'Successful' ? Number(existing.amount || 0) : 0;
      const nextAmount = Number(req.body.amount ?? existing.amount ?? 0) || 0;
      const nextStatus = req.body.status || existing.status || 'Pending';
      const nextEffective = nextStatus === 'Successful' ? nextAmount : 0;
      const delta = nextEffective - prevAmount;

      let updatedInvoice: any = null;
      const targetInvoiceId = req.body.invoiceId !== undefined ? req.body.invoiceId : existing.invoiceId;
      const targetInvoiceNumber = req.body.invoiceNumber !== undefined ? req.body.invoiceNumber : existing.invoiceNumber;

      if (delta !== 0 && (targetInvoiceId || targetInvoiceNumber)) {
        const invoices = await enterpriseRepository.list('invoices');
        const inv = invoices.find(
          (i: any) =>
            (targetInvoiceId && String(i.id) === String(targetInvoiceId)) ||
            (targetInvoiceNumber && i.invoiceNumber === targetInvoiceNumber)
        );
        if (inv) {
          const total = Number(inv.totalAmount || 0);
          const nextPaid = Math.max(0, Number(inv.paidAmount || 0) + delta);
          const nextBalance = Math.max(0, total - nextPaid);
          const nextInvStatus = nextPaid <= 0 ? 'Unpaid' : nextBalance <= 0 ? 'Paid' : 'Partially Paid';
          const prevHist = Array.isArray(inv.history) ? inv.history : [];
          updatedInvoice = await enterpriseRepository.update('invoices', String(inv.id), {
            paidAmount: nextPaid,
            balanceAmount: nextBalance,
            status: nextInvStatus,
            history: [
              ...prevHist,
              {
                id: `hist-${Date.now()}`,
                action: 'Payment Updated',
                details: `${existing.paymentCode} updated (${nextStatus}: ${nextAmount}) • New balance: ${nextBalance}`,
                actor: req.body.receivedBy || 'Admin',
                timestamp: now
              }
            ]
          });
        }
      }

      const prevHistory = Array.isArray(existing.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('payments', id, {
        ...req.body,
        amount: nextAmount,
        status: nextStatus,
        confirmationSent: nextStatus === 'Successful',
        history: [
          ...prevHistory,
          {
            id: `hist-${Date.now()}`,
            action: `Payment Updated (${nextStatus})`,
            details: `${existing.paymentCode} • Amount: ${nextAmount} • Status: ${nextStatus}`,
            actor: req.body.receivedBy || 'Admin',
            timestamp: now
          }
        ]
      });

      res.json({ success: true, data: updated, invoice: updatedInvoice });
    } catch (err) { next(err); }
  }

  async getPaymentGatewayConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const integrations = readIntegrationsForOrg(orgId);
      const rzp = integrations.razorpay || {};
      const upi = integrations['upi-qr'] || {};

      res.json({
        success: true,
        data: {
          razorpay: {
            connected: Boolean(rzp.connected && rzp.config?.keyId && rzp.config?.keySecret),
            keyId: rzp.config?.keyId || '',
            mode: String(rzp.config?.keyId || '').startsWith('rzp_live_') ? 'live' : 'test'
          },
          upiQr: {
            connected: Boolean(upi.connected !== false),
            upiId: upi.config?.upiId || 'sathishkumar978981@okaxis',
            payeeName: upi.config?.payeeName || 'Sathishkumar A',
            qrImageUrl: upi.config?.qrImageUrl || '/uploads/upi-qr-sathishkumar.jpg',
            apps: ['Gpay', 'PAYTM', 'PhonePe', 'BHIM']
          }
        }
      });
    } catch (err) { next(err); }
  }

  async createRazorpayOrder(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const integrations = readIntegrationsForOrg(orgId);
      const rzp = integrations.razorpay;

      if (!rzp?.connected || !rzp?.config?.keyId || !rzp?.config?.keySecret) {
        return res.status(400).json({
          success: false,
          message: 'Razorpay Payment Gateway is not connected. Configure Key ID and Secret in Settings -> Integrations.'
        });
      }

      const amount = Number(req.body.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Payment amount must be greater than 0.' });
      }

      const auth = Buffer.from(`${rzp.config.keyId}:${rzp.config.keySecret}`).toString('base64');
      const orderResp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: Math.round(amount * 100),
          currency: 'INR',
          receipt: String(req.body.receipt || req.body.invoiceNumber || `INV-${Date.now()}`).slice(0, 40),
          notes: {
            invoiceId: String(req.body.invoiceId || ''),
            invoiceNumber: String(req.body.invoiceNumber || ''),
            clientName: String(req.body.clientName || ''),
            paymentMethod: String(req.body.paymentMethod || 'Bank Transfer')
          }
        }),
        signal: AbortSignal.timeout(8000)
      });

      const orderData: any = await orderResp.json().catch(() => ({}));
      if (!orderResp.ok || !orderData.id) {
        return res.status(400).json({
          success: false,
          message: orderData?.error?.description || `Razorpay order creation failed (HTTP ${orderResp.status}).`
        });
      }

      res.json({
        success: true,
        data: {
          orderId: orderData.id,
          amount: orderData.amount,
          currency: orderData.currency || 'INR',
          keyId: rzp.config.keyId,
          receipt: orderData.receipt
        }
      });
    } catch (err) { next(err); }
  }

  async verifyRazorpayPayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const integrations = readIntegrationsForOrg(orgId);
      const rzp = integrations.razorpay;

      if (!rzp?.connected || !rzp?.config?.keySecret) {
        return res.status(400).json({
          success: false,
          message: 'Razorpay credentials not configured on server.'
        });
      }

      const orderId = String(req.body.razorpay_order_id || '').trim();
      const paymentId = String(req.body.razorpay_payment_id || '').trim();
      const signature = String(req.body.razorpay_signature || '').trim();

      if (!orderId || !paymentId || !signature) {
        return res.status(400).json({
          success: false,
          message: 'Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature.'
        });
      }

      const expected = crypto
        .createHmac('sha256', rzp.config.keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      const validSignature =
        expected.length === signature.length &&
        crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'));

      if (!validSignature) {
        return res.status(400).json({
          success: false,
          message: 'Invalid Razorpay payment signature. Payment rejected for security.'
        });
      }

      const now = new Date().toISOString();
      const paymentCode = req.body.paymentCode || `PAY-${Math.floor(10000 + Math.random() * 90000)}`;
      const receiptNumber = req.body.receiptNumber || `RCPT-${Math.floor(10000 + Math.random() * 90000)}`;
      const amount = Number(req.body.amount || 0);
      const paymentDate = String(req.body.paymentDate || now.slice(0, 10));
      const paymentMethod = String(req.body.paymentMethod || 'Bank Transfer');
      const receivedBy = String(req.body.receivedBy || 'RazorPay Checkout');

      const updatedInvoice = await applySuccessfulPaymentToInvoice({
        invoiceId: req.body.invoiceId,
        invoiceNumber: req.body.invoiceNumber,
        amount,
        paymentCode,
        receiptNumber,
        paymentMethod,
        paymentDate,
        transactionId: paymentId,
        receivedBy,
        now
      });

      const savedPayment = await enterpriseRepository.insert('payments', {
        paymentCode,
        receiptNumber,
        clientName: req.body.clientName || updatedInvoice?.clientName || 'Client',
        invoiceId: req.body.invoiceId || (updatedInvoice ? String(updatedInvoice.id) : undefined),
        invoiceNumber: req.body.invoiceNumber || updatedInvoice?.invoiceNumber,
        project: req.body.project || updatedInvoice?.projectName || '',
        paymentDate,
        amount,
        paymentMethod,
        transactionId: paymentId,
        bankReference: orderId,
        paymentGateway: 'RazorPay',
        receivedBy,
        status: 'Successful',
        remarks: req.body.remarks || `Paid online via Razorpay (${orderId})`,
        internalRemarks: `Verified Razorpay Signature • Payment ${paymentId}`,
        confirmationSent: true,
        history: [{
          id: `hist-${Date.now()}`,
          action: 'Payment Verified (RazorPay)',
          details: `${paymentCode} (${receiptNumber}) • ${paymentId} • Amount: ${amount}${updatedInvoice ? ` • Invoice ${updatedInvoice.invoiceNumber} now ${updatedInvoice.status}` : ''}`,
          actor: receivedBy,
          timestamp: now
        }],
        organizationId: orgId
      });

      if (orgId) {
        try {
          await notificationRepository.createNotification({
            title: 'Razorpay invoice payment verified',
            message: `Received ₹${amount} via RazorPay (${paymentId}) for ${req.body.invoiceNumber || 'Invoice'}.`,
            type: 'payment',
            read: false,
            organizationId: orgId
          });
        } catch {}
      }

      res.status(201).json({ success: true, data: savedPayment, invoice: updatedInvoice });
    } catch (err) { next(err); }
  }

  async handleRazorpayWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const signature = String(req.headers['x-razorpay-signature'] || '');
      const integrations = readIntegrationsForOrg('default_org');
      const webhookSecret = integrations?.razorpay?.config?.webhookSecret;

      if (!webhookSecret) {
        return res.status(400).json({ success: false, message: 'Razorpay Webhook Secret is not configured.' });
      }
      if (!signature) {
        return res.status(401).json({ success: false, message: 'Missing x-razorpay-signature header.' });
      }

      const payloadString = JSON.stringify(req.body || {});
      const expectedSig = crypto.createHmac('sha256', webhookSecret).update(payloadString).digest('hex');
      const sigValid =
        expectedSig.length === signature.length &&
        crypto.timingSafeEqual(Buffer.from(expectedSig, 'utf8'), Buffer.from(signature, 'utf8'));
      if (!sigValid) {
        return res.status(401).json({ success: false, message: 'Invalid Razorpay webhook signature.' });
      }

      const event = String(req.body?.event || '');
      const paymentEntity = req.body?.payload?.payment?.entity;
      const refundEntity = req.body?.payload?.refund?.entity;
      const eventKey = `${event}:${paymentEntity?.id || refundEntity?.id || req.body?.created_at || ''}`;

      const { store, current } = ensureOrgBillingState('default_org');
      const seen: string[] = Array.isArray(current.processedWebhookIds) ? current.processedWebhookIds : [];
      if (eventKey && seen.includes(eventKey)) {
        return res.json({ success: true, deduplicated: true });
      }

      if (paymentEntity?.id && (event === 'payment.captured' || event === 'payment.failed')) {
        const payments = await enterpriseRepository.list('payments').catch(() => []);
        const match = payments.find(
          (p: any) => p.transactionId === paymentEntity.id || p.bankReference === paymentEntity.order_id
        );
        const nextStatus = event === 'payment.captured' ? 'Successful' : 'Failed';
        if (match) {
          const prevHist = Array.isArray(match.history) ? match.history : [];
          await enterpriseRepository.update('payments', String(match.id), {
            status: nextStatus,
            transactionId: paymentEntity.id,
            history: [
              ...prevHist,
              { id: `hist-${Date.now()}`, action: `Webhook: ${event}`, details: `Gateway synced status to ${nextStatus}`, actor: 'Razorpay Webhook', timestamp: new Date().toISOString() }
            ]
          });
        }
      }

      current.processedWebhookIds = [eventKey, ...seen].slice(0, 500);
      store.default_org = current;
      writeJsonStore('billing_settings.json', store);

      res.json({ success: true, received: event });
    } catch (err) { next(err); }
  }

  async deletePayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      return res.status(400).json({
        success: false,
        message: 'Financial transactions are immutable audit records and cannot be deleted. Issue a Refund instead.'
      });
    } catch (err) { next(err); }
  }
}

export const financeController = new FinanceController();
