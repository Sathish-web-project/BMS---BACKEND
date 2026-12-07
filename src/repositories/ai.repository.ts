import { enterpriseRepository } from './enterprise.repository';

export interface AIConversation {
  id?: string;
  title: string;
  category?: string;
  pinned?: boolean;
  organizationId: string;
  userId?: string;
  lastMessage?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AIChatMessage {
  id?: string;
  conversationId?: string;
  role: 'user' | 'assistant';
  content: string;
  time: string;
  organizationId: string;
  userId?: string;
  proposedAction?: any;
  actionStatus?: 'pending' | 'executed' | 'cancelled';
  mode?: 'openai' | 'crm-engine';
  feedback?: 'helpful' | 'not_helpful' | null;
  attachments?: Array<{ name: string; size?: number; summary?: string }>;
  createdAt?: string;
}

export class AIRepository {
  async getConversations(orgId: string, userId?: string): Promise<AIConversation[]> {
    const convs = await enterpriseRepository.list('aiconversations', 'updatedAt');
    const scoped = (convs || []).filter(
      (c: any) =>
        (!c.organizationId || c.organizationId === orgId) &&
        (!userId || !c.userId || c.userId === userId)
    );

    if (scoped.length === 0) {
      const legacyMsgs = await this.getMessages(orgId);
      if (legacyMsgs.length > 0) {
        const last = legacyMsgs[legacyMsgs.length - 1];
        const created = await this.createConversation({
          id: `legacy-${orgId}`,
          title: 'General CRM Workspace',
          category: 'Business Intelligence',
          pinned: false,
          organizationId: orgId,
          userId,
          lastMessage: String(last.content || '').slice(0, 100)
        });
        // Tag legacy messages that had no conversationId so switching stays consistent
        await Promise.all(
          legacyMsgs
            .filter((m) => !m.conversationId && m.id)
            .map((m) => enterpriseRepository.update('aichats', String(m.id), { conversationId: created.id }))
        );
        return [created];
      }
    }

    return scoped.sort((a: any, b: any) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
    });
  }

  async createConversation(data: AIConversation): Promise<AIConversation> {
    const now = new Date().toISOString();
    return enterpriseRepository.insert('aiconversations', {
      title: data.title || 'New Conversation',
      category: data.category || 'Business Intelligence',
      pinned: Boolean(data.pinned),
      organizationId: data.organizationId,
      userId: data.userId || '',
      lastMessage: data.lastMessage || '',
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      ...(data.id ? { id: data.id } : {})
    });
  }

  async updateConversation(id: string, orgId: string, patch: Partial<AIConversation>): Promise<AIConversation | null> {
    const existing = await enterpriseRepository.getById('aiconversations', id);
    if (!existing || (existing.organizationId && existing.organizationId !== orgId)) {
      return null;
    }
    return enterpriseRepository.update('aiconversations', id, {
      ...patch,
      updatedAt: new Date().toISOString()
    });
  }

  async deleteConversation(id: string, orgId: string): Promise<boolean> {
    const existing = await enterpriseRepository.getById('aiconversations', id);
    if (!existing || (existing.organizationId && existing.organizationId !== orgId)) {
      return false;
    }
    await this.clearConversationMessages(id, orgId);
    await enterpriseRepository.remove('aiconversations', id);
    return true;
  }

  async clearConversationMessages(conversationId: string, orgId: string): Promise<void> {
    const rows = await enterpriseRepository.list('aichats');
    const targets = (rows || []).filter(
      (r: any) =>
        (!r.organizationId || r.organizationId === orgId) &&
        String(r.conversationId || '') === String(conversationId)
    );
    await Promise.all(targets.filter((t: any) => t.id).map((t: any) => enterpriseRepository.remove('aichats', String(t.id))));
    await this.updateConversation(conversationId, orgId, { lastMessage: '' });
  }

  async getMessages(orgId: string, conversationId?: string): Promise<AIChatMessage[]> {
    const rows = await enterpriseRepository.list('aichats');
    return (rows || [])
      .filter((r: any) => {
        if (r.organizationId && r.organizationId !== orgId) return false;
        if (conversationId) {
          return String(r.conversationId || '') === String(conversationId);
        }
        return true;
      })
      .sort((a: any, b: any) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  }

  async saveMessage(data: AIChatMessage): Promise<AIChatMessage> {
    const saved = await enterpriseRepository.insert('aichats', data);
    if (data.conversationId) {
      await enterpriseRepository.update('aiconversations', data.conversationId, {
        lastMessage: String(data.content || '').replace(/[#*_`]/g, '').slice(0, 120),
        updatedAt: new Date().toISOString()
      });
    }
    return saved;
  }

  async updateMessage(id: string, orgId: string, patch: Partial<AIChatMessage>): Promise<AIChatMessage | null> {
    const existing = await enterpriseRepository.getById('aichats', id);
    if (!existing || (existing.organizationId && existing.organizationId !== orgId)) {
      return null;
    }
    return enterpriseRepository.update('aichats', id, patch);
  }
}

export const aiRepository = new AIRepository();
