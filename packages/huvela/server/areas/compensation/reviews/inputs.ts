/**
 * The shapes the `reviews` group's routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { FUNDING_METHODS, OVER_BUDGET_MODES } from './domain/budget';
import { ELIGIBLE_KINDS } from './domain/eligibility';
import { COMPONENTS, MATRIX_MODES, SIGNAL_SOURCES } from './domain/guidance';
import { REQUEST_REASONS } from './requests';
import { ITEM_RESOLUTIONS, REQUEST_STATES, REVIEW_STATES, type RequestState } from './schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const decimal = z.string().trim().regex(/^-?\d+(\.\d+)?$/);
const exception = z.object({ relationshipId: Id.schema, reason: text(500) });

export const idOnly = z.object({ id: Id.schema });

export const listQuery = z.object({ state: z.enum(REVIEW_STATES).optional() });

const eligibility = z.object({
  kinds: z.array(z.enum(ELIGIBLE_KINDS)).max(ELIGIBLE_KINDS.length),
  legalEntityIds: z.array(Id.schema).max(100),
  establishmentIds: z.array(Id.schema).max(500),
  unitIds: z.array(Id.schema).max(500),
  hiredOnOrBefore: LocalDate.schema.nullable(),
  minimumTenureMonths: z.number().int().min(0).max(600).nullable(),
  includes: z.array(exception).max(500),
  excludes: z.array(exception).max(500),
}).partial();

const matrix = z.object({
  mode: z.enum(MATRIX_MODES),
  bands: z.array(z.object({ code: z.string().trim().regex(/^[a-z][a-z0-9_]{0,31}$/), label: text(100) })).max(12),
  positionBreaks: z.array(decimal).max(6),
  cells: z.array(z.object({ band: z.string().trim().min(1).max(32), column: z.number().int().min(0).max(6), min: decimal, target: decimal, max: decimal })).max(100),
});

const reviewFields = {
  name: text(200),
  periodFrom: LocalDate.schema,
  periodTo: LocalDate.schema,
  effectiveDate: LocalDate.schema,
  releaseDate: LocalDate.schema,
  legalEntityIds: z.array(Id.schema).min(1).max(100),
  components: z.array(z.enum(COMPONENTS)).min(1).max(COMPONENTS.length),
  eligibility: eligibility.nullish(),
  matrix: matrix.nullish(),
  signalSource: z.enum(SIGNAL_SOURCES).nullish(),
  funding: z.object({
    method: z.enum(FUNDING_METHODS),
    percent: z.string().trim().max(10).nullable(),
    amounts: z.array(z.object({ budgetUnitId: Id.schema, currency: z.string().trim().regex(/^[A-Z]{3}$/), amount: decimal })).max(500),
  }),
  settings: z.object({ overBudget: z.enum(OVER_BUDGET_MODES), noChangeMessage: z.boolean(), awardRunIds: z.array(Id.schema).max(50) }).partial().nullish(),
  budgetUnits: z.array(z.object({
    id: Id.schema,
    parentId: Id.schema.nullish(),
    name: text(200),
    unitId: Id.schema.nullish(),
    plannerPersonId: Id.schema,
  })).min(1).max(500),
};

export const reviewInput = z.object(reviewFields);

export const reviewChange = z.object({ ...reviewFields, id: Id.schema });

export const packageInput = z.object({ id: Id.schema, legalEntityId: Id.schema }).transform(({ id, legalEntityId }) => ({ reviewId: id, legalEntityId }));

export const reassignInput = z.union([
  z.object({ id: Id.schema, budgetUnitId: Id.schema, plannerPersonId: Id.schema, reason: text(500) })
    .transform(({ id, ...rest }) => ({ reviewId: id, ...rest })),
  z.object({ id: Id.schema, participantId: Id.schema, budgetUnitId: Id.schema, reason: text(500) })
    .transform(({ id, ...rest }) => ({ reviewId: id, ...rest })),
]);

export const cancelInput = z.object({ id: Id.schema, reason: text(500) });

export const rebudgetInput = z.object({ poolId: Id.schema, authorised: decimal, reason: text(500) });

export const splitBudgetInput = z.object({
  poolId: Id.schema,
  holdback: decimal,
  children: z.array(z.object({ budgetUnitId: Id.schema, authorised: decimal, expectedVersion: z.number().int().positive().nullable() })).max(500),
  reason: text(500),
});

const components = z.partialRecord(z.enum(COMPONENTS), z.string().trim().max(10));

export const proposeInput = z.object({
  participantId: Id.schema,
  components,
  absoluteAmount: optionalText(18),
  newJobId: Id.schema.nullish(),
  planningBand: optionalText(32),
  justification: optionalText(2000),
});

export const calibrateInput = proposeInput.extend({ reviewRequested: z.boolean().optional() });
export const replaceStaleInput = proposeInput.extend({ reason: text(500) });

export const sheetInput = z.object({ sheetId: Id.schema });

export const returnSheetInput = z.object({ sheetId: Id.schema, note: text(1000) });

export const releaseInput = z.object({ rowIds: z.array(Id.schema).min(1).max(500) });

export const communicateInput = z.object({ participantIds: z.array(Id.schema).min(1).max(500) });

export const staleInput = z.object({ participantId: Id.schema, resolution: z.enum(['keep', 'exclude']), reason: text(500) });

export const itemInput = z.object({ itemId: Id.schema, resolution: z.enum(ITEM_RESOLUTIONS), note: optionalText(1000) });

export const worksheetQuery = z.object({ reviewId: Id.schema });

export const requestInput = z.object({
  relationshipId: Id.schema,
  reasonCode: z.enum(REQUEST_REASONS),
  justification: text(2000),
  desiredDate: LocalDate.schema.nullish(),
});

export const decideRequestInput = z.union([
  z.object({ requestId: Id.schema, decision: z.literal('convert'), effectiveDate: LocalDate.schema, basePay: z.record(z.string(), z.unknown()), justification: text(2000) }),
  z.object({ requestId: Id.schema, decision: z.literal('decline'), note: text(2000) }),
]);

export const requestQuery = z.object({
  states: z.string().trim().max(200).optional().transform(value => (value ? value.split(',').filter((item): item is RequestState => (REQUEST_STATES as readonly string[]).includes(item)) : null)),
});
