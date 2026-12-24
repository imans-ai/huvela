/**
 * The shapes the Opening routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { STAGE_KINDS } from '../configuration/domain/model';
import { CRITERION_KINDS, DECISION_RIGHTS, OPENING_STATES, TEAM_ROLES } from './domain/model';
import { AFFIRMATIVE_MODES } from './schema';

export const nothing = z.object({});
export const byId = z.object({ id: Id.schema });
export const decisionRightInput = z.object({ id: Id.schema, decisionRight: z.enum(DECISION_RIGHTS) });
export const withReason = z.object({ id: Id.schema, reason: z.string().trim().max(1000) });

const member = z.object({ personId: Id.schema, role: z.enum(TEAM_ROLES), lead: z.boolean() });

export const openInput = z.object({
  requisitionId: Id.schema,
  title: z.string().trim().max(160).nullish(),
  templateId: Id.schema,
  confidential: z.boolean().optional(),
  identityHiddenUntil: z.enum(STAGE_KINDS).nullable().optional(),
  affirmativeMode: z.enum(AFFIRMATIVE_MODES).optional(),
  targetGroups: z.array(z.string()).max(20).optional(),
  members: z.array(member).max(40).optional(),
});

export const teamInput = z.object({ id: Id.schema, members: z.array(member).max(40), effectiveOn: LocalDate.schema.optional() });

export const stagesInput = z.object({
  id: Id.schema,
  stages: z.array(z.object({
    id: Id.schema.nullish(),
    kind: z.enum(STAGE_KINDS),
    name: z.string().trim().max(80),
    expectedDays: z.number().int().nullish(),
  })).max(30),
});

export const criteriaInput = z.object({
  id: Id.schema,
  criteria: z.array(z.object({
    id: Id.schema.nullish(),
    name: z.string().trim().max(160),
    description: z.string().trim().max(1000).nullish(),
    kind: z.enum(CRITERION_KINDS),
    monthsInActivity: z.number().int().nullish(),
    competencyId: Id.schema.nullish(),
  })).max(40),
});

export const listQuery = z.object({
  state: z.enum(OPENING_STATES).optional(),
  search: z.string().trim().max(120).optional(),
});

export const searchQuery = z.object({ search: z.string().trim().max(120) });
