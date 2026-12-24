/**
 * The shapes the `results` group's routes accept, as zod schemas. Shape only: every rule is checked
 * by the queries and commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

/** A list of finding kinds, as a repeated or comma-separated query parameter. */
const kinds = z.union([z.string(), z.array(z.string())]).optional().transform(value => (value === undefined ? undefined : (Array.isArray(value) ? value : value.split(',')).filter(Boolean)));
const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);

export const rangeQuery = z.object({
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
});

export const myDayQuery = z.object({
  date: LocalDate.schema,
  relationshipId: Id.schema.optional(),
});

export const reportDayQuery = z.object({
  relationshipId: Id.schema,
  date: LocalDate.schema,
});

export const boardQuery = z.object({
  date: LocalDate.schema.optional(),
});

export const attentionQuery = rangeQuery.extend({
  kinds,
});

export const exceptionsQuery = rangeQuery.extend({
  legalEntityId: Id.schema.optional(),
  kinds,
});

export const myStatementQuery = z.object({
  month,
  relationshipId: Id.schema.optional(),
});

export const reportStatementQuery = z.object({
  relationshipId: Id.schema,
  month,
});

const acknowledgement = z.object({
  relationshipId: Id.schema,
  items: z.array(z.object({
    date: LocalDate.schema,
    kind: z.string().min(1).max(64),
    anchor: z.string().min(1).max(200),
    fingerprint: z.string().max(4000),
  })).min(1).max(200),
  note: z.string().trim().max(1000).nullish(),
});

/** A manager's acknowledgement of a current report's findings. */
export const teamAcknowledgeInput = acknowledgement.transform(value => ({ ...value, lens: 'team' as const }));

/** A time specialist's acknowledgement of findings in their population. */
export const timeAcknowledgeInput = acknowledgement.transform(value => ({ ...value, lens: 'time' as const }));

/** An Overtime Authorisation asked before the fact. */
export const overtimeInput = z.object({
  relationshipId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema,
  maxSeconds: z.coerce.number().int().min(1).max(12 * 3600),
  reason: z.string().trim().min(1).max(1000),
});

export const withdrawOvertimeInput = z.object({ authorisationId: Id.schema });

const overtimeRange = rangeQuery;

export const myOvertimeQuery = overtimeRange.transform(value => ({ ...value, lens: 'me' as const }));
export const teamOvertimeQuery = overtimeRange.transform(value => ({ ...value, lens: 'team' as const }));
export const timeOvertimeQuery = overtimeRange.transform(value => ({ ...value, lens: 'time' as const }));
