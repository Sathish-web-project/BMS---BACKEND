import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import fs from 'fs';
import path from 'path';
import { authService } from '../services/auth.service';
import { AuthRequest } from '../middleware/auth.middleware';
import { userRepository } from '../repositories/user.repository';
import { enterpriseRepository } from '../repositories/enterprise.repository';

const getCookieOptions = (req: Request, maxAgeMs: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production' || req.secure,
  maxAge: maxAgeMs,
  path: '/',
});

const parseCookieToken = (cookieHeader: string | undefined, key: string): string | undefined => {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === key) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
};

export class AuthController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.register(req.body);
      res.cookie('accessToken', result.accessToken, getCookieOptions(req, 15 * 60 * 1000));
      res.cookie('refreshToken', result.refreshToken, getCookieOptions(req, 30 * 24 * 60 * 60 * 1000));
      res.status(201).json({
        success: true,
        message: 'Registration successful',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body;
      const ipAddress = req.ip || req.socket?.remoteAddress;
      const userAgent = req.headers['user-agent'];

      const result = await authService.login(email, password, ipAddress, userAgent);

      res.cookie('accessToken', result.accessToken, getCookieOptions(req, 15 * 60 * 1000));
      res.cookie('refreshToken', result.refreshToken, getCookieOptions(req, 30 * 24 * 60 * 60 * 1000));

      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async logout(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const refreshToken = req.body?.refreshToken || parseCookieToken(req.headers.cookie, 'refreshToken');
      const userId = req.user?.id;
      
      if (userId) {
        await authService.logout(userId, refreshToken);
      }

      res.clearCookie('accessToken', { path: '/' });
      res.clearCookie('refreshToken', { path: '/' });

      res.status(200).json({
        success: true,
        message: 'Logged out successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = req.body?.refreshToken || parseCookieToken(req.headers.cookie, 'refreshToken');
      if (!refreshToken) {
        return res.status(400).json({ success: false, message: 'Refresh token is required' });
      }

      const result = await authService.refreshToken(refreshToken);
      res.cookie('accessToken', result.accessToken, getCookieOptions(req, 15 * 60 * 1000));
      res.status(200).json({
        success: true,
        message: 'Token refreshed successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getMe(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      const fullUser: any = userId ? await userRepository.findById(userId) : null;
      const source = fullUser || req.user || {};
      res.status(200).json({
        success: true,
        message: 'User profile retrieved',
        data: {
          id: source.id,
          firstName: source.firstName || 'User',
          lastName: source.lastName || '',
          displayName: source.displayName || `${source.firstName || 'User'} ${source.lastName || ''}`.trim(),
          email: source.email || '',
          phone: source.phone || '',
          username: source.username || (source.email ? String(source.email).split('@')[0] : ''),
          jobTitle: source.jobTitle || source.designation || '',
          department: source.department || '',
          role: source.displayRole || source.role || 'Staff',
          timezone: source.timezone || 'Asia/Kolkata (IST)',
          language: source.language || 'English (US)',
          dateFormat: source.dateFormat || 'DD/MM/YYYY',
          timeFormat: source.timeFormat || '12-hour (AM/PM)',
          preferredCurrency: source.preferredCurrency || 'INR (₹)',
          defaultLandingPage: source.defaultLandingPage || 'dashboard',
          notificationPrefs: source.notificationPrefs || {
            newLead: true,
            dealStage: true,
            meetingReminder: true,
            aiInsights: false,
            teamActivity: false
          },
          avatar: source.avatar || null,
          organizationId: source.organizationId || 'default_org'
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async updateMe(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const body = req.body || {};
      let avatarUrl: string | null | undefined = body.avatar;

      // Persist base64 image uploads to /public/uploads so image survives reloads and stays compact in DB
      if (typeof avatarUrl === 'string' && avatarUrl.startsWith('data:image/')) {
        const match = avatarUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
        if (match) {
          const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg';
          const buffer = Buffer.from(match[2], 'base64');
          const uploadDir = path.join(process.cwd(), 'public', 'uploads');
          if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
          const fileName = `avatar-${userId}-${Date.now()}.${ext}`;
          fs.writeFileSync(path.join(uploadDir, fileName), buffer);
          avatarUrl = `/uploads/${fileName}`;
        }
      }

      const updatePayload: Record<string, any> = {};
      if (typeof body.firstName === 'string') updatePayload.firstName = body.firstName.trim();
      if (typeof body.lastName === 'string') updatePayload.lastName = body.lastName.trim();
      if (typeof body.displayName === 'string') updatePayload.displayName = body.displayName.trim();
      if (typeof body.email === 'string' && body.email.trim()) updatePayload.email = body.email.trim().toLowerCase();
      if (typeof body.phone === 'string') updatePayload.phone = body.phone.trim();
      if (typeof body.username === 'string') updatePayload.username = body.username.trim();
      if (typeof body.jobTitle === 'string') updatePayload.jobTitle = body.jobTitle.trim();
      if (typeof body.department === 'string') updatePayload.department = body.department.trim();
      if (typeof body.timezone === 'string') updatePayload.timezone = body.timezone.trim();
      if (typeof body.language === 'string') updatePayload.language = body.language.trim();
      if (typeof body.dateFormat === 'string') updatePayload.dateFormat = body.dateFormat.trim();
      if (typeof body.timeFormat === 'string') updatePayload.timeFormat = body.timeFormat.trim();
      if (typeof body.preferredCurrency === 'string') updatePayload.preferredCurrency = body.preferredCurrency.trim();
      if (typeof body.defaultLandingPage === 'string') updatePayload.defaultLandingPage = body.defaultLandingPage.trim();
      if (body.notificationPrefs && typeof body.notificationPrefs === 'object') updatePayload.notificationPrefs = body.notificationPrefs;
      if (typeof body.role === 'string' && body.role.trim()) updatePayload.displayRole = body.role.trim();
      if (avatarUrl !== undefined) updatePayload.avatar = avatarUrl;

      await userRepository.update(userId, updatePayload);
      const updatedUser: any = await userRepository.findById(userId);

      res.status(200).json({
        success: true,
        message: 'Profile updated successfully',
        data: {
          id: updatedUser?.id || userId,
          firstName: updatedUser?.firstName || body.firstName || '',
          lastName: updatedUser?.lastName ?? body.lastName ?? '',
          displayName: updatedUser?.displayName || body.displayName || `${updatedUser?.firstName || ''} ${updatedUser?.lastName || ''}`.trim(),
          email: updatedUser?.email || body.email || '',
          phone: updatedUser?.phone ?? body.phone ?? '',
          username: updatedUser?.username ?? body.username ?? '',
          jobTitle: updatedUser?.jobTitle ?? body.jobTitle ?? '',
          department: updatedUser?.department ?? body.department ?? '',
          role: updatedUser?.displayRole || body.role || updatedUser?.role || 'Super Admin',
          timezone: updatedUser?.timezone || body.timezone || 'Asia/Kolkata (IST)',
          language: updatedUser?.language || body.language || 'English (US)',
          dateFormat: updatedUser?.dateFormat || body.dateFormat || 'DD/MM/YYYY',
          timeFormat: updatedUser?.timeFormat || body.timeFormat || '12-hour (AM/PM)',
          preferredCurrency: updatedUser?.preferredCurrency || body.preferredCurrency || 'INR (₹)',
          defaultLandingPage: updatedUser?.defaultLandingPage || body.defaultLandingPage || 'dashboard',
          notificationPrefs: updatedUser?.notificationPrefs || body.notificationPrefs || {
            newLead: true,
            dealStage: true,
            meetingReminder: true,
            aiInsights: false,
            teamActivity: false
          },
          avatar: avatarUrl === null ? null : (updatedUser?.avatar ?? avatarUrl ?? null),
          organizationId: updatedUser?.organizationId || req.user?.organizationId || 'default_org'
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      // Logic would go here. We mock it for now since we don't have an email provider.
      res.status(200).json({
        success: true,
        message: 'If an account exists, a reset email has been sent.'
      });
    } catch (error) {
      next(error);
    }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      // Mock logic
      res.status(200).json({
        success: true,
        message: 'Password reset successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      const { currentPassword, newPassword } = req.body;
      const user = await userRepository.findById(userId);
      if (!user || !user.passwordHash) {
        return res.status(404).json({ success: false, message: 'User account not found' });
      }

      const valid = await bcrypt.compare(String(currentPassword || ''), user.passwordHash);
      if (!valid) {
        return res.status(400).json({ success: false, message: 'Current password is incorrect' });
      }

      const passwordHash = await bcrypt.hash(String(newPassword), 10);
      await userRepository.update(userId, { passwordHash });

      await enterpriseRepository.logAccess({
        actor: userId,
        role: req.user?.role,
        module: 'Security',
        action: 'edit',
        target: user.email,
        details: 'Changed account password',
        organizationId: req.user?.organizationId
      });

      res.status(200).json({
        success: true,
        message: 'Password changed successfully'
      });
    } catch (error) {
      next(error);
    }
  }
}

export const authController = new AuthController();
