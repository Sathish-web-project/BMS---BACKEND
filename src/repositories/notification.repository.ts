import { supabase } from '../config/database';

export interface Notification {
  id?: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  organizationId: string;
  createdAt?: Date;
}

export class NotificationRepository {
  async getNotifications(orgId: string): Promise<Notification[]> {
    const first = await supabase
      .from('notifications')
      .select('*')
      .eq('organizationId', orgId)
      .order('createdAt', { ascending: false })
      .limit(50);
    if (!first.error) return (first.data || []) as Notification[];
    if (first.error.code === '42703') {
      const fallback = await supabase.from('notifications').select('*').limit(50);
      if (!fallback.error) return (fallback.data || []) as Notification[];
    }
    return [];
  }

  async markAsRead(id: string, orgId: string, read = true): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .update({ read })
      .eq('id', id)
      .eq('organizationId', orgId);

    if (error) throw error;
  }

  async deleteNotification(id: string, orgId: string): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('id', id)
      .eq('organizationId', orgId);

    if (error) throw error;
  }

  async createNotification(data: Notification): Promise<Notification> {
    const payload = {
      ...data,
      createdAt: new Date().toISOString()
    };

    const { data: newRecord, error } = await supabase
      .from('notifications')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;
    return newRecord as Notification;
  }
}

export const notificationRepository = new NotificationRepository();
