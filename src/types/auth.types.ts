export enum Role {
  ADMIN = 'ADMIN',
  SALES_MANAGER = 'SALES_MANAGER',
  SALESPERSON = 'SALESPERSON',
  PROJECT_MANAGER = 'PROJECT_MANAGER',
  EMPLOYEE = 'EMPLOYEE',
  CLIENT = 'CLIENT'
}

export interface User {
  id: string; // Document ID
  email: string;
  passwordHash: string;
  firstName?: string;
  lastName?: string;
  avatar?: string;
  role: Role;
  isActive: boolean;
  organizationId: string;
  failedLoginAttempts: number;
  lockedUntil?: Date | null;
  passwordResetToken?: string | null;
  passwordResetExpires?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshToken {
  id: string; // Document ID
  token: string;
  userId: string;
  expiresAt: Date;
  revoked: boolean;
  createdAt: Date;
}

export interface UserSession {
  id: string; // Document ID
  userId: string;
  deviceInfo?: string;
  ipAddress?: string;
  lastActiveAt: Date;
  createdAt: Date;
}

export interface LoginHistory {
  id: string; // Document ID
  userId?: string;
  emailAttempt?: string;
  ipAddress?: string;
  userAgent?: string;
  success: boolean;
  reason?: string;
  createdAt: Date;
}
