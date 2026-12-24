/**
 * The event of the `action-plans` kernel module (ADR 0012), published inside every command that
 * changes a plan, its actions or its Plan Updates, so an Origin Kind's area follows its plans from
 * its own composition file (climate keeps `climate.action_plan.changed.v1` as a read over it):
 *
 * - `action-plans.plan.changed.v1`: the plan's id, Origin Kind and reference, and its state now.
 *   References only, never text.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineEventType } from '../outbox';
import { PLAN_STATES } from './schema';

export const planChanged = defineEventType('action-plans.plan.changed.v1', z.object({
  planId: Id.schema,
  originKind: z.string(),
  originRef: z.string(),
  state: z.enum(PLAN_STATES),
}));
