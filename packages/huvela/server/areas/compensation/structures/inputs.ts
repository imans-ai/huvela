/**
 * The shapes the `structures` group's routes accept, as zod schemas (the screens mirror them in
 * their forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import {
  EVALUATION_METHODS, OFF_CYCLE_STATES, PAY_BASES, PLAN_INSTRUMENTS, PROMOTION_CRITERIA, RANGE_AUDIENCES, REFERENCE_MEASURES, SCOPE_KINDS, STEP_ENFORCEMENTS,
  type OffCycleState,
} from './schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const decimal = z.string().trim().regex(/^-?\d+(\.\d+)?$/);
const reason = optionalText(500);

export const onQuery = z.object({ on: LocalDate.schema.optional() });

export const listQuery = z.object({ on: LocalDate.schema.optional(), includeInactive: flag });

export const recordQuery = z.object({ id: Id.schema, on: LocalDate.schema.optional() });

export const idOnly = z.object({ id: Id.schema });

export const gradeInput = z.object({
  code: text(32),
  name: text(200),
  sort: z.number().int(),
  activeFrom: LocalDate.schema.nullish(),
  activeUntil: LocalDate.schema.nullish(),
});

export const gradeChange = gradeInput.extend({ id: Id.schema });

export const mappingInput = z.object({
  jobId: Id.schema,
  legalEntityId: Id.schema.nullish(),
  gradeId: Id.schema.nullable(),
  validFrom: LocalDate.schema,
  method: z.enum(EVALUATION_METHODS).optional(),
  result: optionalText(100),
  evaluatedOn: LocalDate.schema.nullish(),
  note: optionalText(2000),
  documentId: Id.schema.nullish(),
  kind: z.enum(['change', 'correction']).optional(),
  reason,
});

export const shortcutInput = z.object({ shortcut: z.enum(['per_level', 'per_job']), validFrom: LocalDate.schema });

export const payPlanInput = z.object({
  name: text(200),
  instrument: z.enum(PLAN_INSTRUMENTS),
  agreementClauseId: Id.schema.nullish(),
  adoptedOn: LocalDate.schema,
  promotionCriteria: z.enum(PROMOTION_CRITERIA),
  documentId: Id.schema.nullish(),
  visibleToEmployees: z.boolean().optional(),
  structureIds: z.array(Id.schema).max(50),
  note: optionalText(2000),
});

export const payPlanChange = payPlanInput.extend({ id: Id.schema });

const scope = z.object({
  legalEntityIds: z.array(Id.schema).min(1).max(50),
  establishmentIds: z.array(Id.schema).max(200),
  workLocationIds: z.array(Id.schema).max(200),
  kinds: z.array(z.enum(SCOPE_KINDS)).max(3),
});

export const structureInput = z.object({
  code: text(32),
  name: text(200),
  currency: z.string().trim().length(3),
  basis: z.enum(PAY_BASES),
  referenceWeeklyHours: decimal,
  monthlyDivisor: decimal.nullish(),
  paymentsPerYear: z.number().int().nullish(),
  referenceMeasure: z.enum(REFERENCE_MEASURES).optional(),
  stepEnforcement: z.enum(STEP_ENFORCEMENTS).optional(),
  scope,
});

export const structureChange = structureInput.extend({ id: Id.schema });

export const audiencesInput = z.object({ id: Id.schema, audiences: z.array(z.enum(RANGE_AUDIENCES)).max(5) });

export const retireInput = z.object({ id: Id.schema, on: LocalDate.schema, reason });

export const structuresQuery = z.object({ on: LocalDate.schema.optional(), includeRetired: flag });

const content = z.object({
  ranges: z.array(z.object({
    gradeId: Id.schema,
    min: decimal,
    midpoint: decimal,
    max: decimal,
    steps: z.array(z.object({ code: z.string().trim().min(1).max(16), value: decimal })).max(40),
  })).max(100),
});

const rounding = z.object({ places: z.number().int(), multiple: decimal.nullish() });

export const draftInput = z.object({
  structureId: Id.schema,
  name: text(200),
  validFrom: LocalDate.schema,
  content: content.nullish(),
});

export const draftChange = draftInput.extend({ id: Id.schema });

export const draftsQuery = z.object({ structureId: Id.schema.optional(), includeClosed: flag });

export const upliftInput = z.object({ id: Id.schema, percent: decimal, overrides: z.record(z.string(), decimal).optional(), rounding });

export const deriveInput = z.object({
  structureId: Id.schema,
  sourceStructureId: Id.schema,
  sourceOn: LocalDate.schema,
  factor: decimal,
  rounding,
  name: text(200),
  validFrom: LocalDate.schema,
});

export const simulateInput = z.object({ id: Id.schema, on: LocalDate.schema.nullish() });

export const discardInput = z.object({ id: Id.schema, reason });

export const publishInput = z.object({ id: Id.schema });

export const correctionInput = z.object({ id: Id.schema, from: LocalDate.schema, content, reason: text(500) });

export const compareQuery = z.object({ structureId: Id.schema, on: LocalDate.schema, withOn: LocalDate.schema });

export const proposedHireQuery = z.object({
  legalEntityId: Id.schema,
  establishmentId: Id.schema.optional(),
  workLocationId: Id.schema.optional(),
  kind: z.string().trim().min(1).max(32),
  jobId: Id.schema,
  weeklyHours: decimal.optional(),
  date: LocalDate.schema,
});
export const nothing = z.object({});

const record = z.record(z.string(), z.unknown());

const placement = z.object({
  stepCode: z.string().trim().max(16).nullish(),
  gradeOverride: z.object({ gradeId: Id.schema, reason: text(500) }).nullish(),
});

export const payReviewInput = z.object({
  relationshipId: Id.schema,
  type: z.enum(['hire', 'job_change', 'pay_change', 'transfer']),
  effectiveDate: LocalDate.schema,
  reasonCode: z.string().trim().max(64).nullish(),
  changes: record,
});

export const offCycleInput = z.object({
  relationshipId: Id.schema,
  effectiveDate: LocalDate.schema,
  reasonCode: z.string().trim().max(64).nullish(),
  basePay: record,
  payPlacement: placement.nullish(),
  justification: text(2000),
});

export const offCycleChange = offCycleInput.extend({ id: Id.schema });

export const offCycleQuery = z.object({ states: z.string().trim().max(200).optional().transform(value => (value ? value.split(',').filter((item): item is OffCycleState => (OFF_CYCLE_STATES as readonly string[]).includes(item)) : null)) });

export const withdrawOffCycleInput = z.object({ id: Id.schema, reason: text(500) });
