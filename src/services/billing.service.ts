import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { normalizeRoleName, isSuperAdminRole } from '../middleware/rbac.middleware';

const LOCAL_DB_DIR = path.join(process.cwd(), '.local-db');

export const PLAN_LIMITS: Record<string, { users: number; leads: number; storageMb: number; apiLimit: number; txLimit: number }> = {
  free: { users: 2, leads: 100, storageMb: 256, apiLimit: 500, txLimit: 50 },
  starter: { users: 5, leads: 500, storageMb: 1024, apiLimit: 2500, txLimit: 250 },
  professional: { users: 15, leads: 2500, storageMb: 5120, apiLimit: 10000, txLimit: 1500 },
  business: { users: 40, leads: 15000, storageMb: 20480, apiLimit: 50000, txLimit: 5000 },
  enterprise: { users: 100, leads: 50000, storageMb: 51200, apiLimit: 250000, txLimit: 25000 },
  custom: { users: 500, leads: 250000, storageMb: 204800, apiLimit: 1000000, txLimit: 100000 }
};

export const PLANS_CATALOG = [
  { id: 'free', name: 'Free', priceMonthly: 0, priceAnnual: 0, users: 'Up to 2 Users', storage: '256 MB Storage', modules: 'Core Leads & Tasks', features: ['2 Team Accounts', '100 Leads', 'Basic Tasks & Contacts'] },
  { id: 'starter', name: 'Starter', priceMonthly: 999, priceAnnual: 9990, users: 'Up to 5 Users', storage: '1 GB Storage', modules: 'CRM & Projects', features: ['Leads, Clients & Projects', 'Invoicing & Expenses', 'Email Support'] },
  { id: 'professional', name: 'Professional', priceMonthly: 2499, priceAnnual: 24990, users: 'Up to 15 Users', storage: '5 GB Storage', modules: 'Full CRM & Finance', features: ['Full CRM & Billing Suite', 'Role Matrix & Designations', 'Calendar Integrations'] },
  { id: 'business', name: 'Business', priceMonthly: 3999, priceAnnual: 39990, users: 'Up to 40 Users', storage: '20 GB Storage', modules: 'Analytics & Automations', features: ['Advanced Reports & Exports', 'AI Document Insights', 'API Keys & Webhooks'] },
  { id: 'enterprise', name: 'Enterprise', priceMonthly: 4999, priceAnnual: 49990, users: 'Up to 100 Users', storage: '50 GB Storage', modules: 'All BMS Modules', features: ['Full Enterprise RBAC', 'NEXORA AI Workspace', 'Dedicated Audit & Security Controls'] },
  { id: 'custom', name: 'Custom Plan', priceMonthly: 9999, priceAnnual: 99990, users: 'Up to 500 Users', storage: '200 GB Storage', modules: 'Tailored SLA & Storage', features: ['Multi-Branch Governance', 'Custom API Rate Limits', 'Priority Dedicated SLA'] }
];

export const PLAN_PRICES: Record<string, { name: string; priceMonthly: number; priceAnnual: number }> = {
  free: { name: 'Free', priceMonthly: 0, priceAnnual: 0 },
  starter: { name: 'Starter', priceMonthly: 999, priceAnnual: 9990 },
  professional: { name: 'Professional', priceMonthly: 2499, priceAnnual: 24990 },
  business: { name: 'Business', priceMonthly: 3999, priceAnnual: 39990 },
  enterprise: { name: 'Enterprise', priceMonthly: 4999, priceAnnual: 49990 },
  custom: { name: 'Custom Plan', priceMonthly: 9999, priceAnnual: 99990 }
};

export function readJsonStore<T>(fileName: string, fallback: T): T {
  try {
    if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    const filePath = path.join(LOCAL_DB_DIR, fileName);
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonStore(fileName: string, data: any) {
  if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  const filePath = path.join(LOCAL_DB_DIR, fileName);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export function saveBase64Asset(dataUri: string, prefix: string): string {
  const match = dataUri.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
  if (!match) return dataUri;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const uploadDir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const fileName = `${prefix}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(match[2], 'base64'));
  return `/uploads/${fileName}`;
}

export function isBillingAdmin(role?: string): boolean {
  if (isSuperAdminRole(role)) return true;
  const norm = normalizeRoleName(role).toLowerCase();
  return norm === 'admin';
}

export function isClientRole(role?: string): boolean {
  const raw = String(role || '').trim().toLowerCase();
  const norm = normalizeRoleName(role).toLowerCase();
  return raw === 'client' || norm === 'guest / read only';
}

export function canAccessBillingSettings(role?: string): boolean {
  if (isBillingAdmin(role)) return true;
  const norm = normalizeRoleName(role).toLowerCase();
  return norm === 'finance manager' || norm === 'accountant';
}

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function ensureOrgBillingState(orgId: string, fallbackEmail = 'billing@srwebworks.com') {
  const store = readJsonStore<Record<string, any>>('billing_settings.json', {});
  const companyStore = readJsonStore<Record<string, any>>('company_settings.json', {});
  const comp = companyStore[orgId] || companyStore.default_org || {};
  const existing = store[orgId] || {};

  const nowDate = new Date().toISOString().slice(0, 10);
  const nextDate = new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10);

  const normalized = {
    subscription: {
      planId: 'enterprise',
      planName: 'Enterprise',
      status: 'Active',
      billingCycle: 'Monthly',
      priceMonthly: 4999,
      priceAnnual: 49990,
      startDate: nowDate,
      nextBillingDate: nextDate,
      renewalDate: nextDate,
      cancelAtPeriodEnd: false,
      ...(existing.subscription || {})
    },
    billingInfo: {
      billingName: comp.companyName || 'SR WEBWORKS',
      billingEmail: comp.email || fallbackEmail,
      billingPhone: comp.phone || '',
      gstNumber: comp.gstin || '',
      country: comp.country || 'India',
      state: comp.state || 'Tamil Nadu',
      city: comp.city || '',
      pincode: comp.postalCode || '',
      billingAddress: comp.address || comp.addressLine1 || '',
      logoUrl: comp.logoUrl || '',
      gstEnabled: true,
      gstRegistrationType: 'Regular',
      defaultGstPercent: Number(comp.defaultTaxPercent ?? 18),
      cgstPercent: 9,
      sgstPercent: 9,
      igstPercent: 18,
      taxMode: 'exclusive',
      currency: 'INR',
      invoicePrefix: comp.invoicePrefix || 'INV',
      nextInvoiceSequence: 1001,
      ...(existing.billingInfo || {})
    },
    paymentMethods: Array.isArray(existing.paymentMethods) ? existing.paymentMethods : [],
    subscriptionInvoices: Array.isArray(existing.subscriptionInvoices) ? existing.subscriptionInvoices : [],
    subscriptionHistory: Array.isArray(existing.subscriptionHistory) ? existing.subscriptionHistory : [],
    gatewaySettings: {
      supportedMethods: { card: true, netbanking: true, upi: true, wallet: false },
      ...(existing.gatewaySettings || {})
    },
    upiApps: {
      gpay: true,
      phonepe: true,
      paytm: true,
      bhim: true,
      paymentInstructions: 'Scan the merchant QR or pay via GPay, PhonePe, Paytm, or BHIM UPI and enter your 12-digit UTR reference.',
      ...(existing.upiApps || {})
    },
    gatewayChangeHistory: Array.isArray(existing.gatewayChangeHistory) ? existing.gatewayChangeHistory : [],
    reminderConfig: {
      dueSoonDays: 3,
      overdueIntervalDays: 3,
      events: {
        invoiceCreated: true,
        invoiceSent: true,
        invoiceDueSoon: true,
        invoiceOverdue: true,
        paymentReceived: true,
        paymentFailed: true,
        paymentRefunded: true,
        subscriptionRenewed: true,
        subscriptionCancelled: true
      },
      dispatchLog: [],
      ...(existing.reminderConfig || {})
    },
    processedWebhookIds: Array.isArray(existing.processedWebhookIds) ? existing.processedWebhookIds : []
  };

  if (!store[orgId]) {
    store[orgId] = normalized;
    writeJsonStore('billing_settings.json', store);
  }
  return { store, current: normalized };
}

export function resolveDateBounds(range = 'year', customStart?: string, customEnd?: string): { start: Date; end: Date } {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (range === 'today') {
    return { start, end };
  }
  if (range === 'week') {
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    return { start, end };
  }
  if (range === 'month') {
    start.setDate(1);
    return { start, end };
  }
  if (range === 'last_month') {
    start.setMonth(start.getMonth() - 1, 1);
    const lmEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { start, end: lmEnd };
  }
  if (range === 'custom' && customStart) {
    const cs = new Date(`${customStart}T00:00:00`);
    const ce = customEnd ? new Date(`${customEnd}T23:59:59.999`) : end;
    return {
      start: Number.isNaN(cs.getTime()) ? new Date(0) : cs,
      end: Number.isNaN(ce.getTime()) ? end : ce
    };
  }
  if (range === 'all') {
    return { start: new Date(0), end: new Date(8640000000000000) };
  }
  // 'year'
  start.setMonth(0, 1);
  return { start, end };
}

export function isInvoiceOverdue(inv: any): boolean {
  const status = String(inv.status || 'Draft');
  if (['Paid', 'Cancelled', 'Draft'].includes(status)) return false;
  const bal = Number(inv.balanceAmount ?? Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));
  if (bal <= 0) return false;
  if (!inv.dueDate) return false;
  const dueStr = /^\d{4}-\d{2}-\d{2}$/.test(String(inv.dueDate)) ? `${inv.dueDate}T23:59:59` : String(inv.dueDate);
  const due = new Date(dueStr);
  if (Number.isNaN(due.getTime())) return false;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return due < todayStart;
}

export function computeGstTaxBreakdown(params: {
  subtotal: number;
  discountAmount?: number;
  taxPercent: number;
  gstEnabled: boolean;
  gstMode?: 'intra' | 'inter' | 'none';
  taxMode?: 'exclusive' | 'inclusive';
}) {
  const gross = Math.max(0, Number(params.subtotal || 0) - Number(params.discountAmount || 0));
  if (!params.gstEnabled || params.gstMode === 'none' || Number(params.taxPercent || 0) <= 0) {
    return {
      taxableAmount: Number(gross.toFixed(2)),
      taxPercent: 0,
      taxAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalAmount: Number(gross.toFixed(2))
    };
  }

  const rate = Number(params.taxPercent || 18);
  let taxableAmount = gross;
  let taxAmount = 0;

  if (params.taxMode === 'inclusive') {
    taxableAmount = gross / (1 + rate / 100);
    taxAmount = gross - taxableAmount;
  } else {
    taxableAmount = gross;
    taxAmount = gross * (rate / 100);
  }

  const isInter = params.gstMode === 'inter';
  const cgstAmount = isInter ? 0 : Number((taxAmount / 2).toFixed(2));
  const sgstAmount = isInter ? 0 : Number((taxAmount - cgstAmount).toFixed(2));
  const igstAmount = isInter ? Number(taxAmount.toFixed(2)) : 0;

  return {
    taxableAmount: Number(taxableAmount.toFixed(2)),
    taxPercent: rate,
    taxAmount: Number(taxAmount.toFixed(2)),
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalAmount: Number((taxableAmount + taxAmount).toFixed(2))
  };
}

export async function generateUniqueInvoiceNumber(orgId: string): Promise<string> {
  const { store, current } = ensureOrgBillingState(orgId);
  const existing = await enterpriseRepository.list('invoices').catch(() => []);
  const usedNumbers = new Set(existing.map((i: any) => String(i.invoiceNumber || '').toUpperCase()));
  const prefix = String(current.billingInfo?.invoicePrefix || 'INV').trim().toUpperCase() || 'INV';
  const yr = new Date().getFullYear();
  let seq = Number(current.billingInfo?.nextInvoiceSequence || 1001);

  let candidate = `${prefix}-${yr}-${seq}`;
  while (usedNumbers.has(candidate.toUpperCase())) {
    seq += 1;
    candidate = `${prefix}-${yr}-${seq}`;
  }

  store[orgId] = {
    ...current,
    billingInfo: {
      ...current.billingInfo,
      nextInvoiceSequence: seq + 1
    }
  };
  writeJsonStore('billing_settings.json', store);
  return candidate;
}

export async function emitBillingNotification(params: {
  orgId: string;
  eventKey: string;
  title: string;
  message: string;
  entityId?: string;
  dedupeWindowKey?: string;
}) {
  const { store, current } = ensureOrgBillingState(params.orgId);
  const cfg = current.reminderConfig || {};
  if (cfg.events && cfg.events[params.eventKey] === false) {
    return { sent: false, reason: 'disabled' };
  }

  const log: Array<{ key: string; eventKey: string; entityId: string; sentAt: string; title: string }> =
    Array.isArray(cfg.dispatchLog) ? cfg.dispatchLog : [];
  const dedupeKey = `${params.eventKey}:${params.entityId || 'org'}:${params.dedupeWindowKey || new Date().toISOString().slice(0, 10)}`;

  if (log.some((entry) => entry.key === dedupeKey)) {
    return { sent: false, reason: 'deduplicated' };
  }

  try {
    await notificationRepository.createNotification({
      title: params.title,
      message: params.message,
      type: 'payment',
      read: false,
      organizationId: params.orgId
    });
  } catch { /* non-blocking */ }

  log.unshift({
    key: dedupeKey,
    eventKey: params.eventKey,
    entityId: params.entityId || 'org',
    sentAt: new Date().toISOString(),
    title: params.title
  });
  current.reminderConfig = {
    ...cfg,
    dispatchLog: log.slice(0, 200)
  };
  store[params.orgId] = current;
  writeJsonStore('billing_settings.json', store);

  return { sent: true };
}

export async function buildBillingAnalyticsBundle(params: {
  orgId: string;
  range?: string;
  startDate?: string;
  endDate?: string;
  userRole?: string;
  userEmail?: string;
  userName?: string;
}) {
  const { current } = ensureOrgBillingState(params.orgId);
  const [rawInvoices, rawPayments, rawClients, rawAdjustments, rawLogs] = await Promise.all([
    enterpriseRepository.list('invoices').catch(() => []),
    enterpriseRepository.list('payments').catch(() => []),
    enterpriseRepository.list('clients').catch(() => []),
    enterpriseRepository.list('client_adjustments').catch(() => []),
    enterpriseRepository.list('access_logs').catch(() => [])
  ]);

  const clientScoped = isClientRole(params.userRole);
  const emailLow = String(params.userEmail || '').trim().toLowerCase();
  const nameLow = String(params.userName || '').trim().toLowerCase();

  const matchesClientScope = (rec: any) => {
    if (!clientScoped) return true;
    const cEmail = String(rec.clientEmail || rec.email || '').trim().toLowerCase();
    const cName = String(rec.clientName || rec.name || rec.companyName || '').trim().toLowerCase();
    return Boolean((emailLow && cEmail === emailLow) || (nameLow && cName === nameLow));
  };

  const invoicesAll = rawInvoices.filter(matchesClientScope).map((inv: any) => {
    const overdue = isInvoiceOverdue(inv);
    return {
      ...inv,
      isOverdue: overdue,
      effectiveStatus: overdue ? 'Overdue' : inv.status || 'Draft',
      balanceAmount: Math.max(0, Number(inv.balanceAmount ?? Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0)))
    };
  });
  const paymentsAll = rawPayments.filter(matchesClientScope);
  const clientsAll = rawClients.filter(matchesClientScope);
  const adjustmentsAll = rawAdjustments.filter(matchesClientScope);

  const { start, end } = resolveDateBounds(params.range || 'year', params.startDate, params.endDate);
  const inRange = (dateStr?: string) => {
    if (!dateStr) return true;
    const d = new Date(dateStr.length === 10 ? `${dateStr}T12:00:00` : dateStr);
    if (Number.isNaN(d.getTime())) return true;
    return d >= start && d <= end;
  };

  const invoices = invoicesAll.filter((inv: any) => inRange(inv.invoiceDate || inv.createdAt));
  const payments = paymentsAll.filter((p: any) => inRange(p.paymentDate || p.createdAt));
  const subInvoices = clientScoped
    ? []
    : (current.subscriptionInvoices || []).filter((si: any) => inRange(si.date));

  const successfulPayments = payments.filter((p: any) => p.status === 'Successful');
  const pendingPayments = payments.filter((p: any) => p.status === 'Pending' || p.status === 'Processing');
  const refundedPayments = payments.filter((p: any) => p.status === 'Refunded' || p.status === 'Partially Refunded');

  const totalPaymentsReceived = successfulPayments.reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
  const subRevenueTotal = subInvoices
    .filter((i: any) => i.status === 'Paid' || i.status === 'Successful')
    .reduce((s: number, i: any) => s + Number(i.totalAmount ?? i.amount ?? 0), 0);
  const totalRevenue = totalPaymentsReceived + subRevenueTotal;
  const pendingAmount = pendingPayments.reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
  const overdueInvoices = invoicesAll.filter((inv: any) => inv.isOverdue);
  const overdueAmount = overdueInvoices.reduce((s: number, inv: any) => s + Number(inv.balanceAmount || 0), 0);
  const outstandingInvoices = invoicesAll.filter(
    (inv: any) => !['Paid', 'Cancelled', 'Draft'].includes(inv.status || '') && Number(inv.balanceAmount || 0) > 0
  );
  const totalOutstandingAmount = outstandingInvoices.reduce((s: number, inv: any) => s + Number(inv.balanceAmount || 0), 0);

  // Monthly Revenue Series (last 12 months / current year)
  const monthsMap = new Map<string, { month: string; received: number; invoiced: number; subscription: number }>();
  const targetYear = new Date().getFullYear();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (let m = 0; m < 12; m++) {
    const key = `${targetYear}-${String(m + 1).padStart(2, '0')}`;
    monthsMap.set(key, { month: monthNames[m], received: 0, invoiced: 0, subscription: 0 });
  }
  for (const inv of invoicesAll) {
    if (inv.status === 'Cancelled') continue;
    const key = String(inv.invoiceDate || inv.createdAt || '').slice(0, 7);
    if (monthsMap.has(key)) {
      monthsMap.get(key)!.invoiced += Number(inv.totalAmount || 0);
    }
  }
  for (const p of paymentsAll) {
    if (p.status !== 'Successful') continue;
    const key = String(p.paymentDate || p.createdAt || '').slice(0, 7);
    if (monthsMap.has(key)) {
      monthsMap.get(key)!.received += Number(p.amount || 0);
    }
  }
  for (const si of subInvoices) {
    const key = String(si.date || '').slice(0, 7);
    if (monthsMap.has(key)) {
      monthsMap.get(key)!.subscription += Number(si.totalAmount ?? si.amount ?? 0);
    }
  }
  const monthlyRevenue = Array.from(monthsMap.values());

  // Yearly overview
  const yearsMap = new Map<string, { year: string; revenue: number; invoiced: number; refunded: number }>();
  const ensureYear = (yr: string) => {
    if (!yearsMap.has(yr)) yearsMap.set(yr, { year: yr, revenue: 0, invoiced: 0, refunded: 0 });
    return yearsMap.get(yr)!;
  };
  for (const inv of invoicesAll) {
    if (inv.status === 'Cancelled') continue;
    const yr = String(inv.invoiceDate || inv.createdAt || targetYear).slice(0, 4);
    ensureYear(yr).invoiced += Number(inv.totalAmount || 0);
  }
  for (const p of paymentsAll) {
    const yr = String(p.paymentDate || p.createdAt || targetYear).slice(0, 4);
    if (p.status === 'Successful') ensureYear(yr).revenue += Number(p.amount || 0);
    if (p.status === 'Refunded' || p.status === 'Partially Refunded') {
      ensureYear(yr).refunded += Number(p.refundedAmount ?? p.amount ?? 0);
    }
  }
  if (yearsMap.size === 0) ensureYear(String(targetYear));
  const yearlyRevenue = Array.from(yearsMap.values()).sort((a, b) => a.year.localeCompare(b.year));

  // Client-wise Billing Ledgers
  const clientMap = new Map<string, any>();
  const upsertClientRow = (key: string, patch: any) => {
    const existing = clientMap.get(key) || {
      clientId: patch.clientId || key,
      clientName: patch.clientName || 'Unknown Client',
      companyName: patch.companyName || patch.clientName || '—',
      email: patch.email || '',
      phone: patch.phone || '',
      gstin: patch.gstin || '',
      address: patch.address || '',
      totalInvoiced: 0,
      totalReceived: 0,
      outstandingBalance: 0,
      overdueAmount: 0,
      lastPaymentDate: '',
      invoiceCount: 0,
      advancePayments: 0,
      creditNotesTotal: 0,
      debitAdjustmentsTotal: 0,
      refundsTotal: 0
    };
    clientMap.set(key, { ...existing, ...patch });
    return clientMap.get(key)!;
  };

  for (const c of clientsAll) {
    const nameKey = String(c.companyName || c.name || c.id).trim().toLowerCase();
    upsertClientRow(nameKey, {
      clientId: c.clientCode || c.id,
      rawId: c.id,
      clientName: c.name || c.companyName,
      companyName: c.companyName || c.name,
      email: c.email || '',
      phone: c.phone || '',
      gstin: c.gstNumber || c.gstin || '',
      address: c.address || c.billingAddress || ''
    });
  }

  for (const inv of invoicesAll) {
    const key = String(inv.clientName || 'Client').trim().toLowerCase();
    const row = upsertClientRow(key, {
      clientId: inv.clientId || `CLI-${key.slice(0, 4).toUpperCase()}`,
      clientName: inv.clientName,
      companyName: inv.clientCompany || inv.clientName,
      email: inv.clientEmail || '',
      gstin: inv.clientGstin || ''
    });
    if (inv.status !== 'Cancelled') {
      row.totalInvoiced += Number(inv.totalAmount || 0);
      row.outstandingBalance += Number(inv.balanceAmount || 0);
      if (inv.isOverdue) row.overdueAmount += Number(inv.balanceAmount || 0);
      row.invoiceCount += 1;
    }
  }

  for (const p of paymentsAll) {
    const key = String(p.clientName || 'Client').trim().toLowerCase();
    const row = upsertClientRow(key, {
      clientId: `CLI-${key.slice(0, 4).toUpperCase()}`,
      clientName: p.clientName
    });
    if (p.status === 'Successful') {
      row.totalReceived += Number(p.amount || 0);
      const pd = String(p.paymentDate || p.createdAt || '').slice(0, 10);
      if (!row.lastPaymentDate || pd > row.lastPaymentDate) {
        row.lastPaymentDate = pd;
      }
      if (!p.invoiceId && !p.invoiceNumber) {
        row.advancePayments += Number(p.amount || 0);
      }
    }
    if (p.status === 'Refunded' || p.status === 'Partially Refunded') {
      row.refundsTotal += Number(p.refundedAmount ?? p.amount ?? 0);
    }
  }

  for (const adj of adjustmentsAll) {
    const key = String(adj.clientKey || adj.clientName || 'Client').trim().toLowerCase();
    const row = upsertClientRow(key, { clientName: adj.clientName || key });
    const amt = Number(adj.amount || 0);
    if (adj.type === 'credit_note') {
      row.creditNotesTotal += amt;
      row.outstandingBalance = Math.max(0, row.outstandingBalance - amt);
    } else if (adj.type === 'debit_adjustment') {
      row.debitAdjustmentsTotal += amt;
      row.outstandingBalance += amt;
    } else if (adj.type === 'advance_payment') {
      row.advancePayments += amt;
    }
  }

  const clientBillings = Array.from(clientMap.values()).sort((a, b) => b.totalInvoiced - a.totalInvoiced);

  // GST Summary Report
  const gstSummary = invoices
    .filter((inv: any) => inv.status !== 'Cancelled')
    .reduce(
      (acc: any, inv: any) => {
        const tax = Number(inv.taxAmount || 0);
        const cgst = Number(inv.cgstAmount ?? (inv.gstMode === 'inter' ? 0 : tax / 2));
        const sgst = Number(inv.sgstAmount ?? (inv.gstMode === 'inter' ? 0 : tax / 2));
        const igst = Number(inv.igstAmount ?? (inv.gstMode === 'inter' ? tax : 0));
        acc.taxableValue += Number(inv.subtotal ?? Number(inv.totalAmount || 0) - tax);
        acc.cgst += cgst;
        acc.sgst += sgst;
        acc.igst += igst;
        acc.totalTax += tax;
        acc.grandTotal += Number(inv.totalAmount || 0);
        return acc;
      },
      { taxableValue: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, grandTotal: 0 }
    );

  // Billing Audit Timeline
  const activityTimeline = (rawLogs || [])
    .filter((l: any) => ['Settings', 'Payment', 'Invoice', 'Billing'].includes(l.module))
    .slice(0, 40);

  return {
    summary: {
      totalRevenue,
      totalPaymentsReceived,
      pendingPayments: pendingAmount,
      overduePayments: overdueAmount,
      totalOutstandingAmount,
      totalInvoicesGenerated: invoices.length
    },
    charts: {
      monthlyRevenue,
      yearlyRevenue
    },
    recentTransactions: payments.slice(0, 8),
    recentInvoices: invoices.slice(0, 8),
    outstandingSummary: outstandingInvoices.slice(0, 10),
    activityTimeline,
    clientBillings,
    reports: {
      monthlyRevenue,
      yearlyRevenue,
      clientRevenue: clientBillings,
      paymentCollection: payments,
      outstandingInvoices,
      overdueInvoices,
      refundReport: refundedPayments,
      gstSummary,
      subscriptionRevenue: subInvoices
    },
    adjustments: adjustmentsAll
  };
}

export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return (
    expected.length === signature.length &&
    crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'))
  );
}
