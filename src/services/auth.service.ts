import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { userRepository } from '../repositories/user.repository';
import { tokenRepository } from '../repositories/token.repository';
import { AppError } from '../middleware/error.middleware';
import { Role } from '../types/auth.types';
import { logger } from '../utils/logger';

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key-change-in-prod';
const ACCESS_TOKEN_EXPIRATION = '15m';
const REFRESH_TOKEN_EXPIRATION_DAYS = 30;

async function safeRecordLoginHistory(entry: Parameters<typeof tokenRepository.recordLoginHistory>[0]) {
  try {
    await tokenRepository.recordLoginHistory(entry);
  } catch (err: any) {
    logger.warn(`Failed to record login history: ${err?.message || err}`);
  }
}

export class AuthService {
  async register(data: { email: string; password: string; firstName?: string; lastName?: string; name?: string }) {
    const normalizedEmail = data.email.trim().toLowerCase();
    const existing = await userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new AppError('An account with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const nameParts = (data.name || '').trim().split(/\s+/).filter(Boolean);
    const firstName = data.firstName || nameParts[0] || normalizedEmail.split('@')[0];
    const lastName = data.lastName || nameParts.slice(1).join(' ') || '';

    const user = await userRepository.create({
      email: normalizedEmail,
      passwordHash,
      firstName,
      lastName,
      role: Role.SALESPERSON,
      isActive: true,
      organizationId: 'default_org',
      failedLoginAttempts: 0,
      lockedUntil: null
    });

    const accessToken = jwt.sign(
      { id: user.id, role: user.role, organizationId: user.organizationId },
      JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    );

    const refreshTokenString = crypto.randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRATION_DAYS);

    await tokenRepository.createRefreshToken({
      token: refreshTokenString,
      userId: user.id,
      expiresAt,
      revoked: false
    });

    return {
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: (user as any).phone || '',
        timezone: (user as any).timezone || 'Indian Standard Time (IST)',
        avatar: user.avatar,
        role: (user as any).displayRole || user.role,
        organizationId: user.organizationId
      },
      accessToken,
      refreshToken: refreshTokenString,
      expiresIn: 15 * 60
    };
  }

  async login(email: string, passwordStr: string, ipAddress?: string, userAgent?: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await userRepository.findByEmail(normalizedEmail);

    if (!user) {
      await safeRecordLoginHistory({ emailAttempt: normalizedEmail, success: false, reason: 'User not found', ipAddress, userAgent });
      throw new AppError('Invalid email or password', 401);
    }

    if (!user.isActive || (user as any).status === 'Inactive') {
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Account deactivated', ipAddress, userAgent });
      throw new AppError('Your account is deactivated. Please contact an admin.', 403);
    }

    if ((user as any).status === 'Suspended') {
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Account suspended', ipAddress, userAgent });
      throw new AppError('Your account is suspended. Contact your administrator.', 403);
    }

    if ((user as any).loginAccess === false) {
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Login access disabled', ipAddress, userAgent });
      throw new AppError('BMS login access is disabled for this account.', 403);
    }

    if ((user as any).accountExpiresAt && new Date((user as any).accountExpiresAt) < new Date()) {
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Account expired', ipAddress, userAgent });
      throw new AppError('Your user account has expired. Contact an administrator to renew access.', 403);
    }

    if (user.lockedUntil && new Date() < new Date(user.lockedUntil)) {
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Account locked', ipAddress, userAgent });
      throw new AppError('Account is temporarily locked due to multiple failed login attempts.', 403);
    }

    const isValidPassword = user.passwordHash
      ? await bcrypt.compare(passwordStr, user.passwordHash).catch(() => false)
      : false;

    if (!isValidPassword) {
      const failedAttempts = (user.failedLoginAttempts || 0) + 1;
      let lockedUntil = user.lockedUntil;
      if (failedAttempts >= 5) {
        lockedUntil = new Date(Date.now() + 15 * 60 * 1000); // Lock for 15 mins
      }
      await userRepository.update(user.id, { failedLoginAttempts: failedAttempts, lockedUntil });
      await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: false, reason: 'Invalid password', ipAddress, userAgent });
      throw new AppError('Invalid email or password', 401);
    }

    // Success login
    const nowIso = new Date().toISOString();
    await userRepository.update(user.id, { failedLoginAttempts: 0, lockedUntil: null, lastLogin: nowIso });
    await safeRecordLoginHistory({ userId: user.id, emailAttempt: normalizedEmail, success: true, ipAddress, userAgent });

    const accessToken = jwt.sign(
      { id: user.id, role: user.role, organizationId: user.organizationId },
      JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    );

    const refreshTokenString = crypto.randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRATION_DAYS);

    await tokenRepository.createRefreshToken({
      token: refreshTokenString,
      userId: user.id,
      expiresAt,
      revoked: false
    });

    return {
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: (user as any).phone || '',
        timezone: (user as any).timezone || 'Indian Standard Time (IST)',
        avatar: user.avatar,
        role: (user as any).displayRole || user.role,
        organizationId: user.organizationId
      },
      accessToken,
      refreshToken: refreshTokenString,
      expiresIn: 15 * 60 // 15 mins in seconds
    };
  }

  async logout(userId: string, refreshTokenStr?: string) {
    if (refreshTokenStr) {
      await tokenRepository.revokeRefreshToken(refreshTokenStr);
    } else {
      await tokenRepository.revokeAllUserTokens(userId);
    }
  }

  async refreshToken(tokenStr: string) {
    const token = await tokenRepository.findRefreshToken(tokenStr);
    if (!token || token.revoked || new Date() > new Date(token.expiresAt)) {
      throw new AppError('Invalid or expired refresh token', 403);
    }

    const user = await userRepository.findById(token.userId);
    if (!user || !user.isActive) {
      throw new AppError('User not found or inactive', 403);
    }

    const newAccessToken = jwt.sign(
      { id: user.id, role: user.role, organizationId: user.organizationId },
      JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    );

    return { accessToken: newAccessToken, expiresIn: 15 * 60 };
  }
}

export const authService = new AuthService();
