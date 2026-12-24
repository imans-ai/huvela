/**
 * The pure part of the `structures` screens: what the routes under `/api/huvela/ui/compensation/`
 * answer (client code never imports server types, ADR 0010), the form states, their route input and
 * the client schemas of the same shape as the routes', and the geometry of a range bar. No Nuxt or
 * Vue runtime import.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Responses

export type PayBasis = 'monthly' | 'hourly' | 'annual';
export type RangeAudience = 'specialists' | 'managers_for_reports' | 'own_range' | 'candidates' | 'everyone';
export type ReferenceMeasure = 'base_only' | 'base_plus_fixed';
export type StepEnforcement = 'exact' | 'envelope';
export type EvaluationMethod = 'none' | 'ranking' | 'classification' | 'point_factor' | 'market_pricing';
export type ScopeKind = 'employee' | 'intern' | 'officer';
export type NoRangeReason = 'not_configured' | 'no_mapping' | 'currency_mismatch' | 'kind_not_covered';

export const PAY_BASES: readonly PayBasis[] = ['monthly', 'hourly', 'annual'];
export const RANGE_AUDIENCES: readonly RangeAudience[] = ['specialists', 'managers_for_reports', 'own_range', 'candidates', 'everyone'];
export const REFERENCE_MEASURES: readonly ReferenceMeasure[] = ['base_only', 'base_plus_fixed'];
export const STEP_ENFORCEMENTS: readonly StepEnforcement[] = ['exact', 'envelope'];
export const EVALUATION_METHODS: readonly EvaluationMethod[] = ['none', 'ranking', 'classification', 'point_factor', 'market_pricing'];
export const SCOPE_KINDS: readonly ScopeKind[] = ['employee', 'intern', 'officer'];

/** A select's value for "none" (a select item cannot have an empty value). */
export const NONE = 'none';

export interface Step {
  readonly code: string;
  readonly value: string;
}

export interface Range {
  readonly gradeId: string;
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  readonly steps: readonly Step[];
}

export interface StructureContent {
  readonly ranges: readonly Range[];
}

export interface StructureScope {
  readonly legalEntityIds: readonly string[];
  readonly establishmentIds: readonly string[];
  readonly workLocationIds: readonly string[];
  readonly kinds: readonly ScopeKind[];
}

/** `GET /api/huvela/ui/compensation/status`. */
export interface ArchitectureStatus {
  readonly on: string;
  readonly jobs: number;
  readonly families: number;
  readonly levels: number;
  readonly grades: number;
  readonly mappedJobs: number;
  readonly structures: number;
  readonly publishedStructures: number;
  readonly rangesReady: boolean;
  readonly pay: 'supported' | 'unsupported';
}

/** `GET /api/huvela/ui/compensation/grades` (one item). */
export interface GradeRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly sort: number;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
  readonly active: boolean;
  readonly jobCount: number;
  readonly version: number;
}

export interface MappingReading {
  readonly mappingId: string;
  readonly jobId: string;
  readonly legalEntityId: string | null;
  readonly gradeId: string | null;
  readonly gradeCode: string | null;
  readonly method: EvaluationMethod;
  readonly result: string | null;
  readonly evaluatedOn: string | null;
  readonly note: string | null;
  readonly documentId: string | null;
  readonly from: string;
  readonly to: string | null;
  readonly version: number;
}

/** `GET /api/huvela/ui/compensation/grade-mappings`. */
export interface GradeMappings {
  readonly on: string;
  readonly rows: readonly {
    readonly jobId: string;
    readonly jobCode: string;
    readonly jobTitle: string;
    readonly levelName: string | null;
    readonly mappings: readonly MappingReading[];
  }[];
}

/** `GET /api/huvela/ui/compensation/pay-plans` (one item). */
export interface PayPlanRow {
  readonly id: string;
  readonly name: string;
  readonly instrument: 'internal_rule' | 'collective_agreement';
  readonly agreementClauseId: string | null;
  readonly adoptedOn: string;
  readonly promotionCriteria: 'merit' | 'seniority' | 'both' | 'either';
  readonly documentId: string | null;
  readonly visibleToEmployees: boolean;
  readonly structures: readonly { readonly id: string; readonly code: string; readonly name: string }[];
  readonly note: string | null;
  readonly version: number;
}

/** `GET /api/huvela/ui/compensation/structures` (one item). */
export interface StructureRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly currency: string;
  readonly basis: PayBasis;
  readonly referenceWeeklyHours: string;
  readonly monthlyDivisor: string | null;
  readonly paymentsPerYear: number;
  readonly referenceMeasure: ReferenceMeasure;
  readonly stepEnforcement: StepEnforcement;
  readonly audiences: readonly RangeAudience[];
  readonly scope: StructureScope;
  readonly retiredOn: string | null;
  readonly current: { readonly from: string; readonly to: string | null; readonly gradeCount: number } | null;
  readonly nextFrom: string | null;
  readonly openDrafts: number;
  readonly version: number;
}

/** The impact on the people of one Legal Entity and Establishment. */
export interface SimulationGroup {
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly population: number;
  readonly belowMinimum: number | null;
  readonly aboveMaximum: number | null;
  readonly missingInputs: number;
  readonly costToMinimumMonthly: string | null;
  readonly costToMinimumAnnual: string | null;
}

/** The impact simulation of a draft or of a published version; pay-dependent figures are `null` while pay is not recorded. */
export interface SimulationSnapshot {
  readonly on: string;
  readonly payStatus: 'read' | 'unsupported';
  readonly currency: string;
  readonly population: number;
  readonly belowMinimum: number | null;
  readonly aboveMaximum: number | null;
  readonly missingInputs: number;
  readonly costToMinimumMonthly: string | null;
  readonly costToMinimumAnnual: string | null;
  readonly groups: readonly SimulationGroup[];
}

export interface VersionRow {
  readonly id: string;
  readonly from: string;
  readonly to: string | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly content: StructureContent;
  readonly simulation: SimulationSnapshot | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

/** `GET /api/huvela/ui/compensation/structures/[id]`. */
export interface StructureDetail {
  readonly structure: StructureRow;
  readonly on: string;
  readonly grades: readonly { readonly id: string; readonly code: string; readonly name: string; readonly sort: number }[];
  readonly versions: readonly VersionRow[];
}

export interface GradeDelta {
  readonly gradeId: string;
  readonly change: 'changed' | 'unchanged' | 'added' | 'removed';
  readonly before: { readonly min: string; readonly midpoint: string; readonly max: string } | null;
  readonly after: { readonly min: string; readonly midpoint: string; readonly max: string } | null;
  readonly delta: { readonly min: string; readonly midpoint: string; readonly max: string } | null;
  readonly minimumFalls: boolean;
}

/** `GET /api/huvela/ui/compensation/drafts/[id]`. */
export interface DraftDetail {
  readonly id: string;
  readonly structureId: string;
  readonly structureName: string;
  readonly currency: string;
  readonly name: string;
  readonly validFrom: string;
  readonly content: StructureContent;
  readonly origin: Readonly<Record<string, unknown>> | null;
  readonly simulation: SimulationSnapshot | null;
  readonly closedAs: 'published' | 'discarded' | null;
  readonly comparison: readonly GradeDelta[];
  readonly version: number;
}

/** A Rule Parameter value on the wire: every compensation policy is a single rate, integer or boolean. */
export type PolicyValue = string | number | boolean | Readonly<Record<string, unknown>> | readonly unknown[];

/** `GET /api/huvela/ui/compensation/policies`. */
export interface PoliciesView {
  readonly on: string;
  readonly rows: readonly {
    readonly key: string;
    readonly labelKey: string;
    readonly type: string;
    readonly cells: readonly { readonly legalEntityId: string; readonly legalEntityName: string; readonly value: PolicyValue | null; readonly from: string | null; readonly note: string | null }[];
  }[];
}

export interface RangeFound {
  readonly status: 'found';
  readonly structureId: string;
  readonly structureCode: string;
  readonly structureName: string;
  readonly currency: string;
  readonly basis: PayBasis;
  readonly grade: { readonly id: string; readonly code: string; readonly name: string };
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  readonly steps: readonly Step[];
  readonly step: string | null;
  /** Whether a pay must equal a Step (`exact`) or only lie in the range (`envelope`). */
  readonly stepEnforcement?: StepEnforcement;
  /** The grade is the Pay Placement's exceptional grade, not the Job's. */
  readonly gradeOverridden?: boolean;
}

export type RangeShown
  = | { readonly status: 'shown'; readonly range: RangeFound }
    | { readonly status: 'not_shared' }
    | { readonly status: 'none'; readonly reason: NoRangeReason };

/** `GET /api/huvela/ui/compensation/me/range`: compensation's section of My pay. */
export interface MyRangeView {
  readonly on: string;
  readonly rows: readonly {
    readonly relationshipId: string;
    readonly legalEntityId: string;
    readonly jobTitle: string | null;
    readonly range: RangeShown;
  }[];
}

/** `GET /api/huvela/ui/compensation/team/pay`. */
export interface TeamPayView {
  readonly on: string;
  readonly manages: boolean;
  /** Whether any area answers pay yet; even then a manager sees pay only through a Grant. */
  readonly pay: 'supported' | 'unsupported';
  readonly rows: readonly {
    readonly relationshipId: string;
    readonly personId: string;
    readonly name: string;
    readonly jobTitle: string | null;
    readonly range: RangeShown;
  }[];
}

// ---------------------------------------------------------------------------------------------
// Range geometry

/** Where a value sits on a bar from the lowest to the highest value shown, as a percentage (0 to 100). */
export function barPosition(value: string, low: string, high: string): number {
  const span = Number(high) - Number(low);
  if (!(span > 0)) return 50;
  return Math.min(100, Math.max(0, ((Number(value) - Number(low)) / span) * 100));
}

/** Formats a decimal amount in a currency for a locale; the amount stays exact as text until shown. */
export function formatMoney(amount: string, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(amount));
}

// ---------------------------------------------------------------------------------------------
// Forms

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const decimal = z.string().trim().regex(/^\d+(\.\d{1,4})?$/);
const code = requiredText(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

export interface GradeFormState {
  code: string;
  name: string;
  sort: string;
  activeFrom: string;
  activeUntil: string;
}

export const gradeSchema = z.object({
  code,
  name: requiredText(200),
  sort: z.string().regex(/^[1-9]\d{0,2}$/),
  activeFrom: date,
  activeUntil: z.union([z.literal(''), date]),
}).refine(state => state.activeUntil === '' || state.activeUntil > state.activeFrom, { path: ['activeUntil'], message: 'after' });

export function gradeFormState(grade: GradeRow | null, options: { today: string; nextSort: number }): GradeFormState {
  return {
    code: grade?.code ?? '',
    name: grade?.name ?? '',
    sort: String(grade?.sort ?? options.nextSort),
    activeFrom: grade?.activeFrom ?? options.today,
    activeUntil: grade?.activeUntil ?? '',
  };
}

export function gradeInput(state: GradeFormState) {
  return { code: state.code.trim(), name: state.name.trim(), sort: Number(state.sort), activeFrom: state.activeFrom, activeUntil: state.activeUntil || null };
}

export interface MappingFormState {
  legalEntityId: string;
  gradeId: string;
  validFrom: string;
  method: EvaluationMethod;
  result: string;
  evaluatedOn: string;
  note: string;
  kind: 'change' | 'correction';
  reason: string;
}

export const mappingSchema = z.object({
  legalEntityId: z.string(),
  gradeId: z.string(),
  validFrom: date,
  method: z.enum(['none', 'ranking', 'classification', 'point_factor', 'market_pricing']),
  result: z.string().max(100),
  evaluatedOn: z.union([z.literal(''), date]),
  note: z.string().max(2000),
  kind: z.enum(['change', 'correction']),
  reason: z.string().max(500),
}).refine(state => state.kind === 'change' || state.reason.trim() !== '', { path: ['reason'], message: 'required' });

export function mappingFormState(mapping: MappingReading | null, options: { today: string }): MappingFormState {
  return {
    legalEntityId: mapping?.legalEntityId ?? '',
    gradeId: mapping?.gradeId ?? NONE,
    validFrom: options.today,
    method: mapping?.method ?? 'none',
    result: mapping?.result ?? '',
    evaluatedOn: mapping?.evaluatedOn ?? '',
    note: mapping?.note ?? '',
    kind: 'change',
    reason: '',
  };
}

export function mappingInput(state: MappingFormState, jobId: string) {
  return {
    jobId,
    legalEntityId: state.legalEntityId || null,
    gradeId: state.gradeId === NONE ? null : state.gradeId,
    validFrom: state.validFrom,
    method: state.method,
    result: state.result.trim() || null,
    evaluatedOn: state.evaluatedOn || null,
    note: state.note.trim() || null,
    kind: state.kind,
    reason: state.reason.trim() || null,
  };
}

export interface PayPlanFormState {
  name: string;
  instrument: 'internal_rule' | 'collective_agreement';
  agreementClauseId: string;
  adoptedOn: string;
  promotionCriteria: 'merit' | 'seniority' | 'both' | 'either';
  visibleToEmployees: boolean;
  structureIds: string[];
  note: string;
}

export const payPlanSchema = z.object({
  name: requiredText(200),
  instrument: z.enum(['internal_rule', 'collective_agreement']),
  agreementClauseId: z.string(),
  adoptedOn: date,
  promotionCriteria: z.enum(['merit', 'seniority', 'both', 'either']),
  visibleToEmployees: z.boolean(),
  structureIds: z.array(z.string()),
  note: z.string().max(2000),
}).refine(state => state.instrument === 'internal_rule' || state.agreementClauseId.trim() !== '', { path: ['agreementClauseId'], message: 'required' });

export function payPlanFormState(plan: PayPlanRow | null, options: { today: string }): PayPlanFormState {
  return {
    name: plan?.name ?? '',
    instrument: plan?.instrument ?? 'internal_rule',
    agreementClauseId: plan?.agreementClauseId ?? '',
    adoptedOn: plan?.adoptedOn ?? options.today,
    promotionCriteria: plan?.promotionCriteria ?? 'merit',
    visibleToEmployees: plan?.visibleToEmployees ?? false,
    structureIds: (plan?.structures ?? []).map(structure => structure.id),
    note: plan?.note ?? '',
  };
}

export function payPlanInput(state: PayPlanFormState) {
  return {
    name: state.name.trim(),
    instrument: state.instrument,
    agreementClauseId: state.instrument === 'collective_agreement' ? state.agreementClauseId.trim() || null : null,
    adoptedOn: state.adoptedOn,
    promotionCriteria: state.promotionCriteria,
    visibleToEmployees: state.visibleToEmployees,
    structureIds: state.structureIds,
    note: state.note.trim() || null,
  };
}

export interface StructureFormState {
  code: string;
  name: string;
  currency: string;
  basis: PayBasis;
  referenceWeeklyHours: string;
  monthlyDivisor: string;
  paymentsPerYear: string;
  referenceMeasure: ReferenceMeasure;
  stepEnforcement: StepEnforcement;
  legalEntityIds: string[];
  establishmentIds: string[];
  workLocationIds: string[];
  kinds: ScopeKind[];
}

export const structureSchema = z.object({
  code,
  name: requiredText(200),
  currency: z.string().regex(/^[A-Za-z]{3}$/),
  basis: z.enum(['monthly', 'hourly', 'annual']),
  referenceWeeklyHours: decimal,
  monthlyDivisor: z.union([z.literal(''), decimal]),
  paymentsPerYear: z.union([z.literal(''), z.string().regex(/^(1[0-6]|[1-9])$/)]),
  referenceMeasure: z.enum(['base_only', 'base_plus_fixed']),
  stepEnforcement: z.enum(['exact', 'envelope']),
  legalEntityIds: z.array(z.string()).min(1),
  establishmentIds: z.array(z.string()),
  workLocationIds: z.array(z.string()),
  kinds: z.array(z.enum(['employee', 'intern', 'officer'])),
}).refine(state => state.basis !== 'hourly' || state.monthlyDivisor !== '', { path: ['monthlyDivisor'], message: 'required' });

export function structureFormState(structure: StructureRow | null, options: { currency: string }): StructureFormState {
  return {
    code: structure?.code ?? '',
    name: structure?.name ?? '',
    currency: structure?.currency ?? options.currency,
    basis: structure?.basis ?? 'monthly',
    referenceWeeklyHours: structure?.referenceWeeklyHours ?? '40',
    monthlyDivisor: structure?.monthlyDivisor ?? '',
    paymentsPerYear: structure ? String(structure.paymentsPerYear) : '',
    referenceMeasure: structure?.referenceMeasure ?? 'base_only',
    stepEnforcement: structure?.stepEnforcement ?? 'envelope',
    legalEntityIds: [...(structure?.scope.legalEntityIds ?? [])],
    establishmentIds: [...(structure?.scope.establishmentIds ?? [])],
    workLocationIds: [...(structure?.scope.workLocationIds ?? [])],
    kinds: [...(structure?.scope.kinds ?? ['employee'])],
  };
}

/** The route input of a structure form; an empty divisor or payments count lets the pack propose one. */
export function structureInput(state: StructureFormState) {
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    currency: state.currency.trim().toUpperCase(),
    basis: state.basis,
    referenceWeeklyHours: state.referenceWeeklyHours.trim(),
    ...(state.monthlyDivisor ? { monthlyDivisor: state.monthlyDivisor.trim() } : {}),
    ...(state.paymentsPerYear ? { paymentsPerYear: Number(state.paymentsPerYear) } : {}),
    referenceMeasure: state.referenceMeasure,
    stepEnforcement: state.stepEnforcement,
    scope: { legalEntityIds: state.legalEntityIds, establishmentIds: state.establishmentIds, workLocationIds: state.workLocationIds, kinds: state.kinds },
  };
}

/** A range row as the draft editor edits it: every amount a string, Steps one per line. */
export interface RangeRowState {
  gradeId: string;
  min: string;
  midpoint: string;
  max: string;
  /** `code=value` per line, empty for no Steps. */
  steps: string;
}

export function rangeRows(content: StructureContent): RangeRowState[] {
  return content.ranges.map(range => ({
    gradeId: range.gradeId,
    min: range.min,
    midpoint: range.midpoint,
    max: range.max,
    steps: range.steps.map(step => `${step.code}=${step.value}`).join('\n'),
  }));
}

/** The content a draft editor sends: rows with a grade, Steps parsed from `code=value` lines. */
export function contentInput(rows: readonly RangeRowState[]): StructureContent {
  return {
    ranges: rows.filter(row => row.gradeId !== '' && row.gradeId !== NONE).map(row => ({
      gradeId: row.gradeId,
      min: row.min.trim(),
      midpoint: row.midpoint.trim(),
      max: row.max.trim(),
      steps: row.steps.split('\n').map(line => line.trim()).filter(line => line !== '').map((line) => {
        const [stepCode = '', value = ''] = line.split('=');
        return { code: stepCode.trim(), value: value.trim() };
      }),
    })),
  };
}

/** The midpoint halfway between a minimum and a maximum, to two places, as a starting value. */
export function proposedMidpoint(min: string, max: string): string {
  const low = Number(min);
  const high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high) || min === '' || max === '') return '';
  return ((low + high) / 2).toFixed(2);
}

export interface UpliftFormState {
  percent: string;
  places: string;
  multiple: string;
}

export const upliftSchema = z.object({
  percent: z.string().trim().regex(/^-?\d+(\.\d{1,4})?$/),
  places: z.enum(['0', '2']),
  multiple: z.union([z.literal(''), decimal]),
});

export function upliftInput(state: UpliftFormState, overrides: Readonly<Record<string, string>>) {
  return {
    percent: state.percent.trim(),
    overrides: Object.fromEntries(Object.entries(overrides).filter(([, value]) => value.trim() !== '')),
    rounding: { places: Number(state.places), multiple: state.multiple.trim() || null },
  };
}

export interface NewDraftFormState {
  mode: 'copy' | 'derive';
  name: string;
  validFrom: string;
  sourceStructureId: string;
  sourceOn: string;
  factor: string;
}

export const newDraftSchema = z.object({
  mode: z.enum(['copy', 'derive']),
  name: requiredText(200),
  validFrom: date,
  sourceStructureId: z.string(),
  sourceOn: date,
  factor: z.union([z.literal(''), decimal]),
}).refine(state => state.mode === 'copy' || (state.sourceStructureId !== NONE && state.factor !== ''), { path: ['factor'], message: 'required' });

/** Placement of server refusals on the fields a form has, the rest in its error strip. */
export function placeFailure(fields: readonly string[], formFields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.map(field => field.split('.')[0]!).filter(field => formFields.includes(field));
  return { fields: [...new Set(known)], strip: known.length === 0 };
}

// --------------------------------------------------------------------------------------------- Pay
// guidance on proposals

/** The fact group `pay_placement` as the Movement form sends it: empty means "derive from the Job". */
export interface PayPlacementValue {
  readonly stepCode: string | null;
  readonly gradeOverride: { readonly gradeId: string; readonly reason: string } | null;
}

/** The Movement-form step of the fact group `pay_placement` (`<group>.<fact group code>`). */
export const PAY_PLACEMENT_STEP = 'compensation-structures.pay_placement';
/** The Movement-form panel with the review of the proposal against its range. */
export const PAY_REVIEW_PANEL = 'compensation-structures.pay_review';
/** The Movement types that may carry the Pay Placement and whose pay is reviewed. */
export const REVIEWED_TYPES = ['hire', 'job_change', 'pay_change', 'transfer'] as const;

/** Where a Reference Pay sits in its range; ratios are decimal strings with four places. */
export interface PayPosition {
  readonly compaRatio: string | null;
  readonly rangePosition: string | null;
  readonly belowMinimum: boolean;
  readonly aboveMaximum: boolean;
  readonly stepCode: string | null;
}

export interface MeasuredPay {
  /** At full-time equivalent, in the range's currency and basis. */
  readonly referencePay: string;
  readonly position: PayPosition;
}

export type RangeAnswer = RangeFound | { readonly status: 'none'; readonly reason: NoRangeReason };

export type PayReviewStatus = 'reviewed' | 'no_range' | 'no_pay' | 'pay_unsupported' | 'commission_only' | 'not_comparable';

export interface PayReviewWarning {
  readonly code: string;
  readonly labelKey: string;
  readonly params: Readonly<Record<string, string>>;
  readonly group: string | null;
}

/** `POST /api/huvela/ui/compensation/pay-review`: the Movement form's compensation panel. */
export type PayProposalPanel
  = | {
    readonly visibility: 'shown';
    readonly status: PayReviewStatus;
    readonly range: RangeAnswer;
    readonly rangeBefore: RangeAnswer | null;
    readonly before: MeasuredPay | null;
    readonly after: MeasuredPay | null;
    /** (after − before) ÷ before, four places. */
    readonly increase: string | null;
    readonly warnings: readonly PayReviewWarning[];
  }
  | { readonly visibility: 'hidden' };

export type WorklistKind = 'below_minimum' | 'outside_range';

/** One row of `GET /api/huvela/ui/compensation/worklists/{below-minimum,outside-range}`. */
export interface WorklistRow {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string;
  readonly legalEntityId: string;
  readonly jobTitle: string | null;
  readonly structureCode: string;
  readonly grade: { readonly code: string; readonly name: string };
  readonly currency: string;
  readonly basis: PayBasis;
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  readonly referencePay: string;
  readonly compaRatio: string | null;
  readonly rangePosition: string | null;
  readonly side: 'below' | 'above';
  readonly gapToMinimum: string;
  readonly stepCode: string | null;
}

export interface Worklist {
  readonly kind: WorklistKind;
  readonly on: string;
  readonly pay: 'supported' | 'unsupported';
  readonly rows: readonly WorklistRow[];
}

export type OffCycleState = 'draft' | 'pending' | 'approved' | 'rejected' | 'withdrawn';
export const OFF_CYCLE_STATES: readonly OffCycleState[] = ['draft', 'pending', 'approved', 'rejected', 'withdrawn'];

/** One item of `GET /api/huvela/ui/compensation/pay-changes`. */
export interface OffCycleChangeView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  readonly name: string;
  readonly effectiveDate: string;
  readonly reasonCode: string | null;
  readonly state: OffCycleState;
  /** Absent when the viewer's rule does not carry `compensation_planning`. */
  readonly proposal?: {
    readonly basePay: Readonly<Record<string, unknown>>;
    readonly payPlacement: PayPlacementValue | null;
  };
  readonly justification?: string;
  readonly review?: {
    readonly warnings: readonly { readonly code: string; readonly params: Readonly<Record<string, string>> }[];
    readonly facts: Readonly<Record<string, string | number | boolean | null>>;
  } | null;
  readonly approvalCaseId: string | null;
  readonly movementId: string | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

/** A ratio of four places as a percentage of one place ("0.4500" → "45.0"). */
export function percentOf(ratio: string | null): string | null {
  if (ratio === null || ratio.trim() === '' || Number.isNaN(Number(ratio))) return null;
  return (Number(ratio) * 100).toFixed(1);
}

export interface OffCycleFormState {
  amount: string;
  effectiveDate: string;
  reasonCode: string;
  justification: string;
}

export const offCycleSchema = z.object({
  amount: decimal,
  effectiveDate: date,
  reasonCode: z.string(),
  justification: requiredText(2000),
});

export function offCycleFormState(change: OffCycleChangeView | null, options: { amount: string; effectiveDate: string }): OffCycleFormState {
  const amount = change?.proposal?.basePay.amount;
  return {
    amount: typeof amount === 'string' ? amount : options.amount,
    effectiveDate: change?.effectiveDate ?? options.effectiveDate,
    reasonCode: change?.reasonCode ?? NONE,
    justification: change?.justification ?? '',
  };
}

/** The route's input: the new base pay is absolute, monthly unless the change already says otherwise. */
export function offCycleInput(state: OffCycleFormState, options: { relationshipId: string; change: OffCycleChangeView | null }) {
  const unit = options.change?.proposal?.basePay.payUnit;
  return {
    relationshipId: options.relationshipId,
    effectiveDate: state.effectiveDate,
    reasonCode: state.reasonCode === NONE ? null : state.reasonCode,
    basePay: { amount: state.amount.trim().replace(',', '.'), payUnit: typeof unit === 'string' ? unit : 'monthly' },
    payPlacement: options.change?.proposal?.payPlacement ?? null,
    justification: state.justification.trim(),
  };
}

export const withdrawSchema = z.object({ reason: requiredText(500) });
