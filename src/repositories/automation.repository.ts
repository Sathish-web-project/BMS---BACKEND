import { supabase } from '../config/database';

export interface WorkflowAutomation {
  id?: string;
  name: string;
  status: string;
  runs: number;
  success: number;
  description: string;
  nodes?: any[];
  organizationId: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export class AutomationRepository {
  async getAutomations(orgId: string): Promise<WorkflowAutomation[]> {
    const { data, error } = await supabase
      .from('automations')
      .select('*')
      .eq('organizationId', orgId)
      .order('createdAt', { ascending: false });
      
    if (error) throw error;
    return data as WorkflowAutomation[];
  }

  async createAutomation(data: WorkflowAutomation): Promise<WorkflowAutomation> {
    const now = new Date().toISOString();
    const payload = { 
      ...data, 
      createdAt: now, 
      updatedAt: now, 
      runs: data.runs || 0, 
      success: data.success || 100 
    };
    
    const { data: newRecord, error } = await supabase
      .from('automations')
      .insert([payload])
      .select()
      .single();
      
    if (error) throw error;
    return newRecord as WorkflowAutomation;
  }
}

export const automationRepository = new AutomationRepository();
