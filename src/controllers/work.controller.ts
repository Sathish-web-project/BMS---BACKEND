import { Request, Response, NextFunction } from 'express';
import { workRepository } from '../repositories/work.repository';
import { automationRepository } from '../repositories/automation.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { AuthRequest } from '../middleware/auth.middleware';
import { sendMeetingEmail } from '../services/email.service';

export class WorkController {
  // Tasks
  async getTasks(req: Request, res: Response, next: NextFunction) {
    try {
      const tasks = await workRepository.getTasks();
      res.json({ success: true, data: tasks });
    } catch (error) {
      next(error);
    }
  }

  async createTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const task = await workRepository.createTask(req.body);
      if (req.user?.organizationId && req.body.assignedTo) {
        try {
          await notificationRepository.createNotification({
            title: 'Task assigned',
            message: `"${task.title || 'New Task'}" assigned to ${req.body.assignedTo}`,
            type: 'task',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {}
      }
      res.status(201).json({ success: true, data: task });
    } catch (error) {
      next(error);
    }
  }

  async updateTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getTaskById(id);
      const task = await workRepository.updateTask(id, req.body);

      if (
        req.user?.organizationId &&
        req.body.status === 'Completed' &&
        existing?.status !== 'Completed'
      ) {
        try {
          await notificationRepository.createNotification({
            title: 'Task completed',
            message: `Task "${task.title || existing?.title || 'Task'}" was marked Completed.`,
            type: 'task',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {}
      }

      res.json({ success: true, data: task });
    } catch (error) {
      next(error);
    }
  }

  async deleteTask(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      await workRepository.deleteTask(id);
      res.json({ success: true, message: 'Task deleted successfully' });
    } catch (error) {
      next(error);
    }
  }

  async addTaskComment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getTaskById(id);
      const { text, author, role } = req.body;
      const now = new Date().toISOString();
      const prevComments = Array.isArray(existing?.comments) ? existing.comments : [];
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const newComment = {
        id: Date.now().toString(),
        text,
        author: author || 'User',
        role: role || req.user?.role || 'Employee',
        timestamp: now
      };
      const updated = await workRepository.updateTask(id, {
        comments: [...prevComments, newComment],
        history: [
          ...prevHistory,
          { action: 'Comment added', details: `${newComment.author}: "${String(text).slice(0, 80)}"`, timestamp: now }
        ]
      });
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async uploadTaskAttachments(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getTaskById(id);
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No files uploaded' });
      }
      const now = new Date().toISOString();
      const prevAttachments = Array.isArray(existing?.attachments) ? existing.attachments : [];
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const added = files.map((f) => ({
        name: f.originalname,
        url: `/uploads/${f.filename}`,
        size: f.size,
        uploadedAt: now
      }));
      const updated = await workRepository.updateTask(id, {
        attachments: [...prevAttachments, ...added],
        history: [
          ...prevHistory,
          { action: 'Attachments uploaded', details: added.map((a) => a.name).join(', '), timestamp: now }
        ]
      });
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  // Meetings
  async getMeetings(req: Request, res: Response, next: NextFunction) {
    try {
      const meetings = await workRepository.getMeetings();
      res.json({ success: true, data: meetings });
    } catch (error) {
      next(error);
    }
  }

  async createMeeting(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const meeting = await workRepository.createMeeting(req.body);
      const emailStatus = await sendMeetingEmail(meeting, req.user?.organizationId);
      let finalMeeting = meeting;

      if (emailStatus.sent && meeting?.id) {
        const prevHistory = Array.isArray(meeting.history) ? meeting.history : [];
        finalMeeting = await workRepository.updateMeeting(String(meeting.id), {
          invitationSent: true,
          history: [
            ...prevHistory,
            {
              action: 'Invitation emailed via Gmail',
              details: `Sent full meeting details to ${emailStatus.recipients.join(', ')}`,
              timestamp: new Date().toISOString()
            }
          ]
        });
      }

      if (req.user?.organizationId) {
        try {
          await notificationRepository.createNotification({
            title: emailStatus.sent ? 'Meeting scheduled & email sent' : 'Meeting scheduled',
            message: emailStatus.sent
              ? `"${finalMeeting?.title || 'Meeting'}" scheduled & emailed to ${emailStatus.recipients.join(', ')}`
              : `"${finalMeeting?.title || 'Meeting'}" scheduled for ${finalMeeting?.meetingDate || finalMeeting?.date || ''}`,
            type: 'meeting',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {
          // Notification table optional
        }
      }

      res.status(201).json({ success: true, data: finalMeeting, emailStatus });
    } catch (error) {
      next(error);
    }
  }

  async updateMeeting(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { sendEmail, ...updateBody } = req.body || {};
      let meeting = await workRepository.updateMeeting(id, updateBody);
      let emailStatus = null;
      if (sendEmail) {
        emailStatus = await sendMeetingEmail(meeting, req.user?.organizationId);
        if (emailStatus.sent) {
          const prevHistory = Array.isArray(meeting?.history) ? meeting.history : [];
          meeting = await workRepository.updateMeeting(id, {
            invitationSent: true,
            history: [
              ...prevHistory,
              {
                action: 'Updated invite emailed via Gmail',
                details: `Sent updated meeting details to ${emailStatus.recipients.join(', ')}`,
                timestamp: new Date().toISOString()
              }
            ]
          });
        }
      }
      res.json({ success: true, data: meeting, emailStatus });
    } catch (error) {
      next(error);
    }
  }

  async deleteMeeting(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      await workRepository.deleteMeeting(id);
      res.json({ success: true, message: 'Meeting deleted successfully' });
    } catch (error) {
      next(error);
    }
  }

  async rescheduleMeeting(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getMeetingById(id);
      const { meetingDate, date, startTime, endTime, reason } = req.body;
      const newDate = meetingDate || date;
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        action: 'Meeting rescheduled',
        details: `Moved to ${newDate || 'new date'} (${startTime || ''}${endTime ? ' - ' + endTime : ''})${reason ? ' — ' + reason : ''}`,
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateMeeting(id, {
        meetingDate: newDate,
        date: newDate,
        startTime,
        endTime,
        time: startTime,
        status: 'Rescheduled',
        history: [...prevHistory, historyEntry]
      });
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async sendMeetingInvitations(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getMeetingById(id);
      const mergedMeeting = {
        ...(existing || {}),
        ...(req.body.meeting || {}),
        title: req.body.title || existing?.title || 'Meeting',
        participants: req.body.participants || existing?.participants || []
      };
      const emailStatus = await sendMeetingEmail(mergedMeeting, req.user?.organizationId);
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        action: emailStatus.sent ? 'Invitations emailed via Gmail' : 'Invitation prepared for Gmail',
        details:
          emailStatus.recipients.length > 0
            ? emailStatus.sent
              ? `Sent to ${emailStatus.recipients.join(', ')}`
              : `Prepared for ${emailStatus.recipients.join(', ')}`
            : 'No participant email address found',
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateMeeting(id, {
        invitationSent: emailStatus.sent || Boolean(existing?.invitationSent),
        history: [...prevHistory, historyEntry]
      });
      if (req.user?.organizationId && emailStatus.sent) {
        try {
          await notificationRepository.createNotification({
            title: 'Meeting invitations sent',
            message: `Invites emailed to ${emailStatus.recipients.join(', ')} for "${mergedMeeting.title}"`,
            type: 'meeting',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {
          // Notification table optional
        }
      }
      res.json({
        success: true,
        data: updated,
        emailStatus,
        message: emailStatus.sent
          ? `Meeting details emailed via Gmail to ${emailStatus.recipients.join(', ')}`
          : emailStatus.reason === 'SMTP_NOT_CONFIGURED'
            ? 'SMTP / Gmail integration not configured — Gmail compose link generated.'
            : emailStatus.error || 'No recipient email addresses provided.'
      });
    } catch (error) {
      next(error);
    }
  }

  async updateMeetingNotes(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getMeetingById(id);
      const { meetingNotes, outcomes, status } = req.body;
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        action: 'Notes & outcomes updated',
        details: outcomes ? `Outcome: ${outcomes.slice(0, 80)}` : 'Meeting notes saved',
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateMeeting(id, {
        ...(meetingNotes !== undefined ? { meetingNotes } : {}),
        ...(outcomes !== undefined ? { outcomes } : {}),
        ...(status !== undefined ? { status } : {}),
        history: [...prevHistory, historyEntry]
      });
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async convertMeetingToTask(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getMeetingById(id);
      const { title, priority, dueDate, company, assignedTo } = req.body;
      const taskTitle = title || `Follow-up: ${existing?.title || 'Meeting Outcome'}`;
      const task = await workRepository.createTask({
        title: taskTitle,
        company: company || existing?.relatedClient || existing?.company || 'Client Follow-up',
        priority: priority || 'High',
        status: 'pending',
        dueDate: dueDate || new Date(Date.now() + 86400000).toISOString(),
        assignedTo: assignedTo || existing?.assignedEmployee || '',
        sourceMeetingId: id
      });

      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        action: 'Converted to follow-up task',
        details: `Created task: "${taskTitle}"`,
        timestamp: new Date().toISOString()
      };
      const updatedMeeting = await workRepository.updateMeeting(id, {
        history: [...prevHistory, historyEntry]
      });

      res.status(201).json({ success: true, data: { task, meeting: updatedMeeting } });
    } catch (error) {
      next(error);
    }
  }

  // Projects
  async getProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const projects = await workRepository.getProjects();
      res.json({ success: true, data: projects });
    } catch (error) {
      next(error);
    }
  }

  async createProject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const project = await workRepository.createProject(req.body);
      if (req.user?.organizationId) {
        try {
          await notificationRepository.createNotification({
            title: 'New project created',
            message: `"${project.name || req.body.name}" (${project.status || 'Active'}) was created.`,
            type: 'project',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {
          // Notification table optional
        }
      }
      res.status(201).json({ success: true, data: project });
    } catch (error) {
      next(error);
    }
  }

  async updateProject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getProjectById(id);
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const incomingHistory = Array.isArray(req.body.history) ? req.body.history : null;
      const historyEntry = {
        id: `hist-${Date.now()}`,
        action: 'Project Updated',
        details: req.body.status && existing?.status !== req.body.status
          ? `Status changed: ${existing?.status || 'Active'} → ${req.body.status}`
          : 'Project details updated',
        actor: req.body.actor || 'Admin',
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateProject(id, {
        ...req.body,
        history: incomingHistory || [...prevHistory, historyEntry]
      });
      if (
        req.user?.organizationId &&
        existing?.status !== 'Completed' &&
        req.body.status === 'Completed'
      ) {
        try {
          await notificationRepository.createNotification({
            title: 'Project completed',
            message: `"${existing?.name || updated.name}" reached 100% completion.`,
            type: 'project',
            read: false,
            organizationId: req.user.organizationId
          });
        } catch (_) {
          // Notification table optional
        }
      }
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async deleteProject(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      await workRepository.deleteProject(id);
      res.json({ success: true, message: 'Project deleted successfully' });
    } catch (error) {
      next(error);
    }
  }

  async addProjectDiscussion(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getProjectById(id);
      const prevDiscussions = Array.isArray(existing?.discussions) ? existing.discussions : [];
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const post = {
        id: `disc-${Date.now()}`,
        author: req.body.author || 'Admin',
        role: req.body.role || 'Admin',
        text: req.body.text || '',
        createdAt: new Date().toISOString()
      };
      const historyEntry = {
        id: `hist-${Date.now()}`,
        action: 'Discussion Posted',
        details: `${post.author}: "${post.text.slice(0, 60)}"`,
        actor: post.author,
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateProject(id, {
        discussions: [...prevDiscussions, post],
        history: [...prevHistory, historyEntry]
      });
      res.status(201).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async uploadProjectAttachments(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const existing = await workRepository.getProjectById(id);
      const files = ((req as any).files || []) as Array<Express.Multer.File>;
      const uploaded = files.map((f) => ({
        id: `att-${Date.now()}-${Math.round(Math.random() * 1e5)}`,
        name: f.originalname,
        url: `/uploads/${f.filename}`,
        size: f.size,
        mimeType: f.mimetype,
        uploadedAt: new Date().toISOString()
      }));
      const prevAttachments = Array.isArray(existing?.attachments) ? existing.attachments : [];
      const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
      const historyEntry = {
        id: `hist-${Date.now()}`,
        action: 'Documents Uploaded',
        details: uploaded.map((u) => u.name).join(', ') || 'Uploaded files',
        actor: 'Admin',
        timestamp: new Date().toISOString()
      };
      const updated = await workRepository.updateProject(id, {
        attachments: [...prevAttachments, ...uploaded],
        history: [...prevHistory, historyEntry]
      });
      res.status(201).json({ success: true, data: updated, attachments: uploaded });
    } catch (error) {
      next(error);
    }
  }

  async updateProjectPhase(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { phase } = req.body;
      const project = await workRepository.updateProjectPhase(id, phase);
      res.status(200).json({ success: true, data: project, message: 'Project phase updated successfully' });
    } catch (error) {
      next(error);
    }
  }
  // Automations
  async getAutomations(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user!.organizationId;
      const data = await automationRepository.getAutomations(orgId);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async createAutomation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user!.organizationId;
      const data = await automationRepository.createAutomation({ ...req.body, organizationId: orgId });
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  // Notifications
  async getNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user!.organizationId;
      const data = await notificationRepository.getNotifications(orgId);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async markNotificationRead(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user!.organizationId;
      await notificationRepository.markAsRead(req.params.id as string, orgId);
      res.json({ success: true });
    } catch (error) { next(error); }
  }
}
export const workController = new WorkController();
