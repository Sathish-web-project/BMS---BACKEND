import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { workRepository } from '../repositories/work.repository';
import { crmRepository } from '../repositories/crm.repository';
import { AuthRequest } from '../middleware/auth.middleware';

const DEFAULT_PORTFOLIO_CATEGORIES = [
  { categoryCode: 'PTF-CAT-01', name: 'Website Development', icon: 'Globe', color: '#174C3C', displayOrder: 1, status: 'Active', description: 'Corporate websites, high-converting landing pages & brand portals.' },
  { categoryCode: 'PTF-CAT-02', name: 'Web Applications', icon: 'Layout', color: '#269B76', displayOrder: 2, status: 'Active', description: 'Scalable SaaS dashboards, enterprise web portals & real-time apps.' },
  { categoryCode: 'PTF-CAT-03', name: 'Mobile Applications', icon: 'Smartphone', color: '#55B58D', displayOrder: 3, status: 'Active', description: 'Cross-platform & native iOS / Android mobile engineering.' },
  { categoryCode: 'PTF-CAT-04', name: 'E-Commerce Development', icon: 'ShoppingBag', color: '#3985B9', displayOrder: 4, status: 'Active', description: 'High-conversion online stores, checkout systems & inventory integrations.' },
  { categoryCode: 'PTF-CAT-05', name: 'AI & Machine Learning', icon: 'Sparkles', color: '#25865D', displayOrder: 5, status: 'Active', description: 'AI assistants, document automation, predictive models & RAG systems.' },
  { categoryCode: 'PTF-CAT-06', name: 'UI/UX Design', icon: 'Palette', color: '#D6A85F', displayOrder: 6, status: 'Active', description: 'Product wireframes, interactive prototypes & enterprise design systems.' },
  { categoryCode: 'PTF-CAT-07', name: 'Software Development', icon: 'Code2', color: '#174C3C', displayOrder: 7, status: 'Active', description: 'Custom desktop, backend microservices & enterprise software platforms.' },
  { categoryCode: 'PTF-CAT-08', name: 'CRM & ERP Solutions', icon: 'Briefcase', color: '#269B76', displayOrder: 8, status: 'Active', description: 'Business Management Systems, sales pipelines, HR & finance automation.' },
  { categoryCode: 'PTF-CAT-09', name: 'IoT Solutions', icon: 'Cpu', color: '#D69A35', displayOrder: 9, status: 'Active', description: 'Connected hardware telemetry, fleet monitoring & smart device dashboards.' },
  { categoryCode: 'PTF-CAT-10', name: 'Cloud Solutions', icon: 'Cloud', color: '#3985B9', displayOrder: 10, status: 'Active', description: 'Cloud architecture, serverless APIs, CI/CD pipelines & infrastructure.' },
  { categoryCode: 'PTF-CAT-11', name: 'Educational Solutions', icon: 'GraduationCap', color: '#55B58D', displayOrder: 11, status: 'Active', description: 'LMS platforms, student portals, exam engines & interactive classrooms.' },
  { categoryCode: 'PTF-CAT-12', name: 'Healthcare Solutions', icon: 'HeartPulse', color: '#25865D', displayOrder: 12, status: 'Active', description: 'Telemedicine portals, clinic management & compliant patient workflows.' },
  { categoryCode: 'PTF-CAT-13', name: 'Digital Marketing', icon: 'TrendingUp', color: '#D6A85F', displayOrder: 13, status: 'Active', description: 'SEO optimization, analytics funnels & growth landing experiences.' },
  { categoryCode: 'PTF-CAT-14', name: 'Custom IT Solutions', icon: 'Layers', color: '#174C3C', displayOrder: 14, status: 'Active', description: 'Bespoke enterprise integrations, data pipelines & modernization.' },
];

const DEFAULT_PORTFOLIO_SETTINGS = {
  general: {
    portfolioTitle: 'SR WEBWORKS — Company Portfolio Showcase',
    companyIntro: 'Production-tested software, enterprise platforms, AI assistants & digital products engineered by SR WEBWORKS.',
    defaultCategory: 'Website Development',
    defaultLayout: 'grid',
    defaultStatus: 'Draft',
  },
  branding: {
    companyLogo: '',
    portfolioBanner: '',
    defaultCoverImage: '',
    accentColor: '#269B76',
    typography: 'Plus Jakarta Sans / Inter',
  },
  seo: {
    defaultSeoTitle: 'Selected Work & Case Studies | SR WEBWORKS',
    defaultMetaDescription: 'Explore completed web platforms, SaaS BMS software, mobile apps, and AI solutions built by SR WEBWORKS.',
    urlStructure: '/portfolio/:slug',
    socialSharingImage: '',
  },
  publishing: {
    defaultVisibility: true,
    requireReview: true,
    requireClientPermission: true,
    autoSyncWebsite: true,
  },
  media: {
    maxUploadSizeMb: 15,
    supportedTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'video/mp4', 'video/webm', 'application/pdf'],
    optimizeDimensions: true,
    generateThumbnails: true,
  },
  notifications: {
    onCreated: true,
    onSubmittedForReview: true,
    onApproved: true,
    onPublished: true,
    onUpdated: true,
    onClientPermissionPending: true,
  },
  accessControl: {
    'Super Admin': { create: true, edit: true, publish: true, delete: true, manageCategories: true, viewAnalytics: true, manageSettings: true },
    Admin: { create: true, edit: true, publish: true, delete: true, manageCategories: true, viewAnalytics: true, manageSettings: true },
    Manager: { create: true, edit: true, publish: false, delete: false, manageCategories: true, viewAnalytics: true, manageSettings: false },
    'Content Manager': { create: true, edit: true, publish: false, delete: false, manageCategories: true, viewAnalytics: true, manageSettings: false },
    'Sales Executive': { create: false, edit: false, publish: false, delete: false, manageCategories: false, viewAnalytics: true, manageSettings: false },
    Employee: { create: true, edit: true, publish: false, delete: false, manageCategories: false, viewAnalytics: false, manageSettings: false },
  },
};

const VALID_PORTFOLIO_STATUSES = [
  'Draft',
  'In Review',
  'Changes Requested',
  'Approved',
  'Published',
  'Unpublished',
  'Archived',
];

function slugify(input: string): string {
  return String(input || 'portfolio-project')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `project-${Date.now()}`;
}

function normalizeRoleName(role?: string): string {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'super_admin' || r === 'super admin' || r === 'superadmin') return 'Super Admin';
  if (r === 'admin') return 'Admin';
  if (r === 'manager') return 'Manager';
  if (r === 'content manager' || r === 'content_manager') return 'Content Manager';
  if (r === 'sales executive' || r === 'sales_executive') return 'Sales Executive';
  return 'Employee';
}

async function getOrgSettings(orgId = 'default_org') {
  const rows = await enterpriseRepository.list('portfolio_settings');
  const existing = rows.find((r: any) => !r.organizationId || r.organizationId === orgId) || rows[0];
  if (!existing) {
    return enterpriseRepository.insert('portfolio_settings', {
      ...DEFAULT_PORTFOLIO_SETTINGS,
      organizationId: orgId,
    });
  }
  return {
    ...DEFAULT_PORTFOLIO_SETTINGS,
    ...existing,
    general: { ...DEFAULT_PORTFOLIO_SETTINGS.general, ...(existing.general || {}) },
    branding: { ...DEFAULT_PORTFOLIO_SETTINGS.branding, ...(existing.branding || {}) },
    seo: { ...DEFAULT_PORTFOLIO_SETTINGS.seo, ...(existing.seo || {}) },
    publishing: { ...DEFAULT_PORTFOLIO_SETTINGS.publishing, ...(existing.publishing || {}) },
    media: { ...DEFAULT_PORTFOLIO_SETTINGS.media, ...(existing.media || {}) },
    notifications: { ...DEFAULT_PORTFOLIO_SETTINGS.notifications, ...(existing.notifications || {}) },
    accessControl: { ...DEFAULT_PORTFOLIO_SETTINGS.accessControl, ...(existing.accessControl || {}) },
  };
}

function checkPermission(settings: any, roleRaw: string | undefined, permKey: string): boolean {
  const role = normalizeRoleName(roleRaw);
  if (role === 'Super Admin' || role === 'Admin') return true;
  const roleMatrix = settings?.accessControl?.[role];
  if (!roleMatrix) return permKey === 'create' || permKey === 'edit';
  return Boolean(roleMatrix[permKey]);
}

async function logPortfolioActivity(params: {
  action: string;
  actor?: string;
  actorRole?: string;
  portfolioId?: string;
  projectTitle?: string;
  previousStatus?: string;
  newStatus?: string;
  details?: string;
  notify?: boolean;
  notifyCategory?: string;
  notifyPriority?: 'Low' | 'Medium' | 'High';
  notifyMessage?: string;
  organizationId?: string;
}) {
  const orgId = params.organizationId || 'default_org';
  const now = new Date().toISOString();
  try {
    await enterpriseRepository.insert('portfolio_activity_logs', {
      action: params.action,
      actor: params.actor || 'Admin',
      actorRole: params.actorRole || 'Admin',
      portfolioId: params.portfolioId || '',
      projectTitle: params.projectTitle || '',
      previousStatus: params.previousStatus || '',
      newStatus: params.newStatus || '',
      details: params.details || '',
      organizationId: orgId,
      timestamp: now,
    });

    if (params.notify) {
      await enterpriseRepository.insert('portfolio_notifications', {
        category: params.notifyCategory || params.action,
        priority: params.notifyPriority || 'Medium',
        title: `${params.action}${params.projectTitle ? `: ${params.projectTitle}` : ''}`,
        message: params.notifyMessage || params.details || params.action,
        portfolioId: params.portfolioId || '',
        projectTitle: params.projectTitle || '',
        read: false,
        dismissed: false,
        organizationId: orgId,
      });
    }
  } catch {
    // Non-fatal logging
  }
}

function flattenTechStack(techStack: Record<string, string[]> | undefined, existingList: string[] | undefined): string[] {
  const combined = new Set<string>(Array.isArray(existingList) ? existingList.filter(Boolean) : []);
  if (techStack && typeof techStack === 'object') {
    Object.values(techStack).forEach((arr) => {
      if (Array.isArray(arr)) {
        arr.forEach((t) => {
          if (String(t || '').trim()) combined.add(String(t).trim());
        });
      }
    });
  }
  return Array.from(combined);
}

function sanitizeForPublic(item: any) {
  const allowClientName = item.showClientName !== false;
  const allowClientLogo = Boolean(item.showClientLogo);
  const allowDetails = item.showProjectDetails !== false;

  return {
    id: item.id,
    portfolioCode: item.portfolioCode,
    slug: item.slug || slugify(item.title),
    title: item.title,
    projectType: item.projectType || 'Client Project',
    category: item.category || 'Website Development',
    industry: item.industry || '',
    clientName: allowClientName ? (item.clientCompany || item.clientName || '') : 'Confidential Client',
    clientLogo: allowClientLogo && item.clientLogo ? item.clientLogo : undefined,
    clientWebsite: allowClientName ? (item.clientWebsite || '') : '',
    clientTestimonial: allowClientName ? (item.clientTestimonial || item.clientFeedback || '') : '',
    thumbnail: item.thumbnail || item.coverImage || '',
    coverImage: item.coverImage || item.thumbnail || '',
    featuredCoverImage: item.featuredCoverImage || item.coverImage || item.thumbnail || '',
    featuredDescription: item.featuredDescription || item.shortDescription || item.description || '',
    gallery: Array.isArray(item.gallery) ? item.gallery : [],
    mediaItems: Array.isArray(item.mediaItems) ? item.mediaItems : [],
    demoVideoUrl: item.demoVideoUrl || '',
    shortDescription: item.shortDescription || item.description || '',
    description: allowDetails ? (item.detailedDescription || item.description || item.shortDescription || '') : (item.shortDescription || item.description || ''),
    objectives: allowDetails ? (item.objectives || '') : '',
    challenges: allowDetails ? (item.challenges || item.problemStatement || '') : '',
    solutionsProvided: allowDetails ? (item.solutionsProvided || item.solution || '') : '',
    highlights: Array.isArray(item.highlights) ? item.highlights : [],
    keyFeatures: Array.isArray(item.keyFeatures) ? item.keyFeatures : [],
    deliverables: allowDetails && Array.isArray(item.deliverables) ? item.deliverables : [],
    outcomes: allowDetails ? (item.outcomes || item.businessImpact || item.measurableResults || '') : '',
    developmentApproach: allowDetails ? (item.developmentApproach || '') : '',
    completionDate: item.completionDate || '',
    duration: item.duration || '',
    technologies: Array.isArray(item.technologies) ? item.technologies : [],
    techStack: item.techStack || {},
    projectUrl: item.projectUrl || item.liveUrl || '',
    liveUrl: item.liveUrl || item.projectUrl || '',
    demoUrl: item.demoUrl || '',
    documentationUrl: item.documentationUrl || '',
    relatedServiceId: item.relatedServiceId || '',
    relatedServiceName: item.relatedServiceName || '',
    achievements: Array.isArray(item.achievements) ? item.achievements : [],
    performanceImprovements: allowDetails ? (item.performanceImprovements || '') : '',
    awards: item.awards || '',
    featured: Boolean(item.featured),
    homepageVisible: item.homepageVisible !== false,
    displayPriority: Number(item.displayPriority || 0),
    seoTitle: item.seoTitle || `${item.title} | SR WEBWORKS Portfolio`,
    seoDescription: item.seoDescription || item.shortDescription || item.description || '',
    seoKeywords: Array.isArray(item.seoKeywords) ? item.seoKeywords : [],
    socialImage: item.socialImage || item.coverImage || item.thumbnail || '',
    caseStudy: allowDetails ? (item.caseStudy || '') : '',
    publishedAt: item.publishedAt || item.updatedAt,
    viewsCount: Number(item.publicViewsCount || 0),
  };
}

function validatePublishReadiness(item: any, settings: any): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!String(item.title || '').trim()) missing.push('Project Title');
  if (!String(item.category || '').trim()) missing.push('Project Category');
  if (!String(item.shortDescription || item.description || '').trim()) missing.push('Short or Detailed Description');

  if (settings?.publishing?.requireClientPermission) {
    if (item.clientApprovalStatus === 'Rejected') {
      missing.push('Client publishing approval was rejected');
    } else if (item.clientName && item.showClientName !== false && item.clientApprovalStatus === 'Pending') {
      missing.push('Client permission verification is still Pending');
    }
    if (item.showProjectDetails === false && item.clientApprovalStatus === 'Pending') {
      missing.push('Permission to Display Project Details or Client Approval required');
    }
  }
  return { ok: missing.length === 0, missing };
}

function resolveDateCutoff(range?: string, customFrom?: string, customTo?: string): { fromMs: number; toMs: number } {
  const now = new Date();
  const toMs = customTo ? new Date(`${customTo}T23:59:59.999Z`).getTime() : Date.now();
  let fromDate = new Date(0);

  switch (range) {
    case 'today':
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      break;
    case 'week':
      fromDate = new Date(Date.now() - 7 * 86400000);
      break;
    case 'month':
      fromDate = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case 'last_month': {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      return { fromMs: start.getTime(), toMs: end.getTime() };
    }
    case 'quarter': {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      fromDate = new Date(now.getFullYear(), qMonth, 1);
      break;
    }
    case 'year':
      fromDate = new Date(now.getFullYear(), 0, 1);
      break;
    case 'custom':
      if (customFrom) fromDate = new Date(`${customFrom}T00:00:00.000Z`);
      break;
    default:
      fromDate = new Date(0);
  }
  return { fromMs: fromDate.getTime(), toMs };
}

export class PortfolioController {
  // ================= PUBLIC WEBSITE API (NO AUTH, SANITIZED) =================
  async getPublicPortfolio(req: Request, res: Response, next: NextFunction) {
    try {
      const [allProjects, categories, caseStudies, settings] = await Promise.all([
        enterpriseRepository.list('portfolio'),
        enterpriseRepository.list('portfolio_categories'),
        enterpriseRepository.list('portfolio_case_studies'),
        getOrgSettings('default_org'),
      ]);

      const { category, tech, search, featured } = req.query;
      let published = allProjects.filter(
        (p: any) => p.status === 'Published' && p.publicVisibility !== false
      );

      published.sort((a: any, b: any) => {
        if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
        return Number(b.displayPriority || 0) - Number(a.displayPriority || 0);
      });

      if (category && category !== 'All') {
        published = published.filter((p: any) => p.category === category);
      }
      if (tech && tech !== 'All') {
        const tq = String(tech).toLowerCase();
        published = published.filter((p: any) =>
          (Array.isArray(p.technologies) ? p.technologies : []).some((t: string) => t.toLowerCase() === tq)
        );
      }
      if (featured === 'true') {
        published = published.filter((p: any) => Boolean(p.featured) && p.homepageVisible !== false);
      }
      if (search && String(search).trim()) {
        const q = String(search).toLowerCase();
        published = published.filter((p: any) =>
          `${p.title} ${p.category} ${p.shortDescription || p.description || ''} ${(p.technologies || []).join(' ')}`
            .toLowerCase()
            .includes(q)
        );
      }

      const activeCategories = categories.filter((c: any) => c.status === 'Active');
      const publishedCases = caseStudies
        .filter((cs: any) => cs.status === 'Published')
        .map((cs: any) => ({
          id: cs.id,
          caseStudyCode: cs.caseStudyCode,
          slug: cs.slug || slugify(cs.title),
          title: cs.title,
          relatedPortfolioId: cs.relatedPortfolioId,
          relatedPortfolioTitle: cs.relatedPortfolioTitle,
          projectOverview: cs.projectOverview,
          clientBackground: cs.clientBackground,
          businessProblem: cs.businessProblem,
          proposedSolution: cs.proposedSolution,
          keyFeatures: cs.keyFeatures || [],
          technologies: cs.technologies || [],
          finalDeliverables: cs.finalDeliverables || [],
          resultsAchievements: cs.resultsAchievements || '',
          clientFeedback: cs.clientFeedback || '',
          gallery: cs.gallery || [],
          publishedAt: cs.publishedAt || cs.updatedAt,
        }));

      res.json({
        success: true,
        data: {
          projects: published.map(sanitizeForPublic),
          categories: activeCategories.map((c: any) => ({
            id: c.id,
            name: c.name,
            icon: c.icon,
            description: c.description,
          })),
          caseStudies: publishedCases,
          branding: {
            title: settings.general?.portfolioTitle || DEFAULT_PORTFOLIO_SETTINGS.general.portfolioTitle,
            intro: settings.general?.companyIntro || DEFAULT_PORTFOLIO_SETTINGS.general.companyIntro,
            seoTitle: settings.seo?.defaultSeoTitle,
            seoDescription: settings.seo?.defaultMetaDescription,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async getPublicPortfolioDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const key = String(req.params.idOrSlug || '');
      const [allProjects, caseStudies, services] = await Promise.all([
        enterpriseRepository.list('portfolio'),
        enterpriseRepository.list('portfolio_case_studies'),
        enterpriseRepository.list('services'),
      ]);

      const found = allProjects.find(
        (p: any) =>
          p.status === 'Published' &&
          p.publicVisibility !== false &&
          (String(p.id) === key || String(p.slug || '') === key || String(p.portfolioCode || '') === key)
      );

      if (!found) {
        return res.status(404).json({ success: false, message: 'Published portfolio project not found.' });
      }

      const relatedProjects = allProjects
        .filter(
          (p: any) =>
            p.id !== found.id &&
            p.status === 'Published' &&
            p.publicVisibility !== false &&
            p.category === found.category
        )
        .slice(0, 3)
        .map(sanitizeForPublic);

      const linkedCaseStudies = caseStudies.filter(
        (cs: any) => cs.status === 'Published' && String(cs.relatedPortfolioId) === String(found.id)
      );

      const relatedServices = services
        .filter(
          (s: any) =>
            s.status === 'Active' &&
            (String(s.id) === String(found.relatedServiceId) || s.category === found.category)
        )
        .slice(0, 3)
        .map((s: any) => ({
          id: s.id,
          name: s.name,
          category: s.category,
          shortDescription: s.shortDescription,
        }));

      res.json({
        success: true,
        data: {
          project: sanitizeForPublic(found),
          caseStudies: linkedCaseStudies,
          relatedProjects,
          relatedServices,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async trackPublicEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const eventType = String(req.body?.eventType || 'view');
      const project = await enterpriseRepository.getById('portfolio', id);
      if (!project || project.status !== 'Published') {
        return res.status(404).json({ success: false, message: 'Published project not found' });
      }

      await enterpriseRepository.insert('portfolio_analytics', {
        portfolioId: project.id,
        portfolioTitle: project.title,
        category: project.category || 'General',
        eventType,
        visitorType: 'external',
        referrer: String(req.headers.referer || req.body?.referrer || ''),
        organizationId: project.organizationId || 'default_org',
      });

      const updates: Record<string, any> = {};
      if (eventType === 'view' || eventType === 'case_study_view') {
        updates.viewsCount = Number(project.viewsCount || 0) + 1;
        updates.publicViewsCount = Number(project.publicViewsCount || 0) + 1;
      } else if (eventType === 'demo_click' || eventType === 'live_click') {
        updates.demoClicksCount = Number(project.demoClicksCount || 0) + 1;
      }
      if (Object.keys(updates).length > 0) {
        await enterpriseRepository.update('portfolio', id, updates);
      }

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  async submitPublicEnquiry(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { name, email, phone, company, message } = req.body || {};
      if (!String(name || '').trim() || !String(email || '').trim()) {
        return res.status(400).json({ success: false, message: 'Name and email are required.' });
      }

      const project = await enterpriseRepository.getById('portfolio', id);
      if (!project || project.status !== 'Published') {
        return res.status(404).json({ success: false, message: 'Published project not found.' });
      }

      const orgId = project.organizationId || 'default_org';
      const lead = await crmRepository.createLead({
        name: String(name).trim(),
        email: String(email).trim(),
        phone: String(phone || '').trim(),
        company: String(company || '').trim(),
        projectType: project.category || 'Portfolio Inquiry',
        message: `[Portfolio Showcase Inquiry: ${project.title} (${project.portfolioCode})]\n${String(message || '').trim()}`,
        source: 'Public Portfolio',
        status: 'New',
        priority: 'High',
        portfolioId: project.id,
        portfolioCode: project.portfolioCode,
        portfolioTitle: project.title,
        organizationId: orgId,
      });

      await Promise.all([
        enterpriseRepository.update('portfolio', project.id, {
          enquiriesCount: Number(project.enquiriesCount || 0) + 1,
        }),
        enterpriseRepository.insert('portfolio_analytics', {
          portfolioId: project.id,
          portfolioTitle: project.title,
          category: project.category || 'General',
          eventType: 'enquiry',
          visitorType: 'external',
          metadata: { leadId: lead.id, clientEmail: email },
          organizationId: orgId,
        }),
        logPortfolioActivity({
          action: 'Portfolio Enquiry Received',
          actor: String(name).trim(),
          actorRole: 'Public Visitor',
          portfolioId: project.id,
          projectTitle: project.title,
          details: `Enquiry from ${name} (${email}) regarding ${project.title}`,
          notify: true,
          notifyCategory: 'Portfolio Enquiry',
          notifyPriority: 'High',
          organizationId: orgId,
        }),
      ]);

      res.status(201).json({
        success: true,
        data: { leadId: lead.id },
        message: 'Thank you! Your enquiry has been received by SR WEBWORKS.',
      });
    } catch (err) {
      next(err);
    }
  }

  // ================= BMS PORTFOLIO PROJECTS CRUD =================
  async getPortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio');
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createPortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const settings = await getOrgSettings(orgId);
      if (!checkPermission(settings, req.user?.role, 'create')) {
        return res.status(403).json({ success: false, message: 'You do not have permission to create portfolio entries.' });
      }

      const requestedStatus = VALID_PORTFOLIO_STATUSES.includes(req.body.status)
        ? req.body.status
        : settings.general?.defaultStatus || 'Draft';

      if (requestedStatus === 'Published') {
        if (!checkPermission(settings, req.user?.role, 'publish')) {
          return res.status(403).json({ success: false, message: 'Only authorized Admins can publish directly. Please save as Draft or Submit for Review.' });
        }
        const check = validatePublishReadiness(req.body, settings);
        if (!check.ok) {
          return res.status(400).json({
            success: false,
            message: `Cannot publish yet. Missing or unverified: ${check.missing.join(', ')}`,
            missing: check.missing,
          });
        }
      }

      const portfolioCode = req.body.portfolioCode || `PTF-${Math.floor(1000 + Math.random() * 9000)}`;
      const slug = req.body.slug ? slugify(req.body.slug) : slugify(req.body.title || portfolioCode);
      const mergedTech = flattenTechStack(req.body.techStack, req.body.technologies);

      const saved = await enterpriseRepository.insert('portfolio', {
        ...req.body,
        portfolioCode,
        slug,
        technologies: mergedTech,
        status: requestedStatus,
        featured: Boolean(req.body.featured),
        publicVisibility: req.body.publicVisibility !== false,
        homepageVisible: req.body.homepageVisible !== false,
        showClientName: req.body.showClientName !== false,
        showClientLogo: Boolean(req.body.showClientLogo),
        showProjectDetails: req.body.showProjectDetails !== false,
        clientApprovalStatus: req.body.clientApprovalStatus || 'Approved',
        publishedAt: requestedStatus === 'Published' ? new Date().toISOString() : undefined,
        createdBy: req.user?.role || req.user?.id || 'Admin',
        viewsCount: 0,
        publicViewsCount: 0,
        internalViewsCount: 0,
        demoClicksCount: 0,
        enquiriesCount: 0,
        approvals: req.body.approvals || [],
        organizationId: orgId,
      });

      await logPortfolioActivity({
        action: requestedStatus === 'Published' ? 'Project Created & Published' : 'Project Created',
        actor: req.user?.role || 'Admin',
        actorRole: req.user?.role,
        portfolioId: saved.id,
        projectTitle: saved.title,
        newStatus: saved.status,
        details: `${saved.portfolioCode} (${saved.category}) saved as ${saved.status}`,
        notify: Boolean(settings.notifications?.onCreated),
        notifyCategory: 'Project Created',
        organizationId: orgId,
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  async updatePortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const orgId = req.user?.organizationId || 'default_org';
      const settings = await getOrgSettings(orgId);
      if (!checkPermission(settings, req.user?.role, 'edit')) {
        return res.status(403).json({ success: false, message: 'You do not have permission to edit portfolio projects.' });
      }

      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Portfolio project not found' });

      const mergedCandidate = { ...existing, ...req.body };
      const nextStatus = req.body.status || existing.status;

      if (nextStatus === 'Published' && existing.status !== 'Published') {
        if (!checkPermission(settings, req.user?.role, 'publish')) {
          return res.status(403).json({ success: false, message: 'You do not have permission to publish portfolio projects.' });
        }
        const check = validatePublishReadiness(mergedCandidate, settings);
        if (!check.ok) {
          return res.status(400).json({
            success: false,
            message: `Cannot publish project: ${check.missing.join(', ')}`,
            missing: check.missing,
          });
        }
      }

      const mergedTech = flattenTechStack(mergedCandidate.techStack, mergedCandidate.technologies);
      const updatePayload: Record<string, any> = {
        ...req.body,
        technologies: mergedTech,
      };
      if (req.body.slug) updatePayload.slug = slugify(req.body.slug);
      if (nextStatus === 'Published' && !existing.publishedAt) {
        updatePayload.publishedAt = new Date().toISOString();
      }

      const updated = await enterpriseRepository.update('portfolio', id, updatePayload);

      await logPortfolioActivity({
        action: 'Project Updated',
        actor: req.user?.role || 'Admin',
        actorRole: req.user?.role,
        portfolioId: id,
        projectTitle: updated?.title || existing.title,
        previousStatus: existing.status,
        newStatus: updated?.status || existing.status,
        details: `Updated portfolio project details`,
        notify: Boolean(settings.notifications?.onUpdated),
        notifyCategory: 'Project Updated',
        organizationId: orgId,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async deletePortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const orgId = req.user?.organizationId || 'default_org';
      const settings = await getOrgSettings(orgId);
      if (!checkPermission(settings, req.user?.role, 'delete')) {
        return res.status(403).json({ success: false, message: 'You do not have permission to permanently delete portfolio projects.' });
      }
      const existing = await enterpriseRepository.getById('portfolio', id);
      await enterpriseRepository.remove('portfolio', id);

      if (existing) {
        await logPortfolioActivity({
          action: 'Project Deleted',
          actor: req.user?.role || 'Admin',
          actorRole: req.user?.role,
          portfolioId: id,
          projectTitle: existing.title,
          previousStatus: existing.status,
          details: `Permanently removed ${existing.portfolioCode} (linked internal projects & clients preserved)`,
          organizationId: orgId,
        });
      }
      res.json({ success: true, message: 'Portfolio entry deleted safely' });
    } catch (err) {
      next(err);
    }
  }

  async duplicatePortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Portfolio project not found' });

      const {
        id: _dropId,
        createdAt: _c,
        updatedAt: _u,
        publishedAt: _p,
        viewsCount: _v,
        publicViewsCount: _pv,
        internalViewsCount: _iv,
        demoClicksCount: _dc,
        enquiriesCount: _eq,
        relatedProjectId: _rp,
        ...rest
      } = existing;

      const newCode = `PTF-${Math.floor(1000 + Math.random() * 9000)}`;
      const saved = await enterpriseRepository.insert('portfolio', {
        ...rest,
        portfolioCode: newCode,
        title: `${existing.title} (Copy)`,
        slug: slugify(`${existing.title}-copy-${newCode}`),
        status: 'Draft',
        featured: false,
        viewsCount: 0,
        publicViewsCount: 0,
        internalViewsCount: 0,
        demoClicksCount: 0,
        enquiriesCount: 0,
        approvals: [],
      });

      await logPortfolioActivity({
        action: 'Project Duplicated',
        actor: req.user?.role || 'Admin',
        portfolioId: saved.id,
        projectTitle: saved.title,
        newStatus: 'Draft',
        details: `Duplicated from ${existing.portfolioCode}`,
        organizationId: req.user?.organizationId || 'default_org',
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  async transitionWorkflow(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { action, notes, featured } = req.body || {};
      const orgId = req.user?.organizationId || 'default_org';
      const settings = await getOrgSettings(orgId);
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Portfolio project not found' });

      const actor = req.user?.role || 'Admin';
      const prevStatus = existing.status;
      const prevApprovals = Array.isArray(existing.approvals) ? existing.approvals : [];
      const patch: Record<string, any> = {};
      let logLabel = 'Workflow Updated';
      let notify = false;

      switch (action) {
        case 'submit_review':
          patch.status = 'In Review';
          patch.submittedBy = actor;
          logLabel = 'Submitted for Review';
          notify = Boolean(settings.notifications?.onSubmittedForReview);
          break;
        case 'approve':
          if (!checkPermission(settings, req.user?.role, 'publish')) {
            return res.status(403).json({ success: false, message: 'Only authorized Admins can approve portfolio entries.' });
          }
          patch.status = 'Approved';
          patch.reviewedBy = actor;
          patch.reviewNotes = notes || '';
          logLabel = 'Project Approved';
          notify = Boolean(settings.notifications?.onApproved);
          break;
        case 'request_changes':
          if (!checkPermission(settings, req.user?.role, 'publish')) {
            return res.status(403).json({ success: false, message: 'Only authorized Admins can request review changes.' });
          }
          patch.status = 'Changes Requested';
          patch.reviewedBy = actor;
          patch.reviewNotes = notes || 'Please complete missing project/client details.';
          logLabel = 'Changes Requested';
          notify = true;
          break;
        case 'publish': {
          if (!checkPermission(settings, req.user?.role, 'publish')) {
            return res.status(403).json({ success: false, message: 'Only authorized Admins can publish to the public website.' });
          }
          const check = validatePublishReadiness(existing, settings);
          if (!check.ok) {
            return res.status(400).json({
              success: false,
              message: `Publishing blocked: ${check.missing.join(', ')}`,
              missing: check.missing,
            });
          }
          patch.status = 'Published';
          patch.publicVisibility = true;
          patch.publishedAt = new Date().toISOString();
          patch.reviewedBy = actor;
          logLabel = 'Project Published';
          notify = Boolean(settings.notifications?.onPublished);
          break;
        }
        case 'unpublish':
          if (!checkPermission(settings, req.user?.role, 'publish')) {
            return res.status(403).json({ success: false, message: 'Only authorized Admins can unpublish projects.' });
          }
          patch.status = 'Unpublished';
          patch.publicVisibility = false;
          logLabel = 'Project Unpublished';
          notify = true;
          break;
        case 'archive':
          patch.previousStatus = existing.status;
          patch.status = 'Archived';
          patch.archivedAt = new Date().toISOString();
          patch.featured = false;
          logLabel = 'Project Archived';
          break;
        case 'restore':
          patch.status = existing.previousStatus && existing.previousStatus !== 'Archived' ? existing.previousStatus : 'Draft';
          patch.archivedAt = null;
          logLabel = 'Project Restored';
          break;
        case 'toggle_featured': {
          const nextFeatured = typeof featured === 'boolean' ? featured : !existing.featured;
          if (nextFeatured && existing.status !== 'Published') {
            return res.status(400).json({
              success: false,
              message: 'Only Published portfolio projects with verified permissions can be marked as Featured.',
            });
          }
          patch.featured = nextFeatured;
          logLabel = nextFeatured ? 'Project Featured' : 'Project Unfeatured';
          break;
        }
        default:
          return res.status(400).json({ success: false, message: `Unsupported workflow action: ${action}` });
      }

      patch.approvals = [
        {
          id: `apr-${Date.now()}`,
          action: logLabel,
          actor,
          notes: notes || '',
          previousStatus: prevStatus,
          newStatus: patch.status || existing.status,
          timestamp: new Date().toISOString(),
        },
        ...prevApprovals,
      ];

      const updated = await enterpriseRepository.update('portfolio', id, patch);

      await logPortfolioActivity({
        action: logLabel,
        actor,
        actorRole: req.user?.role,
        portfolioId: id,
        projectTitle: existing.title,
        previousStatus: prevStatus,
        newStatus: updated?.status || existing.status,
        details: notes || `${logLabel} executed by ${actor}`,
        notify,
        notifyCategory: logLabel,
        organizationId: orgId,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async reorderFeaturedPortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { orderedIds } = req.body || {};
      if (!Array.isArray(orderedIds)) {
        return res.status(400).json({ success: false, message: 'orderedIds array required' });
      }
      const total = orderedIds.length;
      for (let i = 0; i < orderedIds.length; i++) {
        await enterpriseRepository.update('portfolio', String(orderedIds[i]), {
          displayPriority: total - i,
        });
      }
      res.json({ success: true, message: 'Featured project priority order updated' });
    } catch (err) {
      next(err);
    }
  }

  async trackInternalPreview(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Not found' });

      await enterpriseRepository.insert('portfolio_analytics', {
        portfolioId: existing.id,
        portfolioTitle: existing.title,
        category: existing.category || 'General',
        eventType: 'preview',
        visitorType: 'internal_preview',
        organizationId: req.user?.organizationId || 'default_org',
      });

      await enterpriseRepository.update('portfolio', id, {
        internalViewsCount: Number(existing.internalViewsCount || 0) + 1,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  // ================= IMPORT COMPLETED PROJECT =================
  async getImportableProjects(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const [allProjects, portfolio] = await Promise.all([
        workRepository.getProjects(),
        enterpriseRepository.list('portfolio'),
      ]);

      const importedProjectIds = new Set(
        portfolio.map((p: any) => String(p.relatedProjectId || '')).filter(Boolean)
      );

      // Eligible completed projects (Status Completed/Done, 100% progress, or DEPLOYMENT phase)
      const eligible = allProjects
        .filter((proj: any) => {
          const st = String(proj.status || '').toLowerCase();
          const ph = String(proj.phase || '').toUpperCase();
          const prog = Number(proj.progress || 0);
          return st === 'completed' || st === 'done' || prog >= 100 || ph === 'DEPLOYMENT';
        })
        .map((proj: any) => ({
          id: proj.id,
          projectCode: proj.projectCode || '',
          name: proj.name || 'Untitled Project',
          client: proj.client || '',
          category: proj.category || proj.projectType || 'Website Development',
          description: proj.description || '',
          startDate: proj.startDate || '',
          dueDate: proj.dueDate || '',
          status: proj.status || '',
          phase: proj.phase || '',
          progress: Number(proj.progress || 0),
          technologies: Array.isArray(proj.technologies) ? proj.technologies : [],
          deliverables: Array.isArray(proj.deliverables) ? proj.deliverables : [],
          milestones: Array.isArray(proj.milestones) ? proj.milestones : [],
          // Exclude internal budgets, employee emails, salaries, private internal notes!
          alreadyImported: importedProjectIds.has(String(proj.id)),
        }));

      res.json({ success: true, data: eligible });
    } catch (err) {
      next(err);
    }
  }

  async importCompletedProject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { projectId, overrides } = req.body || {};
      if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required' });

      const [project, existingPortfolio] = await Promise.all([
        workRepository.getProjectById(String(projectId)),
        enterpriseRepository.list('portfolio'),
      ]);

      if (!project) return res.status(404).json({ success: false, message: 'Internal project not found' });

      const duplicate = existingPortfolio.find((p: any) => String(p.relatedProjectId) === String(projectId));
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: `This project (${project.name}) is already imported in Portfolio as ${duplicate.portfolioCode}.`,
        });
      }

      const portfolioCode = `PTF-${Math.floor(1000 + Math.random() * 9000)}`;
      const title = String(overrides?.title || project.name || 'Completed Project').trim();
      const orgId = req.user?.organizationId || 'default_org';

      // Extract image attachments only (never private PDF/docs automatically)
      const publicImages = Array.isArray(project.attachments)
        ? project.attachments
            .filter((a: any) => /\.(png|jpe?g|webp|gif|svg)$/i.test(String(a.name || a.url || '')))
            .map((a: any) => a.url)
        : [];

      const saved = await enterpriseRepository.insert('portfolio', {
        portfolioCode,
        slug: slugify(title),
        title,
        projectType: 'Client Project',
        clientName: overrides?.clientName ?? (project.client || ''),
        clientCompany: overrides?.clientCompany ?? (project.client || ''),
        category: overrides?.category || project.category || 'Website Development',
        shortDescription: overrides?.shortDescription || project.description || `${title} delivered by SR WEBWORKS.`,
        description: overrides?.description || project.description || `${title} completed cleanly with full milestone delivery.`,
        startDate: project.startDate || '',
        completionDate: overrides?.completionDate || project.dueDate || new Date().toISOString().slice(0, 10),
        completionStatus: 'Completed',
        technologies: Array.isArray(overrides?.technologies)
          ? overrides.technologies
          : Array.isArray(project.technologies)
            ? project.technologies
            : [],
        deliverables: Array.isArray(overrides?.deliverables)
          ? overrides.deliverables
          : Array.isArray(project.deliverables)
            ? project.deliverables
            : [],
        milestones: Array.isArray(project.milestones) ? project.milestones : [],
        thumbnail: publicImages[0] || '',
        coverImage: publicImages[0] || '',
        gallery: publicImages,
        relatedProjectId: project.id,
        relatedProjectName: `${project.projectCode ? `${project.projectCode} - ` : ''}${project.name}`,
        // Always draft & pending client permission verification upon import!
        status: 'Draft',
        featured: false,
        publicVisibility: false,
        showClientName: Boolean(overrides?.showClientName ?? true),
        showClientLogo: false,
        showProjectDetails: Boolean(overrides?.showProjectDetails ?? true),
        clientApprovalStatus: 'Pending',
        createdBy: req.user?.role || 'Admin',
        viewsCount: 0,
        publicViewsCount: 0,
        internalViewsCount: 0,
        demoClicksCount: 0,
        enquiriesCount: 0,
        approvals: [
          {
            id: `apr-${Date.now()}`,
            action: 'Imported from Completed Project',
            actor: req.user?.role || 'Admin',
            notes: `Imported safely from internal project ${project.projectCode || project.id} into Draft`,
            newStatus: 'Draft',
            timestamp: new Date().toISOString(),
          },
        ],
        organizationId: orgId,
      });

      await logPortfolioActivity({
        action: 'Completed Project Imported',
        actor: req.user?.role || 'Admin',
        portfolioId: saved.id,
        projectTitle: saved.title,
        newStatus: 'Draft',
        details: `Imported internal project "${project.name}" into Draft awaiting review & client permission`,
        notify: true,
        notifyCategory: 'Client Permission Required',
        notifyPriority: 'Medium',
        organizationId: orgId,
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  // ================= MEDIA MANAGEMENT =================
  async uploadPortfolioMedia(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Portfolio project not found' });

      const files = ((req as any).files || []) as Array<Express.Multer.File>;
      if (files.length === 0) return res.status(400).json({ success: false, message: 'No valid media files provided' });

      const mediaCategory = String(req.body?.mediaCategory || 'gallery');
      const caption = String(req.body?.caption || '');
      const altText = String(req.body?.altText || existing.title || 'Portfolio showcase image');

      const newItems = files.map((f) => ({
        id: `med-${crypto.randomUUID().slice(0, 8)}`,
        url: `/uploads/${f.filename}`,
        filename: f.originalname,
        mimeType: f.mimetype,
        size: f.size,
        category: mediaCategory,
        caption: caption || f.originalname.replace(/\.[^.]+$/, ''),
        altText,
        uploadedAt: new Date().toISOString(),
      }));

      const prevGallery = Array.isArray(existing.gallery) ? existing.gallery : [];
      const prevMediaItems = Array.isArray(existing.mediaItems) ? existing.mediaItems : [];
      const imageUrls = newItems.filter((m) => !m.mimeType.startsWith('video/') && m.mimeType !== 'application/pdf').map((m) => m.url);
      const videoUrl = newItems.find((m) => m.mimeType.startsWith('video/'))?.url;

      const patch: Record<string, any> = {
        gallery: [...prevGallery, ...imageUrls],
        mediaItems: [...prevMediaItems, ...newItems],
      };

      if (mediaCategory === 'thumbnail' && imageUrls[0]) patch.thumbnail = imageUrls[0];
      else if (!existing.thumbnail && imageUrls[0]) patch.thumbnail = imageUrls[0];

      if (mediaCategory === 'cover' && imageUrls[0]) patch.coverImage = imageUrls[0];
      else if (!existing.coverImage && imageUrls[0]) patch.coverImage = imageUrls[0];

      if (videoUrl) patch.demoVideoUrl = videoUrl;

      const updated = await enterpriseRepository.update('portfolio', id, patch);

      await logPortfolioActivity({
        action: 'Portfolio Media Updated',
        actor: req.user?.role || 'Admin',
        portfolioId: id,
        projectTitle: existing.title,
        details: `Uploaded ${files.length} media file(s) (${mediaCategory})`,
        organizationId: req.user?.organizationId || 'default_org',
      });

      res.json({ success: true, data: updated, uploaded: newItems });
    } catch (err) {
      next(err);
    }
  }

  async updatePortfolioMedia(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { mediaItems, gallery, thumbnail, coverImage, removeUrl } = req.body || {};
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Not found' });

      const patch: Record<string, any> = {};
      if (Array.isArray(mediaItems)) patch.mediaItems = mediaItems;
      if (Array.isArray(gallery)) patch.gallery = gallery;
      if (typeof thumbnail === 'string') patch.thumbnail = thumbnail;
      if (typeof coverImage === 'string') patch.coverImage = coverImage;

      if (removeUrl) {
        patch.gallery = (Array.isArray(patch.gallery || existing.gallery) ? patch.gallery || existing.gallery : []).filter(
          (u: string) => u !== removeUrl
        );
        patch.mediaItems = (Array.isArray(patch.mediaItems || existing.mediaItems) ? patch.mediaItems || existing.mediaItems : []).filter(
          (m: any) => m.url !== removeUrl
        );
        if ((patch.thumbnail || existing.thumbnail) === removeUrl) patch.thumbnail = patch.gallery[0] || '';
        if ((patch.coverImage || existing.coverImage) === removeUrl) patch.coverImage = patch.gallery[0] || '';
        // Remove safely from disk if inside /uploads/
        if (String(removeUrl).startsWith('/uploads/')) {
          const diskPath = path.join(process.cwd(), 'public', String(removeUrl));
          if (fs.existsSync(diskPath)) {
            try { fs.unlinkSync(diskPath); } catch { /* ignore */ }
          }
        }
      }

      const updated = await enterpriseRepository.update('portfolio', id, patch);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async getAllMedia(req: Request, res: Response, next: NextFunction) {
    try {
      const projects = await enterpriseRepository.list('portfolio');
      const items: any[] = [];
      projects.forEach((p: any) => {
        const seen = new Set<string>();
        const structured = Array.isArray(p.mediaItems) ? p.mediaItems : [];
        structured.forEach((m: any) => {
          seen.add(m.url);
          items.push({
            ...m,
            portfolioId: p.id,
            portfolioTitle: p.title,
            portfolioCode: p.portfolioCode,
            isCover: p.coverImage === m.url || p.thumbnail === m.url,
          });
        });
        const gallery = Array.isArray(p.gallery) ? p.gallery : [];
        gallery.forEach((url: string, idx: number) => {
          if (!seen.has(url)) {
            seen.add(url);
            items.push({
              id: `gal-${p.id}-${idx}`,
              url,
              filename: url.split('/').pop() || 'image',
              mimeType: 'image/jpeg',
              category: p.coverImage === url ? 'cover' : 'gallery',
              caption: `${p.title} visual`,
              altText: p.title,
              portfolioId: p.id,
              portfolioTitle: p.title,
              portfolioCode: p.portfolioCode,
              isCover: p.coverImage === url || p.thumbnail === url,
            });
          }
        });
        if (p.thumbnail && !seen.has(p.thumbnail)) {
          items.push({
            id: `thumb-${p.id}`,
            url: p.thumbnail,
            filename: p.thumbnail.split('/').pop() || 'thumbnail',
            mimeType: 'image/jpeg',
            category: 'thumbnail',
            caption: `${p.title} Thumbnail`,
            altText: p.title,
            portfolioId: p.id,
            portfolioTitle: p.title,
            portfolioCode: p.portfolioCode,
            isCover: true,
          });
        }
      });
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  }

  // ================= CATEGORIES =================
  async getCategories(req: Request, res: Response, next: NextFunction) {
    try {
      let data = await enterpriseRepository.list('portfolio_categories');
      if (data.length === 0) {
        for (const seed of DEFAULT_PORTFOLIO_CATEGORIES) {
          await enterpriseRepository.insert('portfolio_categories', seed);
        }
        data = await enterpriseRepository.list('portfolio_categories');
      }
      data.sort((a: any, b: any) => Number(a.displayOrder || 99) - Number(b.displayOrder || 99));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const settings = await getOrgSettings(orgId);
      if (!checkPermission(settings, req.user?.role, 'manageCategories')) {
        return res.status(403).json({ success: false, message: 'Permission denied to manage categories.' });
      }
      const categories = await enterpriseRepository.list('portfolio_categories');
      const saved = await enterpriseRepository.insert('portfolio_categories', {
        categoryCode: req.body.categoryCode || `PTF-CAT-${String(categories.length + 1).padStart(2, '0')}`,
        name: String(req.body.name || '').trim(),
        icon: req.body.icon || 'FolderKanban',
        image: req.body.image || '',
        description: req.body.description || '',
        parentCategory: req.body.parentCategory || '',
        displayOrder: Number(req.body.displayOrder ?? categories.length + 1),
        status: req.body.status || 'Active',
        color: req.body.color || '#174C3C',
        seoTitle: req.body.seoTitle || '',
        seoDescription: req.body.seoDescription || '',
        organizationId: orgId,
      });

      await logPortfolioActivity({
        action: 'Category Created',
        actor: req.user?.role || 'Admin',
        projectTitle: saved.name,
        details: `Created category ${saved.name} (${saved.categoryCode})`,
        organizationId: orgId,
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  async updateCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio_categories', id);
      const updated = await enterpriseRepository.update('portfolio_categories', id, req.body);

      // Rename projects cleanly if category name changed
      if (existing && req.body.name && req.body.name !== existing.name) {
        const projects = await enterpriseRepository.list('portfolio');
        for (const p of projects) {
          if (p.category === existing.name) {
            await enterpriseRepository.update('portfolio', p.id, { category: req.body.name });
          }
        }
      }

      await logPortfolioActivity({
        action: 'Category Updated',
        actor: req.user?.role || 'Admin',
        projectTitle: updated?.name || existing?.name,
        details: `Updated category configuration`,
        organizationId: req.user?.organizationId || 'default_org',
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async deleteCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const reassignTo = String(req.query.reassignTo || '').trim();
      const existing = await enterpriseRepository.getById('portfolio_categories', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Category not found' });

      const projects = await enterpriseRepository.list('portfolio');
      const linked = projects.filter((p: any) => p.category === existing.name);

      if (linked.length > 0 && !reassignTo) {
        return res.status(409).json({
          success: false,
          message: `Cannot delete "${existing.name}" because ${linked.length} portfolio project(s) belong to it. Please reassign them first.`,
          linkedCount: linked.length,
        });
      }

      if (linked.length > 0 && reassignTo) {
        for (const p of linked) {
          await enterpriseRepository.update('portfolio', p.id, { category: reassignTo });
        }
      }

      await enterpriseRepository.remove('portfolio_categories', id);
      res.json({ success: true, message: `Category "${existing.name}" removed cleanly.` });
    } catch (err) {
      next(err);
    }
  }

  async reorderCategories(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { orderedIds } = req.body || {};
      if (Array.isArray(orderedIds)) {
        for (let i = 0; i < orderedIds.length; i++) {
          await enterpriseRepository.update('portfolio_categories', String(orderedIds[i]), { displayOrder: i + 1 });
        }
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  // ================= CASE STUDIES =================
  async getCaseStudies(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio_case_studies');
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createCaseStudy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const caseStudyCode = req.body.caseStudyCode || `CS-${Math.floor(1000 + Math.random() * 9000)}`;
      const status = req.body.status || 'Draft';
      const saved = await enterpriseRepository.insert('portfolio_case_studies', {
        ...req.body,
        caseStudyCode,
        slug: slugify(req.body.title || caseStudyCode),
        status,
        publishedAt: status === 'Published' ? new Date().toISOString() : undefined,
        createdBy: req.user?.role || 'Admin',
        organizationId: req.user?.organizationId || 'default_org',
      });

      await logPortfolioActivity({
        action: 'Case Study Created',
        actor: req.user?.role || 'Admin',
        portfolioId: saved.relatedPortfolioId,
        projectTitle: saved.title,
        newStatus: saved.status,
        details: `${caseStudyCode} created`,
        notify: true,
        notifyCategory: 'Case Study Created',
        organizationId: req.user?.organizationId || 'default_org',
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  async updateCaseStudy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const patch = { ...req.body };
      if (patch.status === 'Published' && !patch.publishedAt) patch.publishedAt = new Date().toISOString();
      const updated = await enterpriseRepository.update('portfolio_case_studies', id, patch);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async deleteCaseStudy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('portfolio_case_studies', String(req.params.id));
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  // ================= AI PORTFOLIO ASSISTANT =================
  async aiPortfolioAssist(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const {
        mode = 'full',
        portfolioId,
        title,
        clientName,
        showClientName,
        category,
        technologies,
        problemStatement,
        solution,
        deliverables,
        outcomes,
        customPrompt,
      } = req.body || {};

      let projectRecord: any = null;
      if (portfolioId) {
        projectRecord = await enterpriseRepository.getById('portfolio', String(portfolioId));
      }

      const actualTitle = String(title || projectRecord?.title || '').trim();
      const actualClient =
        (projectRecord ? (projectRecord.showClientName !== false ? projectRecord.clientName : 'Confidential Client') : showClientName === false ? 'Confidential Client' : clientName) || '';
      const actualTechs: string[] = Array.isArray(technologies) && technologies.length > 0
        ? technologies
        : Array.isArray(projectRecord?.technologies)
          ? projectRecord.technologies
          : [];
      const actualProblem = String(problemStatement || projectRecord?.challenges || projectRecord?.problemStatement || '').trim();
      const actualSolution = String(solution || projectRecord?.solutionsProvided || projectRecord?.solution || '').trim();
      const actualDeliverables: string[] = Array.isArray(deliverables) && deliverables.length > 0
        ? deliverables
        : Array.isArray(projectRecord?.deliverables)
          ? projectRecord.deliverables
          : [];
      const actualOutcomes = String(outcomes || projectRecord?.outcomes || projectRecord?.businessImpact || projectRecord?.measurableResults || '').trim();

      // Track genuinely missing data instead of inventing statistics!
      const missingInformation: string[] = [];
      if (!actualTitle) missingInformation.push('Project Title');
      if (actualTechs.length === 0) missingInformation.push('Confirmed Technology Stack');
      if (!actualProblem) missingInformation.push('Client Business Problem / Challenges');
      if (!actualSolution) missingInformation.push('Solution Provided');
      if (!actualOutcomes) missingInformation.push('Verified Measurable Results / Outcomes');

      const inferredCategory =
        category ||
        projectRecord?.category ||
        (/ai|ml|llm|bot|neural|vision/i.test(`${actualTitle} ${actualTechs.join(' ')}`)
          ? 'AI & Machine Learning'
          : /ecommerce|e-commerce|shop|store|checkout|stripe/i.test(`${actualTitle} ${actualProblem}`)
            ? 'E-Commerce Development'
            : /mobile|flutter|ios|android|react native/i.test(`${actualTitle} ${actualTechs.join(' ')}`)
              ? 'Mobile Applications'
              : /iot|sensor|hardware|telemetry/i.test(`${actualTitle} ${actualTechs.join(' ')}`)
                ? 'IoT Solutions'
                : /crm|bms|erp|invoice|pipeline/i.test(`${actualTitle} ${actualProblem}`)
                  ? 'CRM & ERP Solutions'
                  : /health|clinic|patient|medical/i.test(`${actualTitle} ${actualProblem}`)
                    ? 'Healthcare Solutions'
                    : /edu|lms|school|student/i.test(`${actualTitle} ${actualProblem}`)
                      ? 'Educational Solutions'
                      : /figma|ui|ux|design/i.test(`${actualTitle} ${actualTechs.join(' ')}`)
                        ? 'UI/UX Design'
                        : 'Web Applications');

      const techClause = actualTechs.length > 0 ? actualTechs.join(', ') : 'to be confirmed in technology stack';
      const clientClause = actualClient ? ` for ${actualClient}` : '';
      const delivBullets = actualDeliverables.length > 0
        ? actualDeliverables.map((d) => `• ${d}`).join('\n')
        : '• [Pending verified deliverables list from project team]';

      const shortDescription = actualTitle
        ? `${actualTitle}${clientClause} — a ${inferredCategory} engagement engineered by SR WEBWORKS${actualTechs.length ? ` using ${techClause}` : ''}.`
        : 'Please provide a project title and brief so we can draft an accurate project summary.';

      const detailedDescription = [
        shortDescription,
        actualProblem ? `Challenge Addressed: ${actualProblem}` : '',
        actualSolution ? `Delivered Solution: ${actualSolution}` : '',
        actualOutcomes ? `Verified Outcome: ${actualOutcomes}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const caseStudyDraft = [
        `CASE STUDY DRAFT (REQUIRES HUMAN REVIEW BEFORE PUBLISHING)`,
        `Title: ${actualTitle || '[Project Title Needed]'}`,
        `Category: ${inferredCategory}`,
        actualClient ? `Client: ${actualClient}` : `Client: [Confirm client permission or Confidential Client]`,
        ``,
        `1. Business Problem`,
        actualProblem || '[Missing: Add verified client challenge before publishing]',
        ``,
        `2. Solution Delivered`,
        actualSolution || `Engineered within ${inferredCategory}${actualTechs.length ? ` utilizing ${techClause}` : ''}. [Expand technical architecture details]`,
        ``,
        `3. Final Deliverables`,
        delivBullets,
        ``,
        `4. Verified Results & Impact`,
        actualOutcomes || '[Missing: Add verified business outcomes only — never fabricate percentages or KPIs]',
      ].join('\n');

      const highlights = [
        actualTechs.length > 0 ? `Built with verified stack: ${techClause}` : null,
        actualDeliverables[0] ? `Delivered: ${actualDeliverables[0]}` : null,
        actualSolution ? `Core Capability: ${actualSolution.slice(0, 110)}` : null,
        actualOutcomes ? `Impact: ${actualOutcomes}` : null,
      ].filter(Boolean) as string[];

      const seoTitle = actualTitle
        ? `${actualTitle} | ${inferredCategory} Showcase – SR WEBWORKS`
        : `Portfolio Project Showcase | SR WEBWORKS`;
      const seoDescription = shortDescription.slice(0, 158);
      const seoKeywords = Array.from(
        new Set(['SR WEBWORKS', inferredCategory, ...actualTechs].filter(Boolean))
      );

      // Optional OpenAI synthesis when configured cleanly on backend
      let aiAssistantMessage = '';
      const apiKey = process.env.OPENAI_API_KEY;
      if (apiKey && apiKey !== 'missing-key' && customPrompt) {
        try {
          const OpenAIClass = require('openai').default || require('openai');
          const openai = new OpenAIClass({ apiKey });
          const completion = await openai.chat.completions.create({
            model: 'gpt-4o-mini',
            temperature: 0.3,
            messages: [
              {
                role: 'system',
                content:
                  'You are the SR WEBWORKS Enterprise BMS Portfolio Assistant. Draft accurate, client-ready portfolio copy strictly using ONLY the verified facts provided. NEVER invent clients, technologies, awards, or numerical performance statistics. Always flag missing info cleanly and mark drafts as pending human review.',
              },
              {
                role: 'user',
                content: `Mode: ${mode}\nRequest: ${customPrompt}\nVerified Record:\nTitle: ${actualTitle}\nClient: ${actualClient}\nCategory: ${inferredCategory}\nTechnologies: ${techClause}\nProblem: ${actualProblem}\nSolution: ${actualSolution}\nDeliverables: ${actualDeliverables.join(', ')}\nOutcomes: ${actualOutcomes}\nMissing Data: ${missingInformation.join(', ') || 'None'}`,
              },
            ],
          });
          aiAssistantMessage = completion.choices?.[0]?.message?.content?.trim() || '';
        } catch {
          aiAssistantMessage = '';
        }
      }

      if (!aiAssistantMessage) {
        if (mode === 'seo') {
          aiAssistantMessage = `DRAFT SEO PACKAGE (Human Review Required)\n• SEO Title: ${seoTitle}\n• Slug: ${slugify(actualTitle || 'project')}\n• Meta Description: ${seoDescription}\n• Keywords: ${seoKeywords.join(', ')}`;
        } else if (mode === 'case_study') {
          aiAssistantMessage = caseStudyDraft;
        } else if (mode === 'category') {
          aiAssistantMessage = `Recommended Portfolio Category: ${inferredCategory}\nReason: Derived from project title and confirmed stack (${techClause}).`;
        } else if (mode === 'summary' || mode === 'client_friendly') {
          aiAssistantMessage = `CLIENT-FRIENDLY OVERVIEW DRAFT:\n${shortDescription}\n\n${actualSolution || 'Add solution details to enrich visitor explanation.'}`;
        } else if (mode === 'highlights') {
          aiAssistantMessage = highlights.length
            ? `VERIFIED PROJECT HIGHLIGHTS:\n${highlights.map((h) => `• ${h}`).join('\n')}`
            : 'Insufficient verified features/outcomes provided to extract highlights. Please fill Challenges, Solution, and Deliverables.';
        } else {
          aiAssistantMessage = `PORTFOLIO CONTENT DRAFT (Zero-Fabrication Mode):\n\nShort Description:\n${shortDescription}\n\nDetailed Overview:\n${detailedDescription}`;
        }
      }

      res.json({
        success: true,
        data: {
          isDraft: true,
          requiresReview: true,
          missingInformation,
          category: inferredCategory,
          slug: slugify(actualTitle || 'portfolio-project'),
          shortDescription,
          description: detailedDescription,
          solution: actualSolution || shortDescription,
          caseStudy: caseStudyDraft,
          highlights,
          suggestedTechnologies: actualTechs,
          seoTitle,
          seoDescription,
          seoKeywords,
          assistantReply: aiAssistantMessage,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async getAiConversations(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio_ai_conversations');
      res.json({ success: true, data: data.slice(0, 20) });
    } catch (err) {
      next(err);
    }
  }

  async saveAiConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const saved = await enterpriseRepository.insert('portfolio_ai_conversations', {
        title: req.body?.title || 'AI Portfolio Draft Session',
        portfolioId: req.body?.portfolioId || '',
        messages: Array.isArray(req.body?.messages) ? req.body.messages : [],
        actor: req.user?.role || 'Admin',
        organizationId: req.user?.organizationId || 'default_org',
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }

  // ================= ANALYTICS, NOTIFICATIONS, ACTIVITY & SETTINGS =================
  async getAnalytics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const range = String(req.query.range || 'all');
      const customFrom = req.query.from ? String(req.query.from) : undefined;
      const customTo = req.query.to ? String(req.query.to) : undefined;
      const { fromMs, toMs } = resolveDateCutoff(range, customFrom, customTo);

      const [projects, categories, events, leads] = await Promise.all([
        enterpriseRepository.list('portfolio'),
        enterpriseRepository.list('portfolio_categories'),
        enterpriseRepository.list('portfolio_analytics'),
        crmRepository.getLeads(req.user?.organizationId || 'default_org'),
      ]);

      const inRange = (iso?: string) => {
        if (range === 'all' || !iso) return true;
        const ms = new Date(iso).getTime();
        return Number.isFinite(ms) ? ms >= fromMs && ms <= toMs : true;
      };

      const filteredEvents = events.filter((e: any) => inRange(e.createdAt));
      const externalEvents = filteredEvents.filter((e: any) => e.visitorType !== 'internal_preview');
      const internalEvents = filteredEvents.filter((e: any) => e.visitorType === 'internal_preview');
      const portfolioLeads = leads.filter(
        (l: any) => l.source === 'Public Portfolio' && inRange(l.createdAt)
      );

      const catCounts: Record<string, number> = {};
      const techCounts: Record<string, number> = {};
      const growthMap: Record<string, number> = {};

      projects.forEach((p: any) => {
        const c = p.category || 'Uncategorized';
        catCounts[c] = (catCounts[c] || 0) + 1;
        (Array.isArray(p.technologies) ? p.technologies : []).forEach((t: string) => {
          techCounts[t] = (techCounts[t] || 0) + 1;
        });
        const month = String(p.createdAt || new Date().toISOString()).slice(0, 7);
        growthMap[month] = (growthMap[month] || 0) + 1;
      });

      const published = projects.filter((p: any) => p.status === 'Published');
      const featured = projects.filter((p: any) => p.featured);

      const totalPublicViews = projects.reduce((s: number, p: any) => s + Number(p.publicViewsCount || 0), 0);
      const totalInternalViews = projects.reduce((s: number, p: any) => s + Number(p.internalViewsCount || 0), 0);
      const totalDemoClicks = projects.reduce((s: number, p: any) => s + Number(p.demoClicksCount || 0), 0);
      const totalEnquiries = Math.max(
        portfolioLeads.length,
        projects.reduce((s: number, p: any) => s + Number(p.enquiriesCount || 0), 0)
      );

      const mostViewed = [...projects]
        .sort((a: any, b: any) => Number(b.publicViewsCount || 0) - Number(a.publicViewsCount || 0))
        .slice(0, 6)
        .map((p: any) => ({
          id: p.id,
          title: p.title,
          category: p.category,
          publicViews: Number(p.publicViewsCount || 0),
          internalPreviews: Number(p.internalViewsCount || 0),
          demoClicks: Number(p.demoClicksCount || 0),
          enquiries: Number(p.enquiriesCount || 0),
          featured: Boolean(p.featured),
        }));

      const categoryDistribution = Object.entries(catCounts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);

      const techDistribution = Object.entries(techCounts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 12);

      const portfolioGrowth = Object.entries(growthMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, count]) => ({ month, count }));

      res.json({
        success: true,
        data: {
          trackingConfigured: true,
          kpis: {
            totalProjects: projects.length,
            publishedProjects: published.length,
            draftProjects: projects.filter((p: any) => p.status === 'Draft').length,
            featuredProjects: featured.length,
            archivedProjects: projects.filter((p: any) => p.status === 'Archived').length,
            totalCategories: categories.length,
            totalPublicViews,
            totalInternalViews,
            featuredViews: featured.reduce((s: number, p: any) => s + Number(p.publicViewsCount || 0), 0),
            totalDemoClicks,
            totalEnquiries,
            avgViewsPerPublished: published.length ? Math.round(totalPublicViews / published.length) : 0,
            periodExternalEvents: externalEvents.length,
            periodInternalPreviews: internalEvents.length,
          },
          categoryDistribution,
          techDistribution,
          portfolioGrowth,
          mostViewed,
          featuredPerformance: featured.map((p: any) => ({
            title: p.title,
            publicViews: Number(p.publicViewsCount || 0),
            demoClicks: Number(p.demoClicksCount || 0),
            enquiries: Number(p.enquiriesCount || 0),
          })),
          recentEnquiries: portfolioLeads.slice(0, 15),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async getActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio_activity_logs');
      res.json({ success: true, data: data.slice(0, 60) });
    } catch (err) {
      next(err);
    }
  }

  async getNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio_notifications');
      res.json({ success: true, data: data.filter((n: any) => !n.dismissed).slice(0, 50) });
    } catch (err) {
      next(err);
    }
  }

  async updateNotification(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      if (id === 'read-all') {
        const list = await enterpriseRepository.list('portfolio_notifications');
        for (const n of list) {
          if (!n.read) await enterpriseRepository.update('portfolio_notifications', n.id, { read: true });
        }
        return res.json({ success: true });
      }
      const updated = await enterpriseRepository.update('portfolio_notifications', id, req.body);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async getSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const settings = await getOrgSettings(req.user?.organizationId || 'default_org');
      res.json({ success: true, data: settings });
    } catch (err) {
      next(err);
    }
  }

  async updateSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const existing = await getOrgSettings(orgId);
      if (!checkPermission(existing, req.user?.role, 'manageSettings')) {
        return res.status(403).json({ success: false, message: 'Only authorized Administrators can modify Portfolio Settings.' });
      }
      const updated = await enterpriseRepository.update('portfolio_settings', existing.id, req.body);
      await logPortfolioActivity({
        action: 'Portfolio Settings Updated',
        actor: req.user?.role || 'Admin',
        details: 'Updated portfolio governance, SEO, media & publishing settings',
        organizationId: orgId,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  // ================= BMS CROSS-MODULE INTEGRATIONS =================
  async createPrepTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio', id);
      if (!existing) return res.status(404).json({ success: false, message: 'Portfolio entry not found' });

      const { title, description, assignee, dueDate, priority } = req.body || {};
      const task = await workRepository.createTask({
        title: title || `Portfolio Preparation: ${existing.title}`,
        description:
          description ||
          `Prepare visuals, verify client publishing permissions, and finalize case study for ${existing.portfolioCode} (${existing.title}).`,
        status: 'To Do',
        priority: priority || 'Medium',
        assignee: assignee || 'Sathishkumar A',
        dueDate: dueDate || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        projectName: existing.title,
        tags: ['Portfolio', existing.portfolioCode],
      });

      await logPortfolioActivity({
        action: 'Preparation Task Created',
        actor: req.user?.role || 'Admin',
        portfolioId: id,
        projectTitle: existing.title,
        details: `Created task "${task.title}" assigned to ${task.assignee}`,
        organizationId: req.user?.organizationId || 'default_org',
      });

      res.status(201).json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  }

  async shareWithSalesEntity(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { targetType, targetId } = req.body || {};
      const portfolio = await enterpriseRepository.getById('portfolio', id);
      if (!portfolio) return res.status(404).json({ success: false, message: 'Portfolio entry not found' });

      const orgId = req.user?.organizationId || 'default_org';
      if (targetType === 'deal') {
        const deal = await enterpriseRepository.getById('deals', String(targetId));
        if (!deal) return res.status(404).json({ success: false, message: 'Deal not found' });
        const prevLinks = Array.isArray(deal.recommendedPortfolios) ? deal.recommendedPortfolios : [];
        const nextLinks = [
          ...prevLinks.filter((x: any) => x.id !== portfolio.id),
          { id: portfolio.id, code: portfolio.portfolioCode, title: portfolio.title, url: portfolio.projectUrl || '' },
        ];
        await enterpriseRepository.update('deals', deal.id, { recommendedPortfolios: nextLinks });
      } else if (targetType === 'lead') {
        const lead = await crmRepository.getLeadById(String(targetId), orgId);
        if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
        const noteAdd = `\n[Shared Portfolio Reference: ${portfolio.title} (${portfolio.portfolioCode})${portfolio.projectUrl ? ` - ${portfolio.projectUrl}` : ''}]`;
        await crmRepository.updateLead(lead.id, orgId, {
          notes: `${lead.notes || ''}${noteAdd}`.trim(),
        });
      }

      await logPortfolioActivity({
        action: 'Shared with Sales Team',
        actor: req.user?.role || 'Admin',
        portfolioId: id,
        projectTitle: portfolio.title,
        details: `Associated portfolio item with ${targetType} (${targetId})`,
        organizationId: orgId,
      });

      res.json({ success: true, message: `Portfolio showcase linked to ${targetType}.` });
    } catch (err) {
      next(err);
    }
  }
}

export const portfolioController = new PortfolioController();
