/**
 * The shapes the `action-plans` routes accept, as zod schemas (the screens mirror them). Shape only:
 * the commands check every rule. A plan is drafted by its Origin Kind's area, inside its own
 * command, so no route drafts one.
 */
import { z } from 'zod';
import { listOfText, listParams } from '../http';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { PLAN_OUTCOMES, UPDATE_STATUSES } from './schema';

export const empty = z.object({});

export const plansQuery = z.object({
  ...listParams,
  status: z.enum(['open', 'closed', 'all']).optional(),
  origins: listOfText,
});

export const planQuery = z.object({ planId: Id.schema });

export const ownerSearch = z.object({ planId: Id.schema, text: z.string().max(100) });

export const actionQuery = z.object({ actionId: Id.schema });

export const addActionInput = z.object({
  planId: Id.schema,
  title: z.string().trim().min(1).max(200),
  ownerPersonId: Id.schema,
  dueOn: LocalDate.schema,
});

export const rescheduleInput = z.object({
  actionId: Id.schema,
  dueOn: LocalDate.schema,
  reason: z.string().trim().max(2000).nullish(),
});

export const dropInput = z.object({ actionId: Id.schema, reason: z.string().trim().min(1).max(2000) });

export const updateInput = z.object({
  planId: Id.schema,
  status: z.enum(UPDATE_STATUSES),
  note: z.string().trim().min(1).max(2000),
});

export const closeInput = z.object({
  planId: Id.schema,
  outcome: z.enum(PLAN_OUTCOMES),
  reason: z.string().trim().max(2000).nullish(),
});
