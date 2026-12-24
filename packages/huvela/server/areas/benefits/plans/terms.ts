import { z } from 'zod';
import { relationshipPredicatesSchema } from '../../../kernel/people-port';

export const BENEFIT_KINDS = ['transport', 'meal', 'food', 'health', 'dental', 'life_insurance', 'private_pension', 'childcare', 'wellbeing', 'education', 'other'] as const;
export const DELIVERIES = ['card', 'provider', 'reimbursement', 'in_kind'] as const;
export const SOURCES = ['law', 'collective_clause', 'policy', 'contract'] as const;
export const ENROLMENT_MODES = ['self_service', 'hr_only', 'automatic', 'offer_required'] as const;
export const COUNTING_RULES = ['planned_working_days', 'planned_presential_days', 'calendar_days', 'fixed_monthly', 'manual'] as const;
export const DAY_EXCLUSIONS = ['vacation', 'leave', 'unjustified_absence', 'justified_absence', 'holiday'] as const;

const amount = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
export const planTermsSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  options: z.array(z.strictObject({
    code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    name: z.string().trim().min(1).max(160),
    employer: amount,
    employee: amount,
    parameter: z.enum(['meal_daily_value', 'food_monthly_value', 'childcare_cap']).optional(),
    requiresApproval: z.boolean().optional(),
  })).min(1).max(40).refine(options => new Set(options.map(option => option.code)).size === options.length),
  predicateGroups: z.array(relationshipPredicatesSchema).max(20).optional(),
  exclusions: z.array(z.enum(DAY_EXCLUSIONS)).optional(),
  waitingDays: z.number().int().min(0).max(3660).optional(),
  providerId: z.uuid().optional(),
  contractReference: z.string().trim().min(1).max(160).optional(),
  contributionElement: z.string().regex(/^[a-z][a-z0-9_]+$/).optional(),
});

export type PlanTerms = z.infer<typeof planTermsSchema>;
