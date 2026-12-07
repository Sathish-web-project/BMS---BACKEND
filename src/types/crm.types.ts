export enum LeadStatus {
  NEW = 'NEW',
  CONTACTED = 'CONTACTED',
  QUALIFIED = 'QUALIFIED',
  PROPOSAL = 'PROPOSAL',
  NEGOTIATION = 'NEGOTIATION',
  WON = 'WON',
  LOST = 'LOST'
}

export interface Lead {
  id: string;
  firstName: string;
  lastName?: string;
  email?: string;
  phone?: string;
  source?: string;
  status: LeadStatus;
  score: number;
  notes?: string;
  organizationId: string;
  assigneeId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Company {
  id: string;
  name: string;
  website?: string;
  industry?: string;
  revenue?: number;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Contact {
  id: string;
  firstName: string;
  lastName?: string;
  email: string;
  phone?: string;
  companyId?: string;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Deal {
  id: string;
  title: string;
  value: number;
  probability: number;
  stage: LeadStatus; // Shares same stages as lead pipeline commonly
  forecastRevenue: number;
  companyId?: string;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
}
