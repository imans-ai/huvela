/**
 * The shapes the `cycles` routes accept, as zod schemas. Shape only: the eligibility predicates and
 * every rule are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const nothing = z.object({});

const rule = z.object({
  predicates: z.array(z.record(z.string(), z.unknown())).max(40).optional(),
  admittedOnOrBefore: LocalDate.schema.nullish(),
  include: z.array(Id.schema).max(500).optional(),
  exclude: z.array(Id.schema).max(500).optional(),
});

export const previewInput = z.object({ rule: rule.optional(), referenceDate: LocalDate.schema });

export const cycleDraftInput = z.object({
  name: z.string().max(120),
  templateVersionId: Id.schema,
  period: z.object({ from: LocalDate.schema, to: LocalDate.schema }),
  referenceDate: LocalDate.schema,
  schedule: z.object({
    answeringDue: LocalDate.schema,
    answeringCutoff: LocalDate.schema.nullish(),
    conclusionDue: LocalDate.schema,
    releaseFrom: LocalDate.schema,
    releaseUntil: LocalDate.schema,
  }),
  rule: rule.optional(),
  timeZone: z.string().max(64).nullish(),
});

export const cycleDraftChange = cycleDraftInput.extend({ cycleId: Id.schema });

export const cycleRef = z.object({ cycleId: Id.schema });

export const launchInput = z.object({ cycleId: Id.schema, previewHash: z.string().max(128) });

export const cancelInput = z.object({ cycleId: Id.schema, reason: z.string().max(1000) });
