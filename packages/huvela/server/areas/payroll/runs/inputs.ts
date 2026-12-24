/** The shapes the `runs` group's routes accept. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { RUN_STATES } from './domain/lifecycle';

export const boardQuery = z.object({
  legalEntityId: Id.schema.optional(),
  individual: z.coerce.boolean().optional(),
  state: z.enum(RUN_STATES).optional(),
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
});

export const runRef = z.object({ runId: Id.schema });

export const runPersonRef = z.object({ runId: Id.schema, relationshipId: Id.schema });

export const kindsQuery = z.object({ legalEntityId: Id.schema.optional(), date: LocalDate.schema.optional() });

export const openInput = z.object({
  legalEntityId: Id.schema,
  payScheduleId: Id.schema,
  periodDate: LocalDate.schema,
  runKind: z.string().min(1).max(40),
  relationshipId: Id.schema.nullish(),
  triggerRef: z.string().max(120).nullish(),
});

export const reasonInput = z.object({ runId: Id.schema, reason: z.string().trim().min(1).max(1000) });
