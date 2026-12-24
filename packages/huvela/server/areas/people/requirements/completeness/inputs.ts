/**
 * The shapes the group's routes accept, as zod schemas. Shape only: purposes are checked by the
 * group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export const personQuery = z.object({
  personId: Id.schema,
  purpose: z.string().trim().max(80).nullish(),
  on: LocalDate.schema.nullish(),
});

export const myQuery = z.object({
  purpose: z.string().trim().max(80).nullish(),
  on: LocalDate.schema.nullish(),
});

export const teamQuery = z.object({});

export const exemptInput = z.object({
  relationshipId: Id.schema,
  requirementKey: z.string().trim().min(1).max(200),
  purpose: z.string().trim().min(1).max(80),
  reason: z.string().max(1000),
  followUpBy: LocalDate.schema,
});

export const liftInput = z.object({
  exemptionId: Id.schema,
  reason: z.string().max(1000),
});
