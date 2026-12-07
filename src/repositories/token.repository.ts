import { supabase } from '../config/database';
import { RefreshToken, LoginHistory, UserSession } from '../types/auth.types';

export class TokenRepository {
  async createRefreshToken(data: Omit<RefreshToken, 'id' | 'createdAt'>): Promise<RefreshToken> {
    const tokenPayload = {
      ...data,
      createdAt: new Date().toISOString(),
    };
    const { data: newRecord, error } = await supabase
      .from('refresh_tokens')
      .insert([tokenPayload])
      .select()
      .single();
    if (error) throw error;
    return newRecord as RefreshToken;
  }

  async findRefreshToken(tokenStr: string): Promise<RefreshToken | null> {
    const { data, error } = await supabase
      .from('refresh_tokens')
      .select('*')
      .eq('token', tokenStr)
      .limit(1)
      .maybeSingle();
      
    if (error) return null;
    return data as RefreshToken | null;
  }

  async revokeRefreshToken(tokenStr: string): Promise<void> {
    const { error } = await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('token', tokenStr);
    if (error) throw error;
  }

  async revokeAllUserTokens(userId: string): Promise<void> {
    const { error } = await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('userId', userId)
      .eq('revoked', false);
    if (error) throw error;
  }

  async recordLoginHistory(data: Omit<LoginHistory, 'id' | 'createdAt'>): Promise<void> {
    const historyPayload = {
      ...data,
      createdAt: new Date().toISOString()
    };
    const { error } = await supabase
      .from('login_history')
      .insert([historyPayload]);
    if (error) throw error;
  }
}

export const tokenRepository = new TokenRepository();
