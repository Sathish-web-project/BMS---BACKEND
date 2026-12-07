import { Response, NextFunction } from 'express';
import { crmService } from '../services/crm.service';
import { crmRepository } from '../repositories/crm.repository';
import { AuthRequest } from '../middleware/auth.middleware';
import { aiService } from '../services/ai.service';
import path from 'path';
import fs from 'fs';

export class CrmController {
  
  // Generic handler creator to reduce boilerplate
  private static handleGet(method: keyof typeof crmService) {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        const orgId = req.user!.organizationId;
        const result = await (crmService as any)[method](orgId);
        res.status(200).json({ success: true, data: result });
      } catch (error) { next(error); }
    };
  }

  private static handleCreate(method: keyof typeof crmService) {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        const orgId = req.user!.organizationId;
        const result = await (crmService as any)[method](orgId, req.body);
        res.status(201).json({ success: true, data: result });
      } catch (error) { next(error); }
    };
  }

  private static handleUpdate(method: keyof typeof crmService) {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        const orgId = req.user!.organizationId;
        const id = req.params.id;
        await (crmService as any)[method](id, orgId, req.body);
        res.status(200).json({ success: true, message: 'Updated successfully' });
      } catch (error) { next(error); }
    };
  }

  private static handleDelete(method: keyof typeof crmService) {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        const orgId = req.user!.organizationId;
        const id = req.params.id;
        await (crmService as any)[method](id, orgId);
        res.status(200).json({ success: true, message: 'Deleted successfully' });
      } catch (error) { next(error); }
    };
  }

  // Bind handlers
  getLeads = CrmController.handleGet('getLeads');
  createLead = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const leadData: any = { ...req.body };
      if (leadData.score !== undefined) leadData.score = Number(leadData.score);
      if (leadData.value !== undefined) leadData.value = Number(leadData.value);
      if (req.file) {
        leadData.documentAvailable = true;
        leadData.documentName = req.file.originalname;
        leadData.documentUrl = `/uploads/${req.file.filename}`;
        try {
          const analysis = await aiService.analyzeDocument(req.file.path, leadData);
          leadData.aiAnalysis = analysis;
          if (analysis?.leadIntent?.score) leadData.score = analysis.leadIntent.score;
          if (analysis?.leadIntent?.value) leadData.priority = analysis.leadIntent.value;
        } catch (aiErr) {
          console.warn('Auto document analysis on create skipped:', aiErr);
        }
      }
      const result = await crmService.createLead(orgId, leadData);
      res.status(201).json({ success: true, data: result });
    } catch (error) { next(error); }
  };

  // Public method for website lead submission
  createLeadPublic = async (orgId: string, data: any) => {
    const leadData: any = { ...data };
    if (leadData.documentUrl && !leadData.aiAnalysis) {
      const relativeDocPath = String(leadData.documentUrl).replace(/^\/+/, '');
      const localPath = path.join(process.cwd(), 'public', relativeDocPath);
      if (fs.existsSync(localPath)) {
        try {
          const analysis = await aiService.analyzeDocument(localPath, leadData);
          leadData.aiAnalysis = analysis;
          if (analysis?.leadIntent?.score) leadData.score = analysis.leadIntent.score;
          if (analysis?.leadIntent?.value) leadData.priority = analysis.leadIntent.value;
        } catch (aiErr) {
          console.warn('Auto document analysis on public lead skipped:', aiErr);
        }
      }
    }
    return await crmService.createLead(orgId, leadData);
  };
  updateLead = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      const leadData: any = { ...req.body };
      if (leadData.score !== undefined) leadData.score = Number(leadData.score);
      if (leadData.value !== undefined) leadData.value = Number(leadData.value);
      if (req.file) {
        leadData.documentAvailable = true;
        leadData.documentName = req.file.originalname;
        leadData.documentUrl = `/uploads/${req.file.filename}`;
      }
      await crmService.updateLead(id, orgId, leadData);
      res.status(200).json({ success: true, message: 'Updated successfully' });
    } catch (error) { next(error); }
  };
  deleteLead = CrmController.handleDelete('deleteLead');

  uploadLeadDocument = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No document uploaded' });
      }
      const existingLead = await crmRepository.getLeadById(id, orgId);
      const updateData: any = {
        documentAvailable: true,
        documentName: req.file.originalname,
        documentUrl: `/uploads/${req.file.filename}`
      };
      try {
        const analysis = await aiService.analyzeDocument(req.file.path, { ...(existingLead || {}), ...updateData });
        updateData.aiAnalysis = analysis;
        if (analysis?.leadIntent?.score) updateData.score = analysis.leadIntent.score;
        if (analysis?.leadIntent?.value) updateData.priority = analysis.leadIntent.value;
      } catch (aiErr) {
        console.warn('Auto document analysis on upload skipped:', aiErr);
      }
      await crmRepository.updateLead(id, orgId, updateData);
      const updatedLead = await crmRepository.getLeadById(id, orgId);
      res.status(200).json({ success: true, data: updatedLead, message: 'Document uploaded successfully' });
    } catch (error) { next(error); }
  };

  analyzeLeadDocument = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);

      const lead = await crmRepository.getLeadById(id, orgId);
      if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
      if (!lead.documentUrl) return res.status(400).json({ success: false, message: 'No document attached to this lead' });

      const relativeDocPath = String(lead.documentUrl).replace(/^\/+/, '');
      const localPath = path.join(process.cwd(), 'public', relativeDocPath);
      if (!fs.existsSync(localPath)) {
        return res.status(404).json({ success: false, message: 'Document file not found on server' });
      }

      const analysis = await aiService.analyzeDocument(localPath, lead);

      // Update lead in DB
      const updateData: any = { aiAnalysis: analysis };
      if (analysis.leadIntent?.score) updateData.score = analysis.leadIntent.score;
      else if (analysis.score) updateData.score = analysis.score;
      if (analysis.leadIntent?.value) updateData.priority = analysis.leadIntent.value;
      else if (analysis.priority) updateData.priority = analysis.priority;

      await crmRepository.updateLead(id, orgId, updateData);
      const updatedLead = await crmRepository.getLeadById(id, orgId);

      res.status(200).json({ success: true, data: updatedLead || { ...lead, ...updateData } });
    } catch (error) { next(error); }
  };

  getCompanies = CrmController.handleGet('getCompanies');
  createCompany = CrmController.handleCreate('createCompany');
  updateCompany = CrmController.handleUpdate('updateCompany');
  deleteCompany = CrmController.handleDelete('deleteCompany');

  getContacts = CrmController.handleGet('getContacts');
  createContact = CrmController.handleCreate('createContact');
  updateContact = CrmController.handleUpdate('updateContact');
  deleteContact = CrmController.handleDelete('deleteContact');

  getDeals = CrmController.handleGet('getDeals');
  createDeal = CrmController.handleCreate('createDeal');
  updateDeal = CrmController.handleUpdate('updateDeal');
  deleteDeal = CrmController.handleDelete('deleteDeal');

  getDashboard = CrmController.handleGet('getDashboard');
  getReports = CrmController.handleGet('getReports');
}

export const crmController = new CrmController();
