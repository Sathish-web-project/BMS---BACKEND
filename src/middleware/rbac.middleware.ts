import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth.middleware';
import { AppError } from './error.middleware';
import { Role } from '../types/auth.types';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { userRepository } from '../repositories/user.repository';
import {
  PermissionAction,
  FinancialPermissionKey,
  RolePermissionMatrix,
  FinancialPermissionMap,
  PREDEFINED_SYSTEM_ROLES,
  LEGACY_ROLE_FALLBACKS,
  normalizeModuleMatrix,
  normalizeFinancialPerms,
} from '../utils/rbacCatalog';

export type { PermissionAction, FinancialPermissionKey };

const ROLE_ALIASES: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  SUPERADMIN: 'Super Admin',
  ADMIN: 'Admin',
  DIRECTOR: 'Director',
  GENERAL_MANAGER: 'General Manager',
  HR_MANAGER: 'HR Manager',
  HR: 'HR',
  FINANCE_MANAGER: 'Finance Manager',
  PROJECT_MANAGER: 'Project Manager',
  SALES_MANAGER: 'Sales Manager',
  OPERATIONS_MANAGER: 'Operations Manager',
  MANAGER: 'Manager',
  TEAM_LEADER: 'Team Leader',
  HR_EXECUTIVE: 'HR Executive',
  ACCOUNTANT: 'Accountant',
  SALESPERSON: 'Sales Executive',
  SALES_EXECUTIVE: 'Sales Executive',
  DEVELOPER: 'Developer',
  DESIGNER: 'Designer',
  PROJECT_COORDINATOR: 'Project Coordinator',
  CUSTOMER_SUPPORT_EXECUTIVE: 'Customer Support Executive',
  MARKETING_EXECUTIVE: 'Marketing Executive',
  EMPLOYEE: 'Employee',
  CLIENT: 'Guest / Read Only',
  GUEST: 'Guest / Read Only',
  READ_ONLY: 'Guest / Read Only',
  GUEST_READ_ONLY: 'Guest / Read Only',
};

export function normalizeRoleName(rawRole?: string): string {
  if (!rawRole) return 'Employee';
  const cleaned = String(rawRole).trim();
  const upper = cleaned.toUpperCase().replace(/[\s/()-]+/g, '_').replace(/^_+|_+$/g, '');
  return ROLE_ALIASES[upper] || cleaned;
}

export function isSuperAdminRole(rawRole?: string): boolean {
  const norm = normalizeRoleName(rawRole).toLowerCase();
  return norm === 'super admin';
}

// Short-lived user session lookup cache so permission/role edits propagate within seconds
// and immediate invalidation happens on role assignment/user updates.
interface CachedUserSessionState {
  role: string;
  isActive: boolean;
  email?: string;
  name?: string;
  expiresAt: number;
}

const userSessionCache = new Map<string, CachedUserSessionState>();
const CACHE_TTL_MS = 5000;

export function invalidateUserRbacCache(userId?: string) {
  if (userId) {
    userSessionCache.delete(userId);
  } else {
    userSessionCache.clear();
  }
}

export async function resolveLiveUserContext(req: AuthRequest): Promise<{
  id: string;
  role: string;
  isActive: boolean;
  email?: string;
  name?: string;
}> {
  const fallbackRole = req.user?.role || 'Employee';
  const userId = req.user?.id;
  if (!userId) {
    return { id: 'anonymous', role: fallbackRole, isActive: false };
  }

  const cached = userSessionCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return { id: userId, role: cached.role, isActive: cached.isActive, email: cached.email, name: cached.name };
  }

  try {
    const dbUser: any = await userRepository.findById(userId);
    if (dbUser) {
      const effectiveStatus = dbUser.status || (dbUser.isActive ? 'Active' : 'Inactive');
      const isActive = Boolean(dbUser.isActive) && effectiveStatus !== 'Inactive' && effectiveStatus !== 'Suspended';
      const resolvedRole = dbUser.role || fallbackRole;
      const fullName = `${dbUser.firstName || ''} ${dbUser.lastName || ''}`.trim() || dbUser.email;
      userSessionCache.set(userId, {
        role: resolvedRole,
        isActive,
        email: dbUser.email,
        name: fullName,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return { id: userId, role: resolvedRole, isActive, email: dbUser.email, name: fullName };
    }
  } catch {
    // If DB lookup fails temporarily (e.g., synthetic test user), fallback to JWT claim
  }

  return { id: userId, role: fallbackRole, isActive: true };
}

export async function resolveRoleBundle(rawRole?: string): Promise<{
  roleName: string;
  roleRecord: any | null;
  active: boolean;
  permissions: RolePermissionMatrix;
  financialPermissions: FinancialPermissionMap;
}> {
  const roleName = normalizeRoleName(rawRole);
  const roles = await enterpriseRepository.ensureSeededRoles();
  const matched =
    roles.find((r: any) => String(r.name || '').toLowerCase() === roleName.toLowerCase()) ||
    PREDEFINED_SYSTEM_ROLES.find((r) => r.name.toLowerCase() === roleName.toLowerCase()) ||
    LEGACY_ROLE_FALLBACKS[roleName];

  if (!matched) {
    return {
      roleName,
      roleRecord: null,
      active: false,
      permissions: normalizeModuleMatrix({}),
      financialPermissions: normalizeFinancialPerms(undefined, roleName),
    };
  }

  const active = matched.status !== 'Inactive';
  if (!active) {
    return {
      roleName,
      roleRecord: matched,
      active: false,
      permissions: normalizeModuleMatrix({}),
      financialPermissions: normalizeFinancialPerms({}),
    };
  }

  const permissions = normalizeModuleMatrix(matched.permissions);
  const financialPermissions = normalizeFinancialPerms(matched.financialPermissions, matched.name || roleName, permissions);

  return {
    roleName: matched.name || roleName,
    roleRecord: matched,
    active: true,
    permissions,
    financialPermissions,
  };
}

export async function resolveRolePermissions(rawRole?: string): Promise<RolePermissionMatrix> {
  const bundle = await resolveRoleBundle(rawRole);
  return bundle.permissions;
}

export const authorizeRole = (allowedRoles: Role[]) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return next(new AppError('Forbidden: Access denied', 403));
    }

    const live = await resolveLiveUserContext(req);
    if (!live.isActive) {
      return next(new AppError('Forbidden: User account is inactive or suspended', 403));
    }

    if (isSuperAdminRole(live.role)) return next();

    if (!allowedRoles.includes(live.role as Role)) {
      return next(new AppError('Forbidden: You do not have permission to perform this action', 403));
    }

    next();
  };
};

export const authorizePermission = (moduleName: string, action: PermissionAction) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return next(new AppError('Forbidden: Access denied', 403));
    }

    try {
      const live = await resolveLiveUserContext(req);
      if (!live.isActive) {
        await enterpriseRepository.logAccess({
          actor: live.id,
          performedBy: live.email || live.id,
          role: live.role,
          module: moduleName,
          action,
          actionType: 'Access Denied',
          target: req.originalUrl,
          details: `Blocked ${action} on ${moduleName}: User session deactivated or suspended`,
          ipAddress: req.ip || '',
          status: 'Denied',
          organizationId: req.user.organizationId,
        });
        return next(new AppError('Forbidden: Your account access has been deactivated or suspended', 403));
      }

      if (isSuperAdminRole(live.role)) {
        return next();
      }

      const bundle = await resolveRoleBundle(live.role);
      if (!bundle.active) {
        await enterpriseRepository.logAccess({
          actor: live.id,
          performedBy: live.email || live.id,
          role: bundle.roleName,
          module: moduleName,
          action,
          actionType: 'Access Denied',
          target: req.originalUrl,
          details: `Denied ${action} access on ${moduleName}: Role "${bundle.roleName}" is Inactive`,
          ipAddress: req.ip || '',
          status: 'Denied',
          organizationId: req.user.organizationId,
        });
        return next(new AppError(`Forbidden: Role "${bundle.roleName}" is inactive`, 403));
      }

      const modulePerms = bundle.permissions[moduleName];
      if (!modulePerms || !modulePerms[action]) {
        await enterpriseRepository.logAccess({
          actor: live.id,
          performedBy: live.email || live.id,
          role: bundle.roleName,
          module: moduleName,
          action,
          actionType: 'Access Denied',
          target: req.originalUrl,
          details: `Denied ${action} access on ${moduleName} for role "${bundle.roleName}"`,
          ipAddress: req.ip || '',
          status: 'Denied',
          organizationId: req.user.organizationId,
        });
        return next(new AppError(`Forbidden: Role "${bundle.roleName}" cannot ${action} ${moduleName}`, 403));
      }

      next();
    } catch {
      return next(new AppError('Forbidden: Authorization check failed (Deny by Default)', 403));
    }
  };
};

export const authorizeFinancialPermission = (key: FinancialPermissionKey, fallbackModule?: string, fallbackAction?: PermissionAction) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return next(new AppError('Forbidden: Access denied', 403));
    }

    try {
      const live = await resolveLiveUserContext(req);
      if (!live.isActive) {
        return next(new AppError('Forbidden: User account is inactive or suspended', 403));
      }
      if (isSuperAdminRole(live.role)) return next();

      const bundle = await resolveRoleBundle(live.role);
      const allowedByFlag = bundle.active && Boolean(bundle.financialPermissions[key]);
      const allowedByModule = fallbackModule && fallbackAction ? Boolean(bundle.permissions[fallbackModule]?.[fallbackAction]) : false;

      if (!bundle.active || (!allowedByFlag && !allowedByModule)) {
        await enterpriseRepository.logAccess({
          actor: live.id,
          performedBy: live.email || live.id,
          role: bundle.roleName,
          module: fallbackModule || 'Finance',
          action: key,
          actionType: 'Access Denied',
          target: req.originalUrl,
          details: `Denied restricted financial privilege "${key}" for role "${bundle.roleName}"`,
          ipAddress: req.ip || '',
          status: 'Denied',
          organizationId: req.user.organizationId,
        });
        return next(new AppError(`Forbidden: Financial privilege "${key}" is restricted for role "${bundle.roleName}"`, 403));
      }

      next();
    } catch {
      return next(new AppError('Forbidden: Financial authorization verification failed', 403));
    }
  };
};

export const authorizeAnyPermission = (modules: string[], action: PermissionAction) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return next(new AppError('Forbidden: Access denied', 403));
    }
    try {
      const live = await resolveLiveUserContext(req);
      if (!live.isActive) {
        return next(new AppError('Forbidden: User account is inactive or suspended', 403));
      }
      if (isSuperAdminRole(live.role)) return next();

      const bundle = await resolveRoleBundle(live.role);
      const granted = bundle.active && modules.some((m) => Boolean(bundle.permissions[m]?.[action]));
      if (!granted) {
        await enterpriseRepository.logAccess({
          actor: live.id,
          performedBy: live.email || live.id,
          role: bundle.roleName,
          module: modules[0],
          action,
          actionType: 'Access Denied',
          target: req.originalUrl,
          details: `Denied ${action} access across [${modules.join(', ')}] for role "${bundle.roleName}"`,
          ipAddress: req.ip || '',
          status: 'Denied',
          organizationId: req.user.organizationId,
        });
        return next(new AppError(`Forbidden: Role "${bundle.roleName}" cannot ${action} ${modules.join(' / ')}`, 403));
      }
      next();
    } catch {
      return next(new AppError('Forbidden: Authorization check failed', 403));
    }
  };
};
