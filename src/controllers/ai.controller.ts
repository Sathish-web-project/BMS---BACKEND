import { Response, NextFunction } from 'express';
import fs from 'fs';
import { AuthRequest } from '../middleware/auth.middleware';
import { aiRepository } from '../repositories/ai.repository';
import { nexoraAssistantService } from '../services/nexoraAssistant.service';
import { aiService } from '../services/ai.service';

export class AiController {
  chat = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const { message, history } = req.body;
      if (!message || !String(message).trim()) {
        return res.status(400).json({ success: false, message: 'Message is required' });
      }
      const user = req.user!;
      const result = await nexoraAssistantService.chat(user, String(message), Array.isArray(history) ? history : []);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  executeAction = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const { action } = req.body;
      if (!action || !action.actionType) {
        return res.status(400).json({ success: false, message: 'Valid proposed action is required' });
      }
      const user = req.user!;
      const created = await nexoraAssistantService.executeAuthorizedAction(user, action);
      res.status(201).json({
        success: true,
        data: created,
        message: `${action.title} completed and verified.`
      });
    } catch (error: any) {
      if (String(error?.message || '').startsWith('Forbidden')) {
        return res.status(403).json({ success: false, message: error.message });
      }
      next(error);
    }
  };

  analyzeDocument = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const file = req.file;
    try {
      if (file?.path) {
        try {
          const analysis = await aiService.analyzeDocument(file.path);
          return res.status(200).json({
            success: true,
            data: {
              fileName: file.originalname,
              fileSize: file.size,
              analysis
            }
          });
        } finally {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
          }
        }
      }

      const analysis = {
        projectType: 'Web Platform Development',
        estimatedBudget: '₹12,00,000 - ₹18,00,000',
        technologies: ['React', 'Node.js', 'PostgreSQL', 'Docker'],
        estimatedDuration: '3 - 5 Months',
        features: [
          'User Authentication (Role-based)',
          'AI-driven Recommendations',
          'Payment Gateway Integration',
          'Admin Dashboard'
        ],
        complexity: 'High',
        requiredTeam: ['Project Manager', 'Frontend Developer', 'Backend Developer', 'QA Engineer'],
        leadScore: 92
      };

      res.status(200).json({ success: true, data: analysis });
    } catch (error) {
      if (file?.path && fs.existsSync(file.path)) {
        try { fs.unlinkSync(file.path); } catch {}
      }
      next(error);
    }
  };

  recommendManager = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const recommendations = {
        manager: {
          name: 'Project Manager',
          role: 'Senior Project Manager',
          matchScore: 95,
          availability: 'Immediate'
        },
        autoScheduledMeeting: {
          date: new Date(Date.now() + 86400000).toISOString(),
          link: ''
        }
      };

      res.status(200).json({ success: true, data: recommendations });
    } catch (error) { next(error); }
  };

  getConversations = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const userId = req.user!.id;
      const data = await aiRepository.getConversations(orgId, userId);
      res.status(200).json({ success: true, data });
    } catch (error) { next(error); }
  };

  createConversation = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const userId = req.user!.id;
      const data = await aiRepository.createConversation({
        title: String(req.body?.title || 'New Conversation').trim() || 'New Conversation',
        category: String(req.body?.category || 'Business Intelligence'),
        pinned: Boolean(req.body?.pinned),
        organizationId: orgId,
        userId
      });
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  };

  updateConversation = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      const patch: Record<string, any> = {};
      if (req.body?.title !== undefined) patch.title = String(req.body.title).trim();
      if (req.body?.pinned !== undefined) patch.pinned = Boolean(req.body.pinned);
      if (req.body?.category !== undefined) patch.category = String(req.body.category);
      const data = await aiRepository.updateConversation(id, orgId, patch);
      if (!data) return res.status(404).json({ success: false, message: 'Conversation not found' });
      res.status(200).json({ success: true, data });
    } catch (error) { next(error); }
  };

  deleteConversation = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      const removed = await aiRepository.deleteConversation(id, orgId);
      if (!removed) return res.status(404).json({ success: false, message: 'Conversation not found' });
      res.status(200).json({ success: true, message: 'Conversation deleted' });
    } catch (error) { next(error); }
  };

  clearConversationMessages = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      await aiRepository.clearConversationMessages(id, orgId);
      res.status(200).json({ success: true, message: 'Conversation cleared' });
    } catch (error) { next(error); }
  };

  getChats = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const conversationId = req.query.conversationId ? String(req.query.conversationId) : undefined;
      const data = await aiRepository.getMessages(orgId, conversationId);
      res.status(200).json({ success: true, data });
    } catch (error) { next(error); }
  };

  saveMessage = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const userId = req.user!.id;
      const data = await aiRepository.saveMessage({ ...req.body, organizationId: orgId, userId });
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  };

  updateMessage = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId;
      const id = String(req.params.id);
      const patch: Record<string, any> = {};
      if (req.body?.feedback !== undefined) patch.feedback = req.body.feedback;
      if (req.body?.actionStatus !== undefined) patch.actionStatus = req.body.actionStatus;
      const data = await aiRepository.updateMessage(id, orgId, patch);
      if (!data) return res.status(404).json({ success: false, message: 'Message not found' });
      res.status(200).json({ success: true, data });
    } catch (error) { next(error); }
  };
}
export const aiController = new AiController();
