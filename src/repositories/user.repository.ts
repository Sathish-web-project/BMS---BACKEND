import fs from 'fs';
import path from 'path';
import { supabase } from '../config/database';
import { User, Role } from '../types/auth.types';

const LOCAL_DB_DIR = path.join(process.cwd(), '.local-db');

export function readLocalProfiles(): Record<string, any> {
  try {
    if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    const filePath = path.join(LOCAL_DB_DIR, 'user_profiles.json');
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalProfiles(profiles: Record<string, any>) {
  try {
    if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    const filePath = path.join(LOCAL_DB_DIR, 'user_profiles.json');
    fs.writeFileSync(filePath, JSON.stringify(profiles, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist local user profiles:', err);
  }
}

export function setLocalProfileExtra(id: string, patch: Record<string, any>) {
  const safePatch = { ...patch };
  delete safePatch.password;
  delete safePatch.passwordHash;
  delete safePatch.passwordResetToken;
  const profiles = readLocalProfiles();
  profiles[id] = {
    ...(profiles[id] || {}),
    ...safePatch,
    updatedAt: new Date().toISOString(),
  };
  writeLocalProfiles(profiles);
}

export function deleteLocalProfileExtra(id: string) {
  const profiles = readLocalProfiles();
  if (id in profiles) {
    delete profiles[id];
    writeLocalProfiles(profiles);
  }
}

export class UserRepository {
  async findByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .ilike('email', normalized)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    const extra = readLocalProfiles()[data.id] || {};
    return {
      ...extra,
      ...data,
      phone: data.phone || extra.phone || '',
      timezone: data.timezone || extra.timezone || 'Indian Standard Time (IST)',
      displayRole: extra.displayRole || data.displayRole,
      avatar: data.avatar || extra.avatar || null,
      id: data.id
    } as User;
  }

  async findById(id: string): Promise<User | null> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', id)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    const extra = readLocalProfiles()[data.id] || {};
    return {
      ...extra,
      ...data,
      phone: data.phone || extra.phone || '',
      timezone: data.timezone || extra.timezone || 'Indian Standard Time (IST)',
      displayRole: extra.displayRole || data.displayRole,
      avatar: data.avatar || extra.avatar || null,
      id: data.id
    } as User;
  }

  async update(id: string, data: Partial<User> & Record<string, any>): Promise<void> {
    const cleanPayload: Record<string, any> = {
      ...data,
      updatedAt: new Date().toISOString()
    };

    for (let attempt = 0; attempt < 10; attempt++) {
      const { error } = await supabase
        .from('users')
        .update(cleanPayload)
        .eq('id', id);
      if (!error) break;
      if (error.code === 'PGRST204' && error.message) {
        const match = error.message.match(/Could not find the '([^']+)' column/);
        if (match && match[1] && match[1] in cleanPayload) {
          delete cleanPayload[match[1]];
          continue;
        }
      }
      throw error;
    }

    const profiles = readLocalProfiles();
    profiles[id] = {
      ...(profiles[id] || {}),
      ...data,
      updatedAt: new Date().toISOString()
    };
    writeLocalProfiles(profiles);
  }

  async create(user: Omit<User, 'id' | 'createdAt' | 'updatedAt'>): Promise<User> {
    const cleanPayload: Record<string, any> = {
      ...user,
      email: String(user.email || '').trim().toLowerCase(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    for (let attempt = 0; attempt < 15; attempt++) {
      const { data, error } = await supabase
        .from('users')
        .insert([cleanPayload])
        .select()
        .single();
      if (!error) return data as User;
      if (error.code === 'PGRST204' && error.message) {
        const match = error.message.match(/Could not find the '([^']+)' column/);
        if (match && match[1] && match[1] in cleanPayload) {
          delete cleanPayload[match[1]];
          continue;
        }
      }
      throw error;
    }
    throw new Error('Failed to create user record in database');
  }
}

export const userRepository = new UserRepository();
