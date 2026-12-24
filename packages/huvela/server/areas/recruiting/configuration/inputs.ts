/**
 * The shapes the configuration routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { CLOSE_OUTCOMES, REASON_CLASSES, REQUISITION_APPROVAL, STAGE_KINDS } from './domain/model';
import { INTERNAL_POSTING_SCOPES } from './schema';

export const nothing = z.object({});

export const settingsInput = z.object({ requisitionApproval: z.enum(REQUISITION_APPROVAL), internalPostingScope: z.enum(INTERNAL_POSTING_SCOPES).optional(),
  planEnforcement: z.enum(['off', 'warn', 'require']).optional(), confidentialByDefault: z.boolean().optional(), identityHiddenUntil: z.enum(STAGE_KINDS).nullable().optional(),
});

export const stageInput = z.object({
  kind: z.enum(STAGE_KINDS),
  name: z.string().trim().max(80),
  expectedDays: z.number().int().nullish(),
});

export const pipelineTemplateInput = z.object({
  id: Id.schema.nullish(),
  name: z.string().trim().max(120),
  description: z.string().trim().max(500).nullish(),
  active: z.boolean().optional(),
  stages: z.array(stageInput).max(30),
});

export const closeReasonInput = z.object({
  id: Id.schema.nullish(),
  code: z.string().trim().max(60).nullish(),
  name: z.string().trim().max(120).nullish(),
  outcome: z.enum(CLOSE_OUTCOMES).nullish(),
  reasonClass: z.enum(REASON_CLASSES).nullish(),
  requiresNote: z.boolean().optional(),
  active: z.boolean().optional(),
});

export const legalEntityInput = z.object({ legalEntityId: Id.schema });
