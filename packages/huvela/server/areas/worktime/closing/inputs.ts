/** Route inputs of the `closing` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { COMPETENCE_RULES, WAIVABLE_GATES } from './schema';

const optionalId = Id.schema.nullable().optional();

export const calendarInput = z.object({
  legalEntityId: Id.schema,
  establishmentId: optionalId,
  startDay: z.number().int().min(1).max(28),
  competenceRule: z.enum(COMPETENCE_RULES),
  reviewDays: z.number().int().min(0).max(31),
  closingDays: z.number().int().min(0).max(45),
  managerReviewGate: z.boolean().optional(),
  effectiveFrom: LocalDate.schema,
});

export const entityFilter = z.object({ legalEntityId: optionalId });

export const periodsInput = z.object({
  legalEntityId: optionalId,
  from: LocalDate.schema.nullable().optional(),
  to: LocalDate.schema.nullable().optional(),
  openOnly: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
});

export const periodRef = z.object({ timePeriodId: Id.schema });

export const progressInput = z.object({ timePeriodId: optionalId, legalEntityId: optionalId });

export const sheetIds = z.object({ sheetIds: z.array(Id.schema).min(1).max(500) });

export const sheetRef = z.object({ sheetId: Id.schema });

export const waiveInput = z.object({ gate: z.enum(WAIVABLE_GATES), reason: z.string().min(1).max(2000) });

export const reopenInput = z.object({ reason: z.string().min(1).max(2000) });

export const impactRef = z.object({ impactId: Id.schema });

export const resolveInput = z.object({
  resolution: z.enum(['reopen', 'carry', 'no_effect']),
  note: z.string().max(2000).nullable().optional(),
});

const SHEET_FILTER_STATES = ['open', 'ready', 'blocked', 'reviewed', 'closed', 'accepted', 'superseded', 'discarded'] as const;

export const sheetsInput = z.object({
  timePeriodId: optionalId,
  state: z.enum(SHEET_FILTER_STATES).nullable().optional(),
  establishmentId: optionalId,
});

export const impactsInput = z.object({ timePeriodId: optionalId });

export const myStatementsInput = z.object({ relationshipId: optionalId });

export const acknowledgeInput = z.object({ contentHash: z.string().min(1).max(200), locale: z.string().max(10).nullable().optional() });

export const contestInput = z.object({ day: LocalDate.schema.nullable().optional(), text: z.string().min(1).max(4000) });

export const waiveSheetInput = sheetRef.extend(waiveInput.shape);
export const reopenSheetInput = sheetRef.extend(reopenInput.shape);
export const resolveImpactInput = impactRef.extend(resolveInput.shape);
export const acknowledgeStatementInput = sheetRef.extend(acknowledgeInput.shape);
export const contestStatementInput = sheetRef.extend(contestInput.shape);
