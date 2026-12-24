/**
 * Route inputs of the group, as zod schemas of the operations' inputs. A lens is never taken from
 * the request: each route fixes it (`withLens`), so a For me route can only read the viewer's own.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { Lens } from '../entitlements/access';
import { SETTLEMENT_REASON_CLASSES } from './ports';

const period = z.object({ startsOn: LocalDate.schema, endsOn: LocalDate.schema });

const student = z.object({
  underAge: z.boolean(),
  schoolHolidays: z.array(z.object({ from: LocalDate.schema, to: LocalDate.schema })).max(12).nullable(),
}).nullable();

const choices = {
  periods: z.array(period).min(1).max(6),
  soldDays: z.number().int().min(0).max(366).optional(),
  soldWithPeriod: z.number().int().min(1).max(6).optional(),
  soldRequestedOn: LocalDate.schema.nullish(),
  thirteenthAdvance: z.boolean().optional(),
  student: student.optional(),
  note: z.string().max(1000).nullish(),
};

export const exceptionDecision = z.object({
  code: z.string().min(1).max(80),
  periodIndex: z.number().int().min(0).nullable(),
  reason: z.string().min(1).max(1000),
  evidenceDocumentId: Id.schema.nullish(),
});

/** Adds the route's lens to a schema's output. */
export function withLens<T extends z.ZodRawShape>(shape: T, lens: Lens) {
  return z.object(shape).transform(value => ({ ...value, lens }));
}

export const programVacationInput = z.object({
  relationshipId: Id.schema,
  lotId: Id.schema,
  ...choices,
  noticeOn: LocalDate.schema.nullish(),
  exceptions: z.array(exceptionDecision).max(20).optional(),
});

export const proposeVacationInput = z.object({
  relationshipId: Id.schema,
  lotId: Id.schema,
  ...choices,
  submit: z.boolean().optional(),
});

export const submitProposalInput = z.object({ programmingId: Id.schema, ...choices });

export const programmingRef = z.object({ programmingId: Id.schema });

export const withdrawInput = z.object({ programmingId: Id.schema, reason: z.string().max(500).nullish() });

export const recordExceptionInput = z.object({ programmingId: Id.schema, exceptions: z.array(exceptionDecision).min(1).max(20) });

export const confirmInput = z.object({
  programmingId: Id.schema,
  noticeOn: LocalDate.schema.nullish(),
  exceptions: z.array(exceptionDecision).max(20).optional(),
});

export const issueNoticeInput = z.object({ programmingId: Id.schema, noticeOn: LocalDate.schema.nullish() });

export const cancelInput = z.object({ programmingId: Id.schema, reason: z.string().min(1).max(500) });

export const electInput = z.object({ relationshipId: Id.schema, requestedOn: LocalDate.schema.nullish() });

export const electionRef = z.object({ electionId: Id.schema });

export const openingInput = z.object({
  relationshipId: Id.schema,
  regimeCode: z.string().min(1).max(40),
  sequence: z.number().int().min(1).max(200),
  earnFrom: LocalDate.schema,
  daysTaken: z.number().int().min(0).max(366),
  daysSold: z.number().int().min(0).max(366),
  unjustifiedAbsences: z.number().int().min(0).max(366),
});

export const settlementInput = z.object({
  relationshipId: Id.schema,
  legalEnd: LocalDate.schema,
  reasonClass: z.enum(SETTLEMENT_REASON_CLASSES),
  asOf: LocalDate.schema.nullish(),
});

export const terminationCheckInput = z.object({ relationshipId: Id.schema, lastDay: LocalDate.schema });

export const relationshipShape = { relationshipId: Id.schema };

export const detailShape = { id: Id.schema };

export const scopeShape = { legalEntityId: Id.schema.nullish(), unitId: Id.schema.nullish() };

export const boardShape = { ...scopeShape, from: LocalDate.schema, to: LocalDate.schema };

export const previewShape = {
  relationshipId: Id.schema,
  lotId: Id.schema,
  door: z.enum(['proposal', 'employer']),
  periods: z.array(period).min(1).max(6),
  soldDays: z.coerce.number().int().min(0).max(366).optional(),
  noticeOn: LocalDate.schema.nullish(),
  student: student.optional(),
};

export const worklistQuery = z.object({ legalEntityId: Id.schema.nullish() });

export const empty = z.object({});
