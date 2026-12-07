import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { supabase } from '../config/database';
import {
  PREDEFINED_SYSTEM_ROLES,
  LEGACY_ROLE_FALLBACKS,
  BMS_MODULE_CATALOG,
  normalizeModuleMatrix,
  normalizeFinancialPerms,
} from '../utils/rbacCatalog';

const LOCAL_DB_DIR = path.join(process.cwd(), '.local-db');

function ensureLocalDir() {
  if (!fs.existsSync(LOCAL_DB_DIR)) {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  }
}

function readLocalTable<T = Record<string, any>>(table: string): T[] {
  ensureLocalDir();
  const filePath = path.join(LOCAL_DB_DIR, `${table}.json`);
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTable<T = Record<string, any>>(table: string, rows: T[]) {
  ensureLocalDir();
  const filePath = path.join(LOCAL_DB_DIR, `${table}.json`);
  fs.writeFileSync(filePath, JSON.stringify(rows, null, 2), 'utf-8');
}

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export const DEFAULT_ROLE_MATRIX_SEED = PREDEFINED_SYSTEM_ROLES;

export const DEFAULT_DESIGNATIONS_SEED = [
  { designationCode: 'DES-101', name: 'Junior Developer', department: 'Development', description: 'Implements UI and API features under technical guidance', reportingTo: 'Senior Developer', level: 'Junior', status: 'Active' },
  { designationCode: 'DES-102', name: 'Senior Developer', department: 'Development', description: 'Designs scalable services, mentors juniors, reviews code', reportingTo: 'Technical Lead', level: 'Senior', status: 'Active' },
  { designationCode: 'DES-103', name: 'Technical Lead', department: 'Development', description: 'Owns architecture, release quality and engineering delivery', reportingTo: 'Project Manager', level: 'Lead', status: 'Active' },
  { designationCode: 'DES-104', name: 'UI/UX Designer', department: 'Design', description: 'Creates user flows, wireframes and interactive design systems', reportingTo: 'Project Manager', level: 'Mid-Level', status: 'Active' },
  { designationCode: 'DES-105', name: 'Digital Marketing Executive', department: 'Marketing', description: 'Runs campaigns, SEO, and lead generation funnels', reportingTo: 'Sales Manager', level: 'Mid-Level', status: 'Active' },
  { designationCode: 'DES-106', name: 'Sales Manager', department: 'Sales', description: 'Leads client acquisition, pipeline targets and deal closures', reportingTo: 'Admin', level: 'Head', status: 'Active' },
  { designationCode: 'DES-107', name: 'Accountant', department: 'Finance', description: 'Manages invoicing, GST compliance, expense audits & payouts', reportingTo: 'Admin', level: 'Senior', status: 'Active' },
  { designationCode: 'DES-108', name: 'HR Manager', department: 'HR', description: 'Handles hiring, onboarding, attendance and team culture', reportingTo: 'Admin', level: 'Head', status: 'Active' },
  { designationCode: 'DES-109', name: 'Project Manager', department: 'Management', description: 'Coordinates delivery timelines, budgets and client comms', reportingTo: 'Admin', level: 'Lead', status: 'Active' }
];

export class EnterpriseRepository {
  async list(table: string, orderBy = 'createdAt'): Promise<any[]> {
    const localRows = readLocalTable(table);
    const mergeRows = (remoteRows: any[]) => {
      if (localRows.length === 0) return remoteRows;
      if (remoteRows.length === 0) return localRows;
      const byId = new Map<string, any>();
      remoteRows.forEach((r: any) => byId.set(String(r.id), r));
      localRows.forEach((r: any) => {
        const key = String(r.id);
        const existing = byId.get(key);
        byId.set(key, existing ? { ...existing, ...r } : r);
      });
      return Array.from(byId.values()).sort((a: any, b: any) =>
        String(b[orderBy] || b.createdAt || '').localeCompare(String(a[orderBy] || a.createdAt || ''))
      );
    };

    try {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .order(orderBy, { ascending: false });
      if (error) {
        if (error.code === '42703') {
          const second = await supabase.from(table).select('*').order('created_at', { ascending: false });
          if (!second.error) return mergeRows(second.data || []);
          const third = await supabase.from(table).select('*');
          if (!third.error) return mergeRows(third.data || []);
        }
        if (isMissingTableError(error)) {
          return localRows;
        }
        throw error;
      }
      return mergeRows(data || []);
    } catch {
      return localRows;
    }
  }

  async getById(table: string, id: string): Promise<any | null> {
    const localMatch = readLocalTable(table).find((r: any) => String(r.id) === String(id)) || null;
    try {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) {
        if (isMissingTableError(error)) {
          return localMatch;
        }
        throw error;
      }
      if (data && localMatch) return { ...data, ...localMatch };
      return localMatch || data;
    } catch {
      return localMatch;
    }
  }

  async insert(table: string, payload: Record<string, any>): Promise<any> {
    const now = new Date().toISOString();
    const record = {
      id: payload.id || crypto.randomUUID(),
      ...payload,
      createdAt: payload.createdAt || now,
      updatedAt: now
    };

    try {
      const cleanPayload: Record<string, any> = { ...record };
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data, error } = await supabase
          .from(table)
          .insert([cleanPayload])
          .select()
          .single();
        if (!error) return { ...record, ...data };
        if (isMissingTableError(error)) {
          const rows = readLocalTable(table);
          rows.unshift(record);
          writeLocalTable(table, rows);
          return record;
        }
        if (error.code === 'PGRST204' && error.message) {
          const match = error.message.match(/Could not find the '([^']+)' column/);
          if (match && match[1] && match[1] in cleanPayload) {
            delete cleanPayload[match[1]];
            continue;
          }
        }
        throw error;
      }
    } catch (err: any) {
      const rows = readLocalTable(table);
      rows.unshift(record);
      writeLocalTable(table, rows);
      return record;
    }
    return record;
  }

  async update(table: string, id: string, payload: Record<string, any>): Promise<any> {
    const now = new Date().toISOString();
    const updateData = { ...payload, updatedAt: now };
    const localRows = readLocalTable(table);
    const localIdx = localRows.findIndex((r: any) => String(r.id) === String(id));
    let updatedLocal: any = null;
    if (localIdx !== -1) {
      localRows[localIdx] = { ...localRows[localIdx], ...updateData };
      writeLocalTable(table, localRows);
      updatedLocal = localRows[localIdx];
    }

    try {
      const cleanPayload: Record<string, any> = { ...updateData };
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data, error } = await supabase
          .from(table)
          .update(cleanPayload)
          .eq('id', id)
          .select()
          .single();
        if (!error) return { ...updateData, ...data, ...(updatedLocal || {}) };
        if (isMissingTableError(error)) {
          return updatedLocal;
        }
        if (error.code === 'PGRST204' && error.message) {
          const match = error.message.match(/Could not find the '([^']+)' column/);
          if (match && match[1] && match[1] in cleanPayload) {
            delete cleanPayload[match[1]];
            continue;
          }
        }
        if (updatedLocal) return updatedLocal;
        throw error;
      }
    } catch {
      return updatedLocal;
    }
    return updatedLocal;
  }

  async remove(table: string, id: string): Promise<void> {
    try {
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error && !isMissingTableError(error)) {
        throw error;
      }
    } catch {
      // also clean local fallback below
    }
    const rows = readLocalTable(table);
    const filtered = rows.filter((r: any) => String(r.id) !== String(id));
    if (filtered.length !== rows.length) {
      writeLocalTable(table, filtered);
    }
  }

  async ensureSeededRoles(): Promise<any[]> {
    let existing = await this.list('roles');
    const byName = new Map<string, any>();
    for (const r of existing) {
      byName.set(String(r.name || '').trim().toLowerCase(), r);
    }

    let nextCodeNum = existing.length + 1;
    // 1. Insert only missing predefined system roles without duplicating existing ones
    for (const roleSeed of PREDEFINED_SYSTEM_ROLES) {
      const key = roleSeed.name.trim().toLowerCase();
      if (!byName.has(key)) {
        const created = await this.insert('roles', {
          ...roleSeed,
          assignedUsers: [],
          createdBy: 'System',
          history: [
            {
              id: `hist-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              action: 'System Role Initialized',
              details: `${roleSeed.name} (${roleSeed.category})`,
              actor: 'System',
              timestamp: new Date().toISOString(),
            },
          ],
        });
        byName.set(key, created);
      }
    }

    // 2. Non-destructive enrichment for existing roles (preserves existing IDs, assignments & custom toggles)
    existing = await this.list('roles');
    for (const role of existing) {
      const nameStr = String(role.name || '').trim();
      const seedMatch =
        PREDEFINED_SYSTEM_ROLES.find((s) => s.name.toLowerCase() === nameStr.toLowerCase()) ||
        (LEGACY_ROLE_FALLBACKS[nameStr] as any);

      let changed = false;
      const patch: Record<string, any> = {};

      if (!role.roleCode) {
        patch.roleCode = seedMatch?.roleCode || `ROLE-${String(nextCodeNum++).padStart(3, '0')}`;
        changed = true;
      }
      if (!role.category) {
        patch.category = seedMatch?.category || (role.roleType === 'System' ? 'Management' : 'Custom');
        changed = true;
      }
      if (role.priority === undefined || role.priority === null) {
        patch.priority = seedMatch?.priority ?? (role.roleType === 'System' ? 60 : 40);
        changed = true;
      }
      if (role.reportingLevel === undefined) {
        patch.reportingLevel = seedMatch?.reportingLevel || 'Standard';
        changed = true;
      }
      if (role.department === undefined) {
        patch.department = seedMatch?.department || '';
        changed = true;
      }
      if (!role.financialPermissions) {
        patch.financialPermissions = normalizeFinancialPerms(undefined, nameStr, role.permissions);
        changed = true;
      }

      // Expand module matrix to include any newly added modules/actions without overwriting existing explicit keys
      const currentPerms = role.permissions && typeof role.permissions === 'object' ? role.permissions : {};
      const nextPerms: Record<string, any> = { ...currentPerms };
      let permsChanged = false;
      for (const mod of BMS_MODULE_CATALOG) {
        const existingMod = currentPerms[mod.id];
        const seedMod = seedMatch?.permissions?.[mod.id];
        if (!existingMod) {
          nextPerms[mod.id] = seedMod
            ? { ...seedMod }
            : normalizeModuleMatrix({})[mod.id];
          permsChanged = true;
        } else {
          const updatedMod: Record<string, boolean> = { ...existingMod };
          let modChanged = false;
          for (const act of mod.applicableActions) {
            if (updatedMod[act] === undefined) {
              updatedMod[act] = Boolean(seedMod?.[act]);
              modChanged = true;
            }
          }
          if (modChanged) {
            nextPerms[mod.id] = updatedMod;
            permsChanged = true;
          }
        }
      }
      if (permsChanged) {
        patch.permissions = nextPerms;
        changed = true;
      }

      if (changed) {
        await this.update('roles', role.id, patch);
      }
    }

    const finalRoles = await this.list('roles');
    return finalRoles.sort((a: any, b: any) => (Number(b.priority ?? 50) - Number(a.priority ?? 50)) || String(a.name || '').localeCompare(String(b.name || '')));
  }

  async ensureSeededDesignations(): Promise<any[]> {
    let existing = await this.list('designations');
    if (existing.length === 0) {
      for (const des of DEFAULT_DESIGNATIONS_SEED) {
        await this.insert('designations', {
          ...des,
          history: [{ id: `hist-${Date.now()}`, action: 'Designation Created', details: `${des.name} (${des.department})`, actor: 'System', timestamp: new Date().toISOString() }]
        });
      }
      existing = await this.list('designations');
    }
    return existing;
  }

  async logAccess(entry: {
    actor?: string;
    performedBy?: string;
    affectedEmployee?: string;
    role?: string;
    module: string;
    action: string;
    actionType?: string;
    target?: string;
    previousValue?: string;
    newValue?: string;
    details?: string;
    ipAddress?: string;
    status?: 'Allowed' | 'Denied';
    organizationId?: string;
  }) {
    try {
      await this.insert('access_logs', {
        activityCode: `ACT-${Math.floor(100000 + Math.random() * 900000)}`,
        actor: entry.actor || 'System',
        performedBy: entry.performedBy || entry.actor || 'System',
        affectedEmployee: entry.affectedEmployee || '',
        role: entry.role || 'ADMIN',
        module: entry.module,
        action: entry.action,
        actionType: entry.actionType || (entry.status === 'Denied' ? 'Access Denied' : 'Authorization'),
        target: entry.target || '',
        previousValue: entry.previousValue || '',
        newValue: entry.newValue || '',
        details: entry.details || '',
        ipAddress: entry.ipAddress || '',
        status: entry.status || 'Allowed',
        organizationId: entry.organizationId || 'default_org'
      });
    } catch {
      // Never crash callers on audit logging
    }
  }
}

export const enterpriseRepository = new EnterpriseRepository();
