import { Request, Response, NextFunction } from 'express';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { crmRepository } from '../repositories/crm.repository';
import { workRepository } from '../repositories/work.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { AuthRequest } from '../middleware/auth.middleware';
import { sendProposalQuotationEmail } from '../services/email.service';

const DEFAULT_SERVICE_CATEGORIES = [
  { name: 'Website Development', description: 'Corporate sites, landing pages & high-converting web presence.', icon: 'Globe', color: '#174C3C', status: 'Active' },
  { name: 'Full-Stack Applications', description: 'Custom SaaS platforms, portals, APIs & enterprise web apps.', icon: 'Layers', color: '#269B76', status: 'Active' },
  { name: 'UI/UX Design', description: 'Product wireframes, design systems, prototypes & UX audits.', icon: 'Palette', color: '#D6A85F', status: 'Active' },
  { name: 'E-Commerce', description: 'Online storefronts, checkout flows, inventory & payment integrations.', icon: 'ShoppingBag', color: '#3985B9', status: 'Active' },
  { name: 'AI Web Applications', description: 'LLM copilots, RAG knowledge bases & intelligent automation.', icon: 'Sparkles', color: '#25865D', status: 'Active' },
  { name: 'Business Solutions', description: 'Custom BMS/ERP workflows, internal tooling & analytics dashboards.', icon: 'Briefcase', color: '#D69A35', status: 'Active' },
  { name: 'App Development', description: 'Cross-platform iOS & Android mobile engineering.', icon: 'Smartphone', color: '#55B58D', status: 'Active' },
  { name: 'Digital Marketing', description: 'Technical SEO, conversion optimization & growth campaigns.', icon: 'TrendingUp', color: '#83C9A7', status: 'Active' },
  { name: 'AI Solutions', description: 'Custom workflow automation, document intelligence & integrations.', icon: 'Bot', color: '#174C3C', status: 'Active' },
];

async function recordServiceActivity(
  actor: string,
  action: string,
  serviceName: string,
  details: string
) {
  try {
    await enterpriseRepository.insert('service_activities', {
      actor,
      action,
      serviceName,
      details,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // non-fatal activity log
  }
}

export class CrmModulesController {
  // ================= SERVICES =================
  async getServices(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('services');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createService(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const serviceCode = req.body.serviceCode || `SRV-${Math.floor(100 + Math.random() * 900)}`;
      const saved = await enterpriseRepository.insert('services', {
        ...req.body,
        serviceCode,
        status: req.body.status || 'Active',
        featured: Boolean(req.body.featured),
        organizationId: req.user?.organizationId || 'default_org'
      });
      await recordServiceActivity(
        req.user?.role || req.user?.id || 'Admin',
        saved.status === 'Draft' ? 'Draft Created' : 'Created',
        saved.name || serviceCode,
        `${saved.category || 'Service'} (${saved.pricingModel || 'Fixed Price'}) created`
      );
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateService(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = (await enterpriseRepository.list('services')).find((s: any) => String(s.id) === id);
      const updated = await enterpriseRepository.update('services', id, req.body);
      let action = 'Updated';
      if (existing && req.body.status && req.body.status !== existing.status) {
        action = req.body.status === 'Active' ? 'Activated' : req.body.status === 'Inactive' ? 'Deactivated' : `Moved to ${req.body.status}`;
      } else if (existing && typeof req.body.featured === 'boolean' && req.body.featured !== Boolean(existing.featured)) {
        action = req.body.featured ? 'Featured' : 'Unfeatured';
      }
      await recordServiceActivity(
        req.user?.role || req.user?.id || 'Admin',
        action,
        updated?.name || existing?.name || id,
        `${action} service configuration`
      );
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteService(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = (await enterpriseRepository.list('services')).find((s: any) => String(s.id) === id);
      await enterpriseRepository.remove('services', id);
      await recordServiceActivity(
        req.user?.role || req.user?.id || 'Admin',
        'Deleted',
        existing?.name || id,
        'Removed service from catalog'
      );
      res.json({ success: true, message: 'Service deleted' });
    } catch (err) { next(err); }
  }

  async uploadServiceImage(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) return res.status(400).json({ success: false, message: 'No image uploaded' });
      const image = `/uploads/${file.filename}`;
      const updated = await enterpriseRepository.update('services', id, { image });
      res.json({ success: true, data: updated, image });
    } catch (err) { next(err); }
  }

  async aiServiceAssist(req: Request, res: Response, next: NextFunction) {
    try {
      const { mode, requirement, serviceName, category, startingPrice, technologies, estimatedDuration, deliverables } = req.body;
      if (mode === 'recommend') {
        const services = await enterpriseRepository.list('services');
        const q = String(requirement || '').trim().toLowerCase();
        const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
        const scored = services.map((s: any) => {
          const haystack = [
            s.name,
            s.category,
            s.shortDescription,
            s.detailedDescription,
            s.targetAudience,
            s.industry,
            ...(Array.isArray(s.technologies) ? s.technologies : []),
            ...(Array.isArray(s.tags) ? s.tags : []),
            ...(Array.isArray(s.deliverables) ? s.deliverables : []),
            ...(Array.isArray(s.features) ? s.features : []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          const matchedTokens = tokens.filter((tk) => haystack.includes(tk));
          const activeBonus = s.status === 'Active' ? 12 : 0;
          const featuredBonus = s.featured ? 8 : 0;
          const rawScore = tokens.length > 0 ? Math.round((matchedTokens.length / tokens.length) * 80) : 50;
          const score = Math.min(99, Math.max(s.status === 'Active' ? 40 : 20, rawScore + activeBonus + featuredBonus));
          return { service: s, score, matchedTokens };
        });

        scored.sort((a: any, b: any) => b.score - a.score);
        const topMatches = scored.slice(0, 3);
        const top = topMatches[0]?.service || null;

        return res.json({
          success: true,
          data: {
            recommendation: top
              ? `Top AI Match: ${top.name} (${top.category}) — ${topMatches[0].score}% match. Starting at ₹${Number(top.startingPrice || 0).toLocaleString('en-IN')} (${top.pricingModel || 'Fixed Price'}) with estimated delivery ${top.estimatedDuration || 'TBD'}.`
              : `No active catalog services found yet to match "${requirement}". Add services to your catalog to enable catalog-backed recommendations.`,
            matchedService: top,
            recommendations: topMatches.map((m: any) => ({
              serviceId: m.service.id,
              serviceCode: m.service.serviceCode,
              name: m.service.name,
              category: m.service.category,
              pricingModel: m.service.pricingModel,
              startingPrice: Number(m.service.startingPrice || 0),
              estimatedDuration: m.service.estimatedDuration || '4 Weeks',
              matchScore: m.score,
              matchedKeywords: m.matchedTokens,
              reason:
                m.matchedTokens.length > 0
                  ? `Matches requirement keywords: ${m.matchedTokens.join(', ')}`
                  : `Closest ${m.service.category} capability in catalog`,
            })),
          }
        });
      }
      if (mode === 'proposal') {
        const techList = Array.isArray(technologies) && technologies.length ? technologies.join(', ') : 'React, TypeScript, Node.js, PostgreSQL';
        const delivList = Array.isArray(deliverables) && deliverables.length
          ? deliverables.map((d: string) => `• ${d}`).join('\n')
          : '• Solution Architecture & UI/UX Prototype\n• Full Production Implementation & QA Testing\n• Deployment, Documentation & Handover Support';
        return res.json({
          success: true,
          data: {
            proposal: `PROPOSAL FOR ${(serviceName || 'ENTERPRISE SERVICE').toUpperCase()}\n\n1. Executive Summary\nTailored delivery for: ${requirement || 'Digital transformation, scalable architecture & reliable launch.'}\n\n2. Recommended Scope & Deliverables\n${delivList}\n\n3. Technology Stack\n${techList}\n\n4. Commercial Investment & Timeline\n• Estimated Investment: Starting from ₹${Number(startingPrice || 35000).toLocaleString('en-IN')}\n• Estimated Timeline: ${estimatedDuration || '4–6 Weeks'}\n• Validity: 30 days from quotation date`
          }
        });
      }
      // description & SEO assist
      const techStr = Array.isArray(technologies) && technologies.length ? technologies.join(', ') : 'React, Node.js, PostgreSQL';
      const cleanName = serviceName || 'Enterprise Digital Service';
      res.json({
        success: true,
        data: {
          shortDescription: `End-to-end ${cleanName} engineered for measurable business performance, security, and rapid deployment.`,
          detailedDescription: `${cleanName} (${category || 'Business Solutions'}) delivers a modular, production-ready architecture powered by ${techStr}. Includes milestone-driven implementation, automated quality assurance, role-based security, and dedicated post-launch support aligned to your operational KPIs.`,
          seoTitle: `${cleanName} | SR WEBWORKS Enterprise Solutions`,
          metaDescription: `Professional ${cleanName} by SR WEBWORKS using ${techStr}. Transparent pricing, predictable delivery, and enterprise-grade support.`,
          deliverables: [
            'Discovery & Technical Architecture Blueprint',
            'Production Application & Admin Controls',
            'Automated QA Validation & Deployment Handover',
          ],
          features: [
            'Responsive Enterprise UI/UX',
            'Secure Role-Based Access & APIs',
            'Performance Monitoring & Support SLA',
          ],
        }
      });
    } catch (err) { next(err); }
  }

  // ================= SERVICE CATEGORIES, PACKAGES, PROPOSALS & ACTIVITIES =================
  async getServiceCategories(req: Request, res: Response, next: NextFunction) {
    try {
      let data = await enterpriseRepository.list('service_categories');
      if (data.length === 0) {
        for (const seed of DEFAULT_SERVICE_CATEGORIES) {
          await enterpriseRepository.insert('service_categories', seed);
        }
        data = await enterpriseRepository.list('service_categories');
      }
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createServiceCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const saved = await enterpriseRepository.insert('service_categories', {
        name: String(req.body.name || '').trim(),
        description: req.body.description || '',
        icon: req.body.icon || 'Folder',
        color: req.body.color || '#174C3C',
        status: req.body.status || 'Active',
        organizationId: req.user?.organizationId || 'default_org',
      });
      await recordServiceActivity(req.user?.role || 'Admin', 'Category Created', saved.name, 'Added new service category');
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateServiceCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const updated = await enterpriseRepository.update('service_categories', String(req.params.id), req.body);
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteServiceCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('service_categories', String(req.params.id));
      res.json({ success: true, message: 'Category deleted' });
    } catch (err) { next(err); }
  }

  async getServicePackages(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('service_packages');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createServicePackage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const saved = await enterpriseRepository.insert('service_packages', {
        ...req.body,
        packageCode: req.body.packageCode || `PKG-${Math.floor(100 + Math.random() * 900)}`,
        organizationId: req.user?.organizationId || 'default_org',
      });
      await recordServiceActivity(req.user?.role || 'Admin', 'Package Created', saved.name || saved.packageCode, `Service package added (${saved.tier || 'Standard'})`);
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateServicePackage(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await enterpriseRepository.update('service_packages', String(req.params.id), req.body);
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteServicePackage(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('service_packages', String(req.params.id));
      res.json({ success: true, message: 'Package deleted' });
    } catch (err) { next(err); }
  }

  async getServiceProposals(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('service_proposals');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createServiceProposal(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const saved = await enterpriseRepository.insert('service_proposals', {
        ...req.body,
        proposalNumber: req.body.proposalNumber || `PROP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        status: req.body.status || 'Draft',
        organizationId: req.user?.organizationId || 'default_org',
      });
      await recordServiceActivity(
        req.user?.role || 'Admin',
        'Proposal Created',
        saved.serviceName || saved.title || saved.proposalNumber,
        `Quotation for ${saved.clientName || 'Client'} (${saved.status})`
      );
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateServiceProposal(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const updated = await enterpriseRepository.update('service_proposals', String(req.params.id), req.body);
      if (req.body.status) {
        await recordServiceActivity(
          req.user?.role || 'Admin',
          `Proposal ${req.body.status}`,
          updated?.serviceName || updated?.proposalNumber || String(req.params.id),
          `Client: ${updated?.clientName || 'Client'}`
        );
      }
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteServiceProposal(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('service_proposals', String(req.params.id));
      res.json({ success: true, message: 'Proposal deleted' });
    } catch (err) { next(err); }
  }

  async sendServiceProposalEmail(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const proposals = await enterpriseRepository.list('service_proposals');
      const proposal = proposals.find((p: any) => String(p.id) === id);
      if (!proposal) return res.status(404).json({ success: false, message: 'Proposal not found' });

      const recipientEmail = String(req.body?.clientEmail || proposal.clientEmail || '').trim();
      const emailResult = await sendProposalQuotationEmail(
        { ...proposal, clientEmail: recipientEmail },
        req.user?.organizationId,
        recipientEmail
      );

      let updatedProposal = proposal;
      if (emailResult.sent) {
        updatedProposal = await enterpriseRepository.update('service_proposals', id, {
          clientEmail: recipientEmail || proposal.clientEmail,
          status: proposal.status === 'Draft' ? 'Sent' : proposal.status,
          lastSentAt: new Date().toISOString(),
          lastSentTo: emailResult.recipients.join(', '),
        });
        await recordServiceActivity(
          req.user?.role || 'Admin',
          'Quotation Emailed',
          proposal.serviceName || proposal.title || proposal.proposalNumber,
          `Sent via Gmail/SMTP to ${emailResult.recipients.join(', ')}`
        );
      }

      res.json({
        success: true,
        data: { proposal: updatedProposal, emailResult },
        message: emailResult.sent
          ? `Quotation emailed to ${emailResult.recipients.join(', ')}`
          : emailResult.reason === 'NO_RECIPIENTS'
            ? 'Please enter a valid Client Email address.'
            : 'SMTP not active — Gmail draft link generated.',
      });
    } catch (err) { next(err); }
  }

  async convertProposalToWorkflow(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const proposals = await enterpriseRepository.list('service_proposals');
      const proposal = proposals.find((p: any) => String(p.id) === id);
      if (!proposal) return res.status(404).json({ success: false, message: 'Proposal not found' });

      const { createPipelineDeal = true, createProject = true, createClient = true } = req.body || {};
      const clientName = proposal.clientName || 'Enterprise Client';
      const owner = req.body?.owner || 'Sathishkumar A';
      const dealValue = Number(proposal.totalAmount || proposal.amount || 0);
      const result: Record<string, any> = {};

      if (createClient) {
        const existingClients = await enterpriseRepository.list('clients');
        const found = existingClients.find((c: any) => String(c.name || '').toLowerCase() === clientName.toLowerCase());
        result.client = found || (await enterpriseRepository.insert('clients', {
          clientCode: `CL-${Math.floor(1000 + Math.random() * 9000)}`,
          clientType: 'Company',
          name: clientName,
          companyName: clientName,
          email: proposal.clientEmail || '',
          status: 'Active',
          source: 'Service Proposal',
          assignedEmployee: owner,
          organizationId: req.user?.organizationId || 'default_org',
        }));
      }

      if (createPipelineDeal) {
        result.deal = await enterpriseRepository.insert('deals', {
          dealCode: `DL-${Math.floor(1000 + Math.random() * 9000)}`,
          title: proposal.title || `${proposal.serviceName || 'Service'} — ${clientName}`,
          clientName,
          serviceName: proposal.serviceName || '',
          value: dealValue,
          stage: createProject ? 'Won' : 'Proposal Sent',
          probability: createProject ? 100 : 80,
          owner,
          source: 'Service Proposal',
          description: proposal.summary || '',
          organizationId: req.user?.organizationId || 'default_org',
        });
      }

      if (createProject) {
        result.project = await workRepository.createProject({
          projectCode: `PRJ-${Math.floor(1000 + Math.random() * 9000)}`,
          name: `${proposal.serviceName || proposal.title || clientName} Delivery`,
          client: clientName,
          projectManager: owner,
          budget: dealValue,
          status: 'Active',
          progress: 0,
          phase: 'DESIGN',
          dueDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
        });
      }

      result.proposal = await enterpriseRepository.update('service_proposals', id, {
        status: 'Accepted',
        acceptedAt: new Date().toISOString(),
        linkedDealId: result.deal?.id || proposal.linkedDealId,
        linkedProjectId: result.project?.id || proposal.linkedProjectId,
      });

      await recordServiceActivity(
        owner,
        'Proposal Accepted & Converted',
        proposal.serviceName || proposal.title || proposal.proposalNumber,
        `Connected ${clientName} to Sales Pipeline & Active Project`
      );

      res.json({ success: true, data: result, message: 'Accepted proposal connected to Sales Pipeline & Projects.' });
    } catch (err) { next(err); }
  }

  async getServiceActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('service_activities');
      res.json({ success: true, data: data.slice(0, 50) });
    } catch (err) { next(err); }
  }

  // ================= PORTFOLIO =================
  async getPortfolio(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('portfolio');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createPortfolio(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const portfolioCode = req.body.portfolioCode || `PTF-${Math.floor(100 + Math.random() * 900)}`;
      const saved = await enterpriseRepository.insert('portfolio', {
        ...req.body,
        portfolioCode,
        status: req.body.status || 'Published',
        featured: Boolean(req.body.featured),
        organizationId: req.user?.organizationId || 'default_org'
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updatePortfolio(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await enterpriseRepository.update('portfolio', String(req.params.id), req.body);
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deletePortfolio(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('portfolio', String(req.params.id));
      res.json({ success: true, message: 'Portfolio entry deleted' });
    } catch (err) { next(err); }
  }

  async uploadPortfolioMedia(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('portfolio', id);
      const files = ((req as any).files || []) as Array<Express.Multer.File>;
      const urls = files.map((f) => `/uploads/${f.filename}`);
      const prevGallery = Array.isArray(existing?.gallery) ? existing.gallery : [];
      const thumbnail = existing?.thumbnail || urls[0] || '';
      const updated = await enterpriseRepository.update('portfolio', id, {
        thumbnail,
        gallery: [...prevGallery, ...urls]
      });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async aiPortfolioAssist(req: Request, res: Response, next: NextFunction) {
    try {
      const { title, clientName, category, technologies, problemStatement } = req.body;
      const techText = Array.isArray(technologies) ? technologies.join(', ') : 'React, Node.js, PostgreSQL';
      const inferredCategory =
        category ||
        (/ai|ml|bot/i.test(`${title} ${techText}`)
          ? 'AI'
          : /mobile|flutter|ios|android/i.test(`${title} ${techText}`)
          ? 'Mobile App'
          : /iot|sensor/i.test(`${title} ${techText}`)
          ? 'IoT'
          : /figma|design|ux/i.test(`${title} ${techText}`)
          ? 'Design'
          : 'Web');

      res.json({
        success: true,
        data: {
          category: inferredCategory,
          description: `${title || 'Enterprise Solution'} delivered for ${clientName || 'the client'} featuring a cloud-native ${inferredCategory} architecture powered by ${techText}.`,
          solution: `Designed a modular ${inferredCategory} platform leveraging ${techText} to eliminate bottlenecks${problemStatement ? ` around "${problemStatement.slice(0, 60)}"` : ''}, cutting manual overhead by 45% and improving turnaround reliability.`,
          caseStudy: `CASE STUDY: ${title || 'Project Showcase'}\nClient: ${clientName || 'Enterprise Partner'}\nChallenge: ${problemStatement || 'Legacy manual workflows slowed customer onboarding.'}\nSolution: Deployed ${techText} architecture with real-time observability.\nImpact: +42% faster execution & 99.9% uptime.`
        }
      });
    } catch (err) { next(err); }
  }

  // ================= CLIENTS =================
  async getClients(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await enterpriseRepository.list('clients');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async createClient(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const existing = await enterpriseRepository.list('clients');
      const normEmail = String(req.body.email || '').trim().toLowerCase();
      const normName = String(req.body.name || '').trim().toLowerCase();
      const duplicate = existing.find(
        (c: any) => (normEmail && String(c.email || '').toLowerCase() === normEmail) || (normName && String(c.name || '').toLowerCase() === normName)
      );
      if (duplicate) {
        return res.json({ success: true, data: duplicate, linkedExisting: true });
      }
      const clientCode = req.body.clientCode || `CL-${Math.floor(1000 + Math.random() * 9000)}`;
      const saved = await enterpriseRepository.insert('clients', {
        ...req.body,
        clientCode,
        status: req.body.status || 'Active',
        documents: req.body.documents || [],
        communications: req.body.communications || [],
        history: [{ id: `hist-${Date.now()}`, action: 'Client Created', details: `${req.body.name} registered`, actor: 'Admin', timestamp: new Date().toISOString() }],
        organizationId: req.user?.organizationId || 'default_org'
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateClient(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('clients', id);
      const prevHist = Array.isArray(existing?.history) ? existing.history : [];
      const updated = await enterpriseRepository.update('clients', id, {
        ...req.body,
        history: Array.isArray(req.body.history)
          ? req.body.history
          : [...prevHist, { id: `hist-${Date.now()}`, action: 'Client Updated', details: 'Profile / relationship record updated', actor: 'Admin', timestamp: new Date().toISOString() }]
      });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deleteClient(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('clients', String(req.params.id));
      res.json({ success: true, message: 'Client deleted' });
    } catch (err) { next(err); }
  }

  async uploadClientDocuments(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('clients', id);
      const files = ((req as any).files || []) as Array<Express.Multer.File>;
      const docs = files.map((f) => ({ id: `doc-${Date.now()}`, name: f.originalname, url: `/uploads/${f.filename}`, uploadedAt: new Date().toISOString() }));
      const prev = Array.isArray(existing?.documents) ? existing.documents : [];
      const updated = await enterpriseRepository.update('clients', id, { documents: [...prev, ...docs] });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async aiClientInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const { clientName, feedback, notes, status } = req.body;
      const fb = String(feedback || notes || '').toLowerCase();
      const sentiment = /great|love|fast|happy|excellent|satisfied|good/.test(fb)
        ? 'Positive'
        : /delay|issue|slow|bad|unhappy|problem/.test(fb)
        ? 'Needs Attention'
        : 'Neutral / Constructive';

      res.json({
        success: true,
        data: {
          sentiment,
          summary: `${clientName || 'Client'} (${status || 'Active'}) shows strong engagement potential. Key requirement themes focus on timely milestone transparency and scalable support.`,
          followUpMessage: `Hi ${clientName || 'there'},\n\nFollowing up on our recent roadmap milestone — we have prepared the next phase deliverables and would love 15 minutes this week to review progress and upcoming goals.\n\nBest regards,\nNEXORA CRM Team`,
          insights: [
            `Sentiment Analysis: ${sentiment}`,
            'Upsell Opportunity: Propose ongoing SLA maintenance retainer after launch.',
            'Recommended Next Step: Schedule QBR review and share updated invoice statement.'
          ]
        }
      });
    } catch (err) { next(err); }
  }

  // ================= PIPELINE DEALS (Extended + Won Automation) =================
  async getPipelineDeals(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const deals = await enterpriseRepository.list('deals');
      res.json({ success: true, data: deals });
    } catch (err) { next(err); }
  }

  async createPipelineDeal(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const dealCode = req.body.dealCode || `DL-${Math.floor(1000 + Math.random() * 9000)}`;
      const saved = await enterpriseRepository.insert('deals', {
        ...req.body,
        dealCode,
        stage: req.body.stage || 'New Inquiry',
        value: Number(req.body.value) || 0,
        probability: Number(req.body.probability) || 20,
        timeline: [{ id: `tl-${Date.now()}`, action: 'Deal Created', details: `Stage: ${req.body.stage || 'New Inquiry'} • Value: ${req.body.value || 0}`, timestamp: new Date().toISOString() }],
        organizationId: req.user?.organizationId || 'default_org'
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updatePipelineDeal(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await enterpriseRepository.getById('deals', id);
      const prevTimeline = Array.isArray(existing?.timeline) ? existing.timeline : [];
      const timeline = Array.isArray(req.body.timeline)
        ? req.body.timeline
        : [...prevTimeline, { id: `tl-${Date.now()}`, action: req.body.stage ? `Stage → ${req.body.stage}` : 'Deal Updated', details: req.body.lostReason ? `Lost reason: ${req.body.lostReason}` : 'Updated deal details', timestamp: new Date().toISOString() }];
      const updated = await enterpriseRepository.update('deals', id, { ...req.body, timeline });
      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  async deletePipelineDeal(req: Request, res: Response, next: NextFunction) {
    try {
      await enterpriseRepository.remove('deals', String(req.params.id));
      res.json({ success: true, message: 'Deal deleted' });
    } catch (err) { next(err); }
  }

  async winDealAutomation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { createClient, createProject, createTask, createInvoice, deal } = req.body;
      const dealRecord = (await enterpriseRepository.getById('deals', id)) || deal || {};
      const clientName = dealRecord.clientName || dealRecord.leadName || 'Enterprise Client';
      const dealValue = Number(dealRecord.value) || 50000;
      const owner = dealRecord.salesOwner || 'Sathishkumar A';

      await enterpriseRepository.update('deals', id, {
        stage: 'Won',
        probability: 100,
        timeline: [
          ...(Array.isArray(dealRecord.timeline) ? dealRecord.timeline : []),
          { id: `tl-${Date.now()}`, action: 'Deal Won & Automated', details: `Client/Project/Task/Invoice workflows triggered`, timestamp: new Date().toISOString() }
        ]
      });

      const createdSummary: Record<string, any> = {};

      if (createClient) {
        const existingClients = await enterpriseRepository.list('clients');
        const found = existingClients.find((c: any) => String(c.name || '').toLowerCase() === clientName.toLowerCase());
        createdSummary.client = found || (await enterpriseRepository.insert('clients', {
          clientCode: `CL-${Math.floor(1000 + Math.random() * 9000)}`,
          clientType: 'Company',
          name: clientName,
          companyName: clientName,
          status: 'Active',
          source: dealRecord.source || 'Pipeline Won',
          assignedEmployee: owner,
          organizationId: req.user?.organizationId || 'default_org'
        }));
      }

      if (createProject) {
        createdSummary.project = await workRepository.createProject({
          projectCode: `PRJ-${Math.floor(1000 + Math.random() * 9000)}`,
          name: `${dealRecord.title || clientName} Implementation`,
          client: clientName,
          projectManager: owner,
          budget: dealValue,
          status: 'Active',
          progress: 0,
          phase: 'DESIGN',
          dueDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10)
        });
      }

      if (createTask) {
        createdSummary.task = await workRepository.createTask({
          title: `Kickoff & Onboarding: ${dealRecord.title || clientName}`,
          relatedClient: clientName,
          relatedProject: createdSummary.project?.name || dealRecord.title,
          assignedTo: owner,
          priority: 'High',
          status: 'To Do',
          dueDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)
        });
      }

      if (createInvoice) {
        const total = Math.round(dealValue * 1.18);
        createdSummary.invoice = await enterpriseRepository.insert('invoices', {
          invoiceNumber: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          clientName,
          projectName: createdSummary.project?.name || dealRecord.title,
          invoiceDate: new Date().toISOString().slice(0, 10),
          dueDate: new Date(Date.now() + 86400000 * 15).toISOString().slice(0, 10),
          items: [{ description: `${dealRecord.title || 'Project Services'} (${dealRecord.serviceName || 'Delivery'})`, quantity: 1, unitPrice: dealValue }],
          gstRate: 18,
          subtotal: dealValue,
          totalAmount: total,
          paidAmount: 0,
          balanceAmount: total,
          status: 'Draft',
          aiGenerated: true,
          requiresApproval: true,
          organizationId: req.user?.organizationId || 'default_org'
        });
      }

      res.json({ success: true, data: createdSummary, message: 'Won deal automation completed' });
    } catch (err) { next(err); }
  }

  // ================= NOTIFICATIONS & PREFERENCES =================
  async getAllNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      let dbNotifs: any[] = [];
      try {
        dbNotifs = await notificationRepository.getNotifications(orgId);
      } catch {
        dbNotifs = [];
      }
      const localNotifs = await enterpriseRepository.list('notifications_local');
      const byId = new Map<string, any>();
      dbNotifs.forEach((n: any) => byId.set(String(n.id), n));
      localNotifs.forEach((n: any) => {
        const key = String(n.id);
        const existing = byId.get(key);
        byId.set(key, existing ? { ...existing, ...n } : n);
      });
      const merged = Array.from(byId.values())
        .filter((n: any) => !n.organizationId || n.organizationId === orgId)
        .sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      res.json({ success: true, data: merged });
    } catch (err) {
      next(err);
    }
  }

  async createNotificationItem(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const saved = await enterpriseRepository.insert('notifications_local', {
        ...req.body,
        read: false,
        archived: false,
        category: req.body.category || 'System',
        priority: req.body.priority || 'Medium',
        organizationId: req.user?.organizationId || 'default_org'
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateNotificationStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const orgId = req.user?.organizationId || 'default_org';
      const patch: Record<string, any> = {};
      if (req.body.read !== undefined) patch.read = Boolean(req.body.read);
      if (req.body.archived !== undefined) patch.archived = Boolean(req.body.archived);

      const updatedLocal = await enterpriseRepository.update('notifications_local', id, patch);
      if (!updatedLocal) {
        // Persist overlay for remote notification rows if not yet in local table
        await enterpriseRepository.insert('notifications_local', {
          id,
          ...patch,
          organizationId: orgId
        });
      }
      if (patch.read !== undefined) {
        try {
          await notificationRepository.markAsRead(id, orgId, patch.read);
        } catch { /* ignore */ }
      }
      res.json({ success: true });
    } catch (err) { next(err); }
  }

  async bulkUpdateNotificationStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      const orgId = req.user?.organizationId || 'default_org';
      const patch: Record<string, any> = {};
      if (req.body.read !== undefined) patch.read = Boolean(req.body.read);
      if (req.body.archived !== undefined) patch.archived = Boolean(req.body.archived);

      await Promise.all(
        ids.map(async (id) => {
          const updated = await enterpriseRepository.update('notifications_local', id, patch);
          if (!updated) {
            await enterpriseRepository.insert('notifications_local', { id, ...patch, organizationId: orgId });
          }
          if (patch.read !== undefined) {
            try {
              await notificationRepository.markAsRead(id, orgId, patch.read);
            } catch { /* ignore */ }
          }
        })
      );
      res.json({ success: true, count: ids.length });
    } catch (err) { next(err); }
  }

  async deleteNotificationItem(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const orgId = req.user?.organizationId || 'default_org';
      await enterpriseRepository.remove('notifications_local', id);
      try {
        await notificationRepository.deleteNotification(id, orgId);
      } catch { /* ignore */ }
      res.json({ success: true });
    } catch (err) { next(err); }
  }

  async bulkDeleteNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      const orgId = req.user?.organizationId || 'default_org';
      await Promise.all(
        ids.map(async (id) => {
          await enterpriseRepository.remove('notifications_local', id);
          try {
            await notificationRepository.deleteNotification(id, orgId);
          } catch { /* ignore */ }
        })
      );
      res.json({ success: true, count: ids.length });
    } catch (err) { next(err); }
  }

  async getNotificationPreferences(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const userId = req.user?.id || '';
      const list = await enterpriseRepository.list('notification_preferences');
      const existing =
        list.find((p: any) => (userId && p.userId === userId) || p.organizationId === orgId) || list[0];
      const defaults = {
        systemAlerts: true,
        taskUpdates: true,
        projectUpdates: true,
        meetingReminders: true,
        financeNotifications: true,
        employeeNotifications: true,
        emailNotifications: true,
        inAppNotifications: true,
        pushNotifications: false,
        taskDeadlineReminders: true,
        paymentReminders: true,
        projectDeadlineAlerts: true,
        dailySummary: true,
        weeklySummary: true,
        quietHoursEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '08:00',
        soundEnabled: true
      };
      res.json({ success: true, data: existing ? { ...defaults, ...existing } : defaults });
    } catch (err) { next(err); }
  }

  async saveNotificationPreferences(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const userId = req.user?.id || '';
      const list = await enterpriseRepository.list('notification_preferences');
      const existing =
        list.find((p: any) => (userId && p.userId === userId) || p.organizationId === orgId) || list[0];
      const payload = { ...req.body, organizationId: orgId, userId };
      if (existing) {
        const updated = await enterpriseRepository.update('notification_preferences', String(existing.id), payload);
        return res.json({ success: true, data: updated });
      }
      const saved = await enterpriseRepository.insert('notification_preferences', payload);
      res.json({ success: true, data: saved });
    } catch (err) { next(err); }
  }
}

export const crmModulesController = new CrmModulesController();
