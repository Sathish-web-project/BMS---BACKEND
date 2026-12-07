import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { supabase } from '../config/database';

const LOCAL_DB_DIR = path.join(process.cwd(), '.local-db');

function ensureLocalDir() {
  if (!fs.existsSync(LOCAL_DB_DIR)) {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  }
}

function readLocalWorkTable(table: string): Record<string, any>[] {
  ensureLocalDir();
  const filePath = path.join(LOCAL_DB_DIR, `${table}.json`);
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalWorkTable(table: string, rows: Record<string, any>[]) {
  ensureLocalDir();
  const filePath = path.join(LOCAL_DB_DIR, `${table}.json`);
  fs.writeFileSync(filePath, JSON.stringify(rows, null, 2), 'utf-8');
}

export class WorkRepository {
  private async safeInsert(table: string, payload: Record<string, any>) {
    const cleanPayload = { ...payload };
    try {
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data: newData, error } = await supabase
          .from(table)
          .insert([cleanPayload])
          .select()
          .single();
        if (!error) return { ...payload, ...newData };
        // Handle missing extended column gracefully (PGRST204)
        if (error.code === 'PGRST204' && error.message) {
          const match = error.message.match(/Could not find the '([^']+)' column/);
          if (match && match[1] && match[1] in cleanPayload) {
            delete cleanPayload[match[1]];
            continue;
          }
        }
        break;
      }
    } catch {
      // Fallback to local JSON store below
    }
    const localRecord = { id: payload.id || crypto.randomUUID(), ...payload };
    const rows = readLocalWorkTable(table);
    rows.unshift(localRecord);
    writeLocalWorkTable(table, rows);
    return localRecord;
  }

  private async safeUpdate(table: string, id: string, payload: Record<string, any>) {
    const localRows = readLocalWorkTable(table);
    const localIdx = localRows.findIndex((r) => String(r.id) === String(id));
    if (localIdx !== -1) {
      localRows[localIdx] = { ...localRows[localIdx], ...payload };
      writeLocalWorkTable(table, localRows);
      return localRows[localIdx];
    }

    const cleanPayload = { ...payload };
    try {
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data: updatedData, error } = await supabase
          .from(table)
          .update(cleanPayload)
          .eq('id', id)
          .select()
          .single();
        if (!error) return { ...payload, ...updatedData };
        if (error.code === 'PGRST204' && error.message) {
          const match = error.message.match(/Could not find the '([^']+)' column/);
          if (match && match[1] && match[1] in cleanPayload) {
            delete cleanPayload[match[1]];
            continue;
          }
        }
        break;
      }
    } catch {
      // Fallback below
    }
    const updatedLocal = { id, ...payload };
    localRows.unshift(updatedLocal);
    writeLocalWorkTable(table, localRows);
    return updatedLocal;
  }

  private async safeGetById(table: string, id: string) {
    const localMatch = readLocalWorkTable(table).find((r) => String(r.id) === String(id));
    if (localMatch) return localMatch;
    try {
      const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
      if (!error && data) return data;
    } catch {
      // ignore
    }
    return null;
  }

  private async safeDelete(table: string, id: string) {
    const localRows = readLocalWorkTable(table);
    const filtered = localRows.filter((r) => String(r.id) !== String(id));
    if (filtered.length !== localRows.length) {
      writeLocalWorkTable(table, filtered);
    }
    try {
      await supabase.from(table).delete().eq('id', id);
    } catch {
      // ignore RLS / missing table on fallback rows
    }
  }

  // Tasks
  private computeIsOverdue(task: any): boolean {
    const status = String(task.status || 'To Do');
    if (status === 'Completed' || status.toLowerCase() === 'completed') return false;
    if (!task.dueDate) return false;
    const dueStr = typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)
      ? `${task.dueDate}T23:59:59`
      : task.dueDate;
    const due = new Date(dueStr);
    if (Number.isNaN(due.getTime())) return false;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return due < todayStart;
  }

  private async safeSelectAll(table: string) {
    const localRows = readLocalWorkTable(table);
    let remoteRows: Record<string, any>[] = [];
    try {
      const first = await supabase.from(table).select('*').order('createdAt', { ascending: false });
      if (!first.error) {
        remoteRows = first.data || [];
      } else if (first.error.code === '42703') {
        const second = await supabase.from(table).select('*').order('created_at', { ascending: false });
        if (!second.error) {
          remoteRows = second.data || [];
        } else {
          const third = await supabase.from(table).select('*');
          if (!third.error) remoteRows = third.data || [];
        }
      }
    } catch {
      // use local fallback cleanly
    }
    const byId = new Map<string, Record<string, any>>();
    for (const r of remoteRows) byId.set(String(r.id), r);
    for (const l of localRows) byId.set(String(l.id), l);
    return Array.from(byId.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }

  async getTasks() {
    const data = await this.safeSelectAll('tasks');
    return (data || []).map((t: any) => ({
      ...t,
      isOverdue: this.computeIsOverdue(t)
    }));
  }

  async getTaskById(id: string) {
    const data = await this.safeGetById('tasks', id);
    return data ? { ...data, isOverdue: this.computeIsOverdue(data) } : null;
  }

  async createTask(data: any) {
    const now = new Date().toISOString();
    const isOverdue = this.computeIsOverdue(data);
    const initialHistory = Array.isArray(data.history) && data.history.length > 0
      ? data.history
      : [{ action: 'Task created', details: `Status: ${data.status || 'To Do'} • Priority: ${data.priority || 'Medium'}`, timestamp: now }];
    const saved = await this.safeInsert('tasks', {
      ...data,
      isOverdue,
      history: initialHistory,
      createdAt: now,
      updatedAt: now
    });
    return { ...saved, isOverdue };
  }

  async updateTask(id: string, data: any) {
    const existing = await this.getTaskById(id);
    const merged = { ...(existing || {}), ...data };
    const isOverdue = this.computeIsOverdue(merged);
    const updated = await this.safeUpdate('tasks', id, {
      ...data,
      isOverdue,
      updatedAt: new Date().toISOString()
    });
    return { ...updated, isOverdue };
  }

  async deleteTask(id: string) {
    await this.safeDelete('tasks', id);
  }

  // Meetings
  async getMeetings() {
    return this.safeSelectAll('meetings');
  }

  async getMeetingById(id: string) {
    return this.safeGetById('meetings', id);
  }

  async createMeeting(data: any) {
    const now = new Date().toISOString();
    const initialHistory = Array.isArray(data.history) && data.history.length > 0
      ? data.history
      : [{ action: 'Meeting scheduled', details: `Status: ${data.status || 'Scheduled'}`, timestamp: now }];
    return this.safeInsert('meetings', {
      ...data,
      history: initialHistory,
      createdAt: now,
      updatedAt: now
    });
  }

  async updateMeeting(id: string, data: any) {
    return this.safeUpdate('meetings', id, {
      ...data,
      updatedAt: new Date().toISOString()
    });
  }

  async deleteMeeting(id: string) {
    await this.safeDelete('meetings', id);
  }

  // Projects
  private computeProjectDelayed(project: any): boolean {
    const status = String(project.status || 'Active');
    if (status === 'Completed' || status === 'Cancelled') return false;
    if (status === 'Delayed') return true;
    const deadline = project.dueDate || project.deadline;
    if (!deadline) return false;
    const dueStr = typeof deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(deadline)
      ? `${deadline}T23:59:59`
      : deadline;
    const due = new Date(dueStr);
    if (Number.isNaN(due.getTime())) return false;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return due < todayStart;
  }

  async getProjects() {
    const data = await this.safeSelectAll('projects');
    return (data || []).map((p: any) => ({
      ...p,
      isDelayed: this.computeProjectDelayed(p)
    }));
  }

  async getProjectById(id: string) {
    const data = await this.safeGetById('projects', id);
    return data ? { ...data, isDelayed: this.computeProjectDelayed(data) } : null;
  }

  async createProject(data: any) {
    const now = new Date().toISOString();
    const projectCode = data.projectCode || `PRJ-${Math.floor(1000 + Math.random() * 9000)}`;
    const isDelayed = this.computeProjectDelayed(data);
    const initialHistory = Array.isArray(data.history) && data.history.length > 0
      ? data.history
      : [{
          id: `hist-${Date.now()}`,
          action: 'Project Created',
          details: `Status: ${data.status || 'Active'} • Manager: ${data.projectManager || 'Admin'}`,
          actor: data.actor || data.projectManager || 'Admin',
          timestamp: now
        }];
    const saved = await this.safeInsert('projects', {
      ...data,
      projectCode,
      history: initialHistory,
      createdAt: now,
      updatedAt: now
    });
    return { ...saved, projectCode, isDelayed };
  }

  async updateProject(id: string, data: any) {
    const existing = await this.getProjectById(id);
    const merged = { ...(existing || {}), ...data };
    const isDelayed = this.computeProjectDelayed(merged);
    const updated = await this.safeUpdate('projects', id, {
      ...data,
      updatedAt: new Date().toISOString()
    });
    return { ...updated, isDelayed };
  }

  async deleteProject(id: string) {
    await this.safeDelete('projects', id);
  }

  async updateProjectPhase(id: string, phase: string) {
    return this.safeUpdate('projects', id, {
      phase,
      updatedAt: new Date().toISOString()
    });
  }
}

export const workRepository = new WorkRepository();
