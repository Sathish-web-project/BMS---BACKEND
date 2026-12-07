import { z } from 'zod';
import { LeadStatus } from '../types/crm.types';

export const leadSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).optional(),
    firstName: z.string().trim().optional(),
    lastName: z.string().trim().optional(),
    email: z.string().trim().email().optional(),
    phone: z.string().optional(),
    company: z.string().optional(),
    source: z.string().optional(),
    status: z.string().optional(),
    score: z.coerce.number().min(0).max(100).optional(),
    priority: z.enum(['Low', 'Medium', 'High']).optional(),
    notes: z.string().optional(),
    assigneeId: z.string().optional(),
    type: z.string().optional(),
    projectType: z.string().optional(),
    message: z.string().optional(),
    documentAvailable: z.union([z.boolean(), z.string()]).optional(),
    documentUrl: z.string().optional(),
    documentName: z.string().optional(),
    organizationId: z.string().optional(),
    value: z.coerce.number().optional(),
    budget: z.string().optional()
  })
});

export const companySchema = z.object({
  body: z.object({
    name: z.string().min(1),
    website: z.string().url().optional(),
    industry: z.string().optional(),
    revenue: z.number().min(0).optional()
  })
});

export const contactSchema = z.object({
  body: z.object({
    firstName: z.string().trim().min(1),
    lastName: z.string().trim().optional(),
    email: z.string().trim().email(),
    phone: z.string().trim().optional(),
    serviceDomain: z.string().trim().optional(),
    title: z.string().trim().optional(),
    status: z.string().trim().optional(),
    companyId: z.string().optional()
  })
});

export const dealSchema = z.object({
  body: z.object({
    title: z.string().min(1),
    value: z.number().min(0),
    probability: z.number().min(0).max(100).optional().default(0),
    stage: z.nativeEnum(LeadStatus).optional(),
    companyId: z.string().optional()
  })
});
