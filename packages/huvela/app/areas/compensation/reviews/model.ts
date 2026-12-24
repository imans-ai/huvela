/**
 * The `reviews` group's client model: the response types of the routes under
 * `/api/huvela/ui/compensation/` (mirrored here, never imported from `server/`), the form schemas,
 * and the pure helpers its screens use (Vitest in `test/client/compensation-reviews.test.ts`).
 */
import { z } from 'zod';

export type ReviewState = 'draft' | 'planning' | 'calibration' | 'in_approval' | 'approved' | 'closed' | 'cancelled';
export type SheetState = 'open' | 'submitted' | 'returned' | 'accepted';
export type LandingState = 'pending' | 'ready' | 'landed' | 'stale' | 'awaiting_acceptance' | 'excluded' | 'failed' | 'unchanged';
export type PackageState = 'pending' | 'approved' | 'rejected' | 'returned' | 'withdrawn';
export type Component = 'merit' | 'promotion' | 'adjustment';
export type SignalSource = 'performance' | 'planning_band' | 'none';
export type MatrixMode = 'reference' | 'justify';
export const FUNDING_METHODS = ['percent_of_eligible_pay', 'sum_of_guideline_targets', 'amount'] as const;
export type FundingMethod = (typeof FUNDING_METHODS)[number];
export type OverBudgetMode = 'warn' | 'require_exception_stage' | 'block';
export type EligibleKind = 'employee' | 'intern' | 'officer';
export type RowFlag = 'below_minimum' | 'above_maximum' | 'outside_guideline' | 'basis_changed' | 'protected_leave' | 'review_requested' | 'signal_contested';
export type EligibilityReason = 'kind' | 'legal_entity' | 'establishment' | 'unit' | 'hired_after_cutoff' | 'tenure' | 'ended' | 'excluded' | 'included';
export type ReconciliationKind = 'new_hire' | 'terminated' | 'entity_transfer' | 'job_change' | 'unit_change' | 'pay_change';
export type RequestState = 'requested' | 'converted' | 'declined';

export const COMPONENTS: readonly Component[] = ['merit', 'promotion', 'adjustment'];
export const ELIGIBLE_KINDS: readonly EligibleKind[] = ['employee', 'intern', 'officer'];
export const SIGNAL_SOURCES: readonly SignalSource[] = ['none', 'planning_band', 'performance'];
export const OVER_BUDGET_MODES: readonly OverBudgetMode[] = ['warn', 'require_exception_stage', 'block'];
export const MATRIX_MODES: readonly MatrixMode[] = ['reference', 'justify'];

export type ComponentPercents = Partial<Record<Component, string>>;

export interface Meter {
  readonly authorised: string;
  readonly proposed: string;
  readonly reserved: string;
  readonly committed: string;
  readonly remaining: string;
  readonly ratio: string | null;
  readonly over: boolean;
}

export interface MatrixCell {
  readonly band: string;
  readonly column: number;
  readonly min: string;
  readonly target: string;
  readonly max: string;
}

export interface GuidelineMatrix {
  readonly mode: MatrixMode;
  readonly bands: readonly { readonly code: string; readonly label: string }[];
  readonly positionBreaks: readonly string[];
  readonly cells: readonly MatrixCell[];
}

export interface EligibilityRules {
  readonly kinds: readonly EligibleKind[];
  readonly legalEntityIds: readonly string[];
  readonly establishmentIds: readonly string[];
  readonly unitIds: readonly string[];
  readonly hiredOnOrBefore: string | null;
  readonly minimumTenureMonths: number | null;
  readonly includes: readonly { readonly relationshipId: string; readonly reason: string }[];
  readonly excludes: readonly { readonly relationshipId: string; readonly reason: string }[];
}

export interface ReviewSummary {
  readonly id: string;
  readonly name: string;
  readonly state: ReviewState;
  readonly periodFrom: string;
  readonly periodTo: string;
  readonly effectiveDate: string;
  readonly releaseDate: string;
  readonly legalEntityIds: readonly string[];
  readonly participants: number;
  readonly version: number;
}

export interface PoolView {
  readonly holdback?: string;
  readonly id: string;
  readonly currency: string;
  readonly method: FundingMethod;
  readonly meter: Meter;
  readonly version: number;
}

export interface BudgetUnitView {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly unitId: string | null;
  readonly plannerPersonId: string;
  readonly plannerName: string;
  readonly sheet: { readonly id: string; readonly state: SheetState; readonly returnNote: string | null; readonly version: number } | null;
  readonly pools: readonly PoolView[];
  readonly rollUp: readonly { readonly currency: string; readonly meter: Meter }[];
  readonly rows: number;
}

export interface PackageView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly part: number;
  readonly revision: number;
  readonly state: PackageState;
  readonly approvalCaseId: string | null;
  readonly facts: Readonly<Record<string, string | number | boolean>>;
  readonly rows: number;
}

export interface ReconciliationItemView {
  readonly id: string;
  readonly relationshipId: string;
  readonly name: string;
  readonly kind: ReconciliationKind;
  readonly state: 'open' | 'resolved';
  readonly resolution: 'keep' | 'include' | 'exclude' | null;
  readonly version: number;
}

export interface ReviewDetail extends ReviewSummary {
  readonly components: readonly Component[];
  readonly eligibility: EligibilityRules;
  readonly matrix: GuidelineMatrix;
  readonly signalSource: SignalSource;
  readonly funding: { readonly method: FundingMethod; readonly percent: string | null; readonly amounts: readonly { readonly budgetUnitId: string; readonly currency: string; readonly amount: string }[] };
  readonly settings: { readonly overBudget: OverBudgetMode; readonly noChangeMessage: boolean; readonly awardRunIds?: readonly string[] };
  readonly budgetUnits: readonly BudgetUnitView[];
  readonly packages: readonly PackageView[];
  readonly landing: Readonly<Partial<Record<LandingState, number>>>;
  readonly items: readonly ReconciliationItemView[];
}

export interface Baseline {
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: string | null;
  readonly referencePay: string | null;
  readonly rangePosition: string | null;
  readonly gradeCode: string | null;
  readonly unavailable: string | null;
}

export interface ProposalGuidance {
  readonly row: string;
  readonly column: number | null;
  readonly cell: { readonly min: string; readonly target: string; readonly max: string } | null;
  readonly proratedTarget: string | null;
  readonly rangeWarnings: readonly string[];
  readonly signal: { readonly band: string | null; readonly source: string; readonly contested: boolean } | null;
}

export interface ReviewRowView {
  readonly linkedAwards?: readonly { readonly id: string; readonly amount: string | null; readonly currency: string; readonly payment: string }[];
  readonly id: string;
  readonly reviewId: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  readonly name: string;
  readonly budgetUnitId: string;
  readonly routedUpward: boolean;
  readonly plannedByCompensation: boolean;
  readonly currency: string | null;
  readonly proration: string;
  readonly state: 'included' | 'excluded';
  readonly exclusionReason: string | null;
  readonly landing: LandingState;
  readonly landingNote: string | null;
  readonly baseline?: Baseline;
  readonly components?: ComponentPercents | null;
  readonly newAmount?: string | null;
  readonly newJobId?: string | null;
  readonly planningBand?: string | null;
  readonly justification?: string | null;
  readonly guidance?: ProposalGuidance | null;
  readonly flags?: readonly RowFlag[] | null;
  readonly consumption?: string | null;
  readonly protectedLeave?: boolean | null;
  readonly reviewRequested?: boolean;
  readonly revision: number;
  readonly packageId: string | null;
  readonly movementId: string | null;
  readonly communicatedAt: string | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

export interface GoalResult {
  readonly ref: string;
  readonly attainment: number | null;
  readonly final: boolean;
}

export interface WorksheetView {
  readonly review: ReviewSummary & { readonly components: readonly Component[]; readonly matrix: GuidelineMatrix; readonly signalSource: SignalSource; readonly overBudget: OverBudgetMode };
  readonly budgetUnits: readonly BudgetUnitView[];
  readonly ownUnitIds: readonly string[];
  readonly rows: readonly ReviewRowView[];
  readonly goals: { readonly status: 'unsupported' } | { readonly status: 'supported'; readonly byRelationship: Readonly<Record<string, readonly GoalResult[]>> };
}

export interface PreviewRow {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string;
  readonly legalEntityId: string;
  readonly eligible: boolean;
  readonly reasons: readonly EligibilityReason[];
  readonly note: string | null;
  readonly budgetUnitId: string | null;
  readonly routedUpward: boolean;
  readonly plannedByCompensation: boolean;
  readonly proration: string;
}

export interface PopulationPreview {
  readonly rows: readonly PreviewRow[];
  readonly eligible: number;
  readonly hidden: number;
}

export interface LetterView {
  readonly id: string;
  readonly participantId: string;
  readonly personId: string;
  readonly name: string;
  readonly html?: string;
  readonly documentId: string | null;
  readonly deliveredAt: string | null;
}

export interface PayReviewRequestView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string;
  readonly reasonCode: string;
  readonly desiredDate: string | null;
  readonly state: RequestState;
  readonly justification?: string;
  readonly decisionNote?: string | null;
  readonly offCycleChangeId: string | null;
  readonly version: number;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers

/** How a flag reads on a row: `error` refuses nothing by itself but must be resolved, `warning` asks attention. */
export const FLAG_SEVERITY: Readonly<Record<RowFlag, 'warning' | 'info'>> = {
  below_minimum: 'warning',
  above_maximum: 'warning',
  outside_guideline: 'warning',
  basis_changed: 'warning',
  protected_leave: 'info',
  review_requested: 'info',
  signal_contested: 'warning',
};

const CENTS = (amount: string): number => Math.round(Number(amount) * 100);
const DECIMAL = /^-?\d{1,3}(\.\d{1,4})?$/;

/** Whether a percent typed in a cell is acceptable (empty is). */
export const isPercent = (value: string): boolean => value.trim() === '' || DECIMAL.test(value.trim());

/** The components typed on a row, without empty cells. */
export function componentsOf(draft: Readonly<Partial<Record<Component, string>>>): ComponentPercents {
  const out: ComponentPercents = {};
  for (const key of COMPONENTS) {
    const value = draft[key]?.trim() ?? '';
    if (value !== '') out[key] = value;
  }
  return out;
}

/** The new pay a draft would resolve to, for the sheet's live preview (the server's figure wins on save). */
export function previewNewPay(current: string, components: ComponentPercents): string {
  const percent = COMPONENTS.reduce((sum, key) => sum + Number(components[key] ?? '0'), 0);
  const cents = CENTS(current);
  return (Math.round(cents + (cents * percent) / 100) / 100).toFixed(2);
}

/** (new − current) annualised as the server does (12, 1 or 2,080), for the live meter. */
export function previewConsumption(current: string, next: string, payUnit: string | null): string | null {
  const factor = payUnit === 'monthly' ? 12 : payUnit === 'annual' ? 1 : payUnit === 'hourly' ? 2080 : null;
  if (factor === null) return null;
  return ((CENTS(next) - CENTS(current)) * factor / 100).toFixed(2);
}

/** A meter with some rows' consumption replaced by drafts, for the live budget meter. */
export function withDrafts(meter: Meter, changes: readonly { readonly before: string | null; readonly after: string | null }[]): Meter {
  const delta = changes.reduce((sum, change) => sum + CENTS(change.after ?? '0') - CENTS(change.before ?? '0'), 0);
  const proposed = CENTS(meter.proposed) + delta;
  const authorised = CENTS(meter.authorised);
  return {
    ...meter,
    proposed: (proposed / 100).toFixed(2),
    remaining: ((authorised - proposed) / 100).toFixed(2),
    ratio: authorised === 0 ? null : (proposed / authorised).toFixed(4),
    over: proposed > authorised,
  };
}

/** The used and limit numbers the shell's usage meter takes. */
export const meterNumbers = (meter: Meter): { used: number; limit: number } => ({ used: Math.max(0, Number(meter.proposed)), limit: Number(meter.authorised) });

/** Whether the viewer may edit a row on their worksheet: planning, an included row they plan, a sheet they may still change. */
export function canEditRow(view: WorksheetView, row: ReviewRowView): boolean {
  if (view.review.state !== 'planning' || row.state !== 'included' || row.plannedByCompensation || row.newAmount === undefined) return false;
  const unit = view.budgetUnits.find(item => item.id === row.budgetUnitId);
  const state = unit?.sheet?.state;
  if (!state || state === 'accepted') return false;
  const own = view.ownUnitIds.includes(row.budgetUnitId);
  return own ? state === 'open' || state === 'returned' : true;
}

/** The rows of a review with a landing state the specialist must act on. */
export const landingWorklist = (rows: readonly ReviewRowView[]): ReviewRowView[] => rows.filter(row => row.landing === 'stale' || row.landing === 'failed');

/** The next step of a review, as the page's primary action. */
export function nextStep(review: Pick<ReviewDetail, 'state' | 'budgetUnits' | 'landing'>): 'edit' | 'launch' | 'calibrate' | 'package' | 'release' | 'close' | null {
  switch (review.state) {
    case 'draft':
      return 'launch';
    case 'planning':
      return review.budgetUnits.every(unit => unit.sheet?.state === 'submitted' || unit.sheet?.state === 'accepted') ? 'calibrate' : null;
    case 'calibration':
      return 'package';
    case 'in_approval':
      return (review.landing.ready ?? 0) > 0 ? 'release' : null;
    case 'approved':
      return (review.landing.ready ?? 0) > 0 ? 'release' : (review.landing.stale ?? 0) + (review.landing.failed ?? 0) + (review.landing.awaiting_acceptance ?? 0) === 0 ? 'close' : null;
    default:
      return null;
  }
}

/** The increase of a row in percent, two places, or `null`. */
export function increaseOf(current: string | null | undefined, next: string | null | undefined): string | null {
  if (!current || !next || Number(current) === 0) return null;
  return (((Number(next) - Number(current)) / Number(current)) * 100).toFixed(2);
}

// ---------------------------------------------------------------------------------------------
// Forms

const requiredText = (max: number) => z.string().trim().min(1).max(max);

export const reviewFormSchema = z.object({
  name: requiredText(200),
  periodFrom: z.string().min(10),
  periodTo: z.string().min(10),
  effectiveDate: z.string().min(10),
  releaseDate: z.string().min(10),
  legalEntityIds: z.array(z.string()).min(1),
  components: z.array(z.enum(['merit', 'promotion', 'adjustment'])).min(1),
  kinds: z.array(z.enum(['employee', 'intern', 'officer'])).min(1),
  unitIds: z.array(z.string()),
  hiredOnOrBefore: z.string(),
  minimumTenureMonths: z.string().regex(/^\d{0,3}$/),
  signalSource: z.enum(['none', 'planning_band', 'performance']),
  fundingPercent: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/),
  fundingMethod: z.enum(FUNDING_METHODS).optional(),
  awardRunIds: z.string().refine(value => value.split(/[\s,]+/).filter(Boolean).every(id => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))).optional(),
  overBudget: z.enum(['warn', 'require_exception_stage', 'block']),
  matrixMode: z.enum(['reference', 'justify']),
  guidelineMin: z.string().regex(/^(\d{1,3}(\.\d{1,4})?)?$/),
  guidelineTarget: z.string().regex(/^(\d{1,3}(\.\d{1,4})?)?$/),
  guidelineMax: z.string().regex(/^(\d{1,3}(\.\d{1,4})?)?$/),
});
export type ReviewFormState = z.infer<typeof reviewFormSchema>;

export const reasonSchema = z.object({ reason: requiredText(500) });
export const noteSchema = z.object({ note: requiredText(1000) });

export interface BudgetUnitDraft {
  id: string;
  parentId: string | null;
  name: string;
  unitId: string | null;
  plannerPersonId: string | null;
}

/** Whether a saved matrix is more than the form edits (bands or several cells): it is then kept as it is. */
export const richMatrix = (matrix: GuidelineMatrix): boolean => matrix.bands.length > 0 || matrix.positionBreaks.length > 0 || matrix.cells.length > 1;

/**
 * The input of `saveReview` from the form's state and its budget units; `null` while a unit has no
 * planner. The named inclusions and exclusions and a richer matrix of the saved review are kept.
 */
export function reviewInputOf(state: ReviewFormState, units: readonly BudgetUnitDraft[], existing: ReviewDetail | null = null): Record<string, unknown> | null {
  if (units.length === 0 || units.some(unit => !unit.plannerPersonId || unit.name.trim() === '')) return null;
  const cell = state.guidelineTarget.trim() === ''
    ? []
    : [{ band: '*', column: 0, min: state.guidelineMin.trim() || state.guidelineTarget.trim(), target: state.guidelineTarget.trim(), max: state.guidelineMax.trim() || state.guidelineTarget.trim() }];
  return {
    name: state.name.trim(),
    periodFrom: state.periodFrom,
    periodTo: state.periodTo,
    effectiveDate: state.effectiveDate,
    releaseDate: state.releaseDate,
    legalEntityIds: state.legalEntityIds,
    components: state.components,
    eligibility: {
      kinds: state.kinds,
      unitIds: state.unitIds,
      hiredOnOrBefore: state.hiredOnOrBefore || null,
      minimumTenureMonths: state.minimumTenureMonths === '' ? null : Number(state.minimumTenureMonths),
      includes: existing?.eligibility.includes ?? [],
      excludes: existing?.eligibility.excludes ?? [],
    },
    matrix: existing && richMatrix(existing.matrix) ? { ...existing.matrix, mode: state.matrixMode } : { mode: state.matrixMode, bands: [], positionBreaks: [], cells: cell },
    signalSource: state.signalSource,
    funding: state.fundingMethod === 'amount' && existing?.funding.method === 'amount'
      ? existing.funding
      : { method: state.fundingMethod ?? 'percent_of_eligible_pay', percent: state.fundingPercent, amounts: [] },
    settings: { ...existing?.settings, overBudget: state.overBudget, awardRunIds: state.awardRunIds?.split(/[\s,]+/).filter(Boolean) ?? [] },
    budgetUnits: units.map(unit => ({ id: unit.id, parentId: unit.parentId, name: unit.name.trim(), unitId: unit.unitId, plannerPersonId: unit.plannerPersonId })),
  };
}

/** The form's state from a saved review (one-cell matrices only are edited here). */
export function formStateOf(review: ReviewDetail): ReviewFormState {
  const cell = review.matrix.cells[0];
  return {
    name: review.name,
    periodFrom: review.periodFrom,
    periodTo: review.periodTo,
    effectiveDate: review.effectiveDate,
    releaseDate: review.releaseDate,
    legalEntityIds: [...review.legalEntityIds],
    components: [...review.components],
    kinds: [...review.eligibility.kinds],
    unitIds: [...review.eligibility.unitIds],
    hiredOnOrBefore: review.eligibility.hiredOnOrBefore ?? '',
    minimumTenureMonths: review.eligibility.minimumTenureMonths === null ? '' : String(review.eligibility.minimumTenureMonths),
    signalSource: review.signalSource,
    fundingPercent: review.funding.percent ?? '0',
    fundingMethod: review.funding.method,
    awardRunIds: review.settings.awardRunIds?.join(', ') ?? '',
    overBudget: review.settings.overBudget,
    matrixMode: review.matrix.mode,
    guidelineMin: cell?.min ?? '',
    guidelineTarget: cell?.target ?? '',
    guidelineMax: cell?.max ?? '',
  };
}
