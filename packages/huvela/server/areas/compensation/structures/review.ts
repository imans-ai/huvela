/**
 * `reviewPayProposal`: a pay proposal measured against the range that applies once it holds, with
 * the warnings, the facts exported for Approval Route conditions and the pins of what it read. It
 * warns and never blocks; the legal floor is the `pay` area's error.
 *
 * It is called, always with the whole proposal:
 * - by the Movement engine for `hire`, `job_change`, `pay_change` and `transfer`, through the review
 *   registered with `registerMovementReview('compensation', …)` (`movementPayReview`): its warnings
 *   appear on the form, the consequence panel and the rows of a Movement Batch;
 * - by the `pay` area's Collective Adjustment, through the row reviewer registered from composition
 *   (`adjustmentPayReview`): a warning on a row, never a refusal;
 * - by the Off-cycle Pay Change, whose route conditions read the exported facts;
 * - by the Movement form's compensation panel (`payProposalReview`), which applies access.
 *
 * The range is read for the proposal's own values (its Job, place, hours and Pay Placement laid over
 * what is in force); pay is compared at full-time equivalent in the structure's basis, base pay
 * only (the fixed components of `base_plus_fixed` are not part of a Movement). Base pay is the
 * proposal's own `base_pay` value, and what is in force is the proposal's `before` or, for a screen,
 * the `pay` area's `payFacts`. `reviewPayProposal` runs no access projection: its callers decide
 * access for their own subject.
 */
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { resolveRuleParameter } from '../../../kernel/rules';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { movementReasonOf } from '../../people';
import { type ContractPay, type Position, normalise } from './domain/measure';
import { shapePlacement } from './domain/placement';
import { NO_POLICIES, type ReviewFacts, type ReviewPolicies, type ReviewWarningCode, reviewFigures } from './domain/review';
import { PAY_PLACEMENT_GROUP } from './placement';
import { exceptionIncreaseThreshold, hireMaxRangePosition, payFacts, promotionLandsAtRangeMinimum, promotionMaxIncrease, promotionMinIncrease } from './ports';
import { type ProposedHire, type RangeAnswer, answerFor } from './ranges';
import { reachedPay } from './reach';
import type { PayBasis } from './schema';
import { allStructures } from './structures';
import { type RangeSubject, proposedSubject, subjectsOf } from './subjects';

/** The `pay` area's fact group, read structurally (compensation does not import `pay`). */
export const BASE_PAY = 'base_pay';
/** The Movement types whose proposals compensation reviews. */
export const REVIEWED_TYPES = ['hire', 'job_change', 'pay_change', 'transfer'] as const;
/** The groups whose change may move a person against a range. */
const RELEVANT_GROUPS = [BASE_PAY, PAY_PLACEMENT_GROUP, 'assignment', 'work_setting', 'contract_terms'];

export interface PayProposal {
  /** A relationship (its Legal Entity and kind, when the caller knows them: a hire's draft) or a proposed hire (an offer). */
  readonly subject: { readonly relationshipId: Id; readonly legalEntityId?: Id | null; readonly kind?: string | null } | { readonly proposedHire: ProposedHire };
  /** The Movement type (`hire` for an offer). */
  readonly type: string;
  readonly effectiveDate: LocalDate;
  readonly reasonCode?: string | null;
  /** The proposal's absolute values by fact-group code: `base_pay` (the `pay` area's shape), `pay_placement`, `assignment`, `work_setting`, `contract_terms`. */
  readonly changes: Readonly<Record<string, unknown>>;
  /** What was in force for those groups; absent: base pay is read through `payFacts`. */
  readonly before?: Readonly<Record<string, unknown>> | null;
  /** Proposed outside a Compensation Review: an Off-cycle Pay Change. */
  readonly offCycle?: boolean;
}

/**
 * `reviewed` with the figures; or why the proposal could not be placed: no range, no base pay
 * known, no area answering pay yet, commission-only pay (no compa-ratio), or a Pay Unit with no
 * comparable basis (daily, weekly, fortnightly, per unit).
 */
export type PayReviewStatus = 'reviewed' | 'no_range' | 'no_pay' | 'pay_unsupported' | 'commission_only' | 'not_comparable';

export interface PayReviewWarning {
  readonly code: ReviewWarningCode | 'grade_changed_without_pay';
  readonly labelKey: string;
  readonly params: Readonly<Record<string, string>>;
  /** The fact group it is about: `base_pay`, `pay_placement`, or `null` for the whole proposal. */
  readonly group: string | null;
}

/** A Reference Pay at FTE in the range's basis, and where it sits. */
export interface MeasuredPay {
  readonly referencePay: string;
  readonly position: Position;
}

export interface PayProposalReview {
  readonly status: PayReviewStatus;
  /** The range once the proposal holds; both positions are read against it. */
  readonly range: RangeAnswer;
  /** The range in force before, when it differs (another grade or structure). */
  readonly rangeBefore: RangeAnswer | null;
  readonly before: MeasuredPay | null;
  readonly after: MeasuredPay | null;
  /** (after − before) ÷ before, four places. */
  readonly increase: string | null;
  readonly warnings: readonly PayReviewWarning[];
  readonly facts: ReviewFacts;
  /** What the review read, for a decision to pin: the structure version and the policy values used. */
  readonly pins: readonly { readonly kind: string; readonly ref: string }[];
}

const NOT_CONFIGURED: RangeAnswer = { status: 'none', reason: 'not_configured' };
const WARNING_GROUP: Partial<Record<PayReviewWarning['code'], string>> = {
  step_not_in_range: PAY_PLACEMENT_GROUP,
  step_value_mismatch: PAY_PLACEMENT_GROUP,
  pay_not_on_step: PAY_PLACEMENT_GROUP,
};

const recordOf = (value: unknown): Readonly<Record<string, unknown>> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null);
const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : typeof value === 'number' ? String(value) : null);

/** Pay Units that are a basis of a structure; the others have none to compare with (the `pay` area's units, read structurally). */
const BASES: Readonly<Record<string, PayBasis>> = { monthly: 'monthly', hourly: 'hourly', annual: 'annual' };

type PayReading
  = | { readonly status: 'comparable'; readonly amount: string; readonly currency: string; readonly basis: PayBasis }
    | { readonly status: 'commission_only' | 'not_comparable' | 'none' };

/**
 * A `base_pay` value as compensation can compare it. A proposal not yet validated by the `pay` area
 * may leave the currency out: base pay is read in the Legal Entity's currency.
 */
function payOf(value: unknown, entityCurrency: string | null): PayReading {
  const record = recordOf(value);
  if (!record) return { status: 'none' };
  const unit = textOf(record.payUnit);
  if (unit === 'variable_only') return { status: 'commission_only' };
  const amount = textOf(record.amount);
  const currency = textOf(record.currency) ?? entityCurrency;
  const basis = unit ? BASES[unit] : undefined;
  if (!basis || !amount || !currency) return { status: amount ? 'not_comparable' : 'none' };
  return { status: 'comparable', amount, currency, basis };
}

/** Base pay in force on a date through `payFacts`, for a caller that does not pass `before`. */
async function payInForce(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<PayReading | 'unsupported'> {
  const facts = payFacts();
  if (facts.status === 'unsupported') return 'unsupported';
  const segments = (await facts.port.basePay(ctx, { relationshipIds: [relationshipId], from: date, to: date })).get(relationshipId) ?? [];
  const segment = segments[0];
  if (!segment) return { status: 'none' };
  if (segment.arrangement === 'commission_only') return { status: 'commission_only' };
  return { status: 'comparable', amount: segment.amount, currency: segment.currency, basis: segment.basis };
}

interface Policies {
  readonly values: ReviewPolicies;
  readonly pins: { kind: string; ref: string }[];
}

/** The policy parameters in force for a relationship; one that cannot be resolved is not applied. */
async function policiesOf(ctx: OperationContext, relationshipId: Id, date: LocalDate, needed: { hire: boolean; promotion: boolean; offCycle: boolean }): Promise<Policies> {
  const pins: { kind: string; ref: string }[] = [];
  const read = async (parameter: typeof hireMaxRangePosition, wanted: boolean): Promise<string | boolean | null> => {
    if (!wanted) return null;
    try {
      const resolution = await resolveRuleParameter(ctx, { parameter, relationshipId, date });
      if (resolution.status !== 'resolved' || resolution.value === null || typeof resolution.value === 'object') return null;
      if (resolution.winner) pins.push({ kind: 'rule', ref: `${parameter.key}:${resolution.winner.id}` });
      return typeof resolution.value === 'boolean' ? resolution.value : String(resolution.value);
    }
    catch (error) {
      if (error instanceof HuvelaError) return null;
      throw error;
    }
  };
  const rate = (value: string | boolean | null): string | null => (typeof value === 'string' ? value : null);
  const flag = (value: string | boolean | null): boolean | null => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : null);
  return {
    values: {
      hireMaxRangePosition: rate(await read(hireMaxRangePosition, needed.hire)),
      promotionMinIncrease: rate(await read(promotionMinIncrease, needed.promotion)),
      promotionMaxIncrease: rate(await read(promotionMaxIncrease, needed.promotion)),
      promotionLandsAtRangeMinimum: flag(await read(promotionLandsAtRangeMinimum, needed.promotion)),
      exceptionIncreaseThreshold: rate(await read(exceptionIncreaseThreshold, needed.offCycle)),
    },
    pins,
  };
}

/** Whether the reason code is of class `promotion` for the Legal Entity on the date. */
async function isPromotion(ctx: OperationContext, input: { legalEntityId: Id; code: string | null | undefined; on: LocalDate }): Promise<boolean> {
  if (!input.code) return false;
  try {
    return (await movementReasonOf(ctx, { legalEntityId: input.legalEntityId, code: input.code, on: input.on }))?.reasonClass === 'promotion';
  }
  catch (error) {
    if (error instanceof HuvelaError) return false;
    throw error;
  }
}

const sameRange = (a: RangeAnswer, b: RangeAnswer): boolean =>
  a.status === 'found' && b.status === 'found' ? a.structureVersionId === b.structureVersionId && a.grade.id === b.grade.id : a.status === b.status;

/** Reviews a pay proposal against the range that applies once it holds; see the file's head. */
export const reviewPayProposal = defineQuery('compensation.reviewPayProposal', async (ctx, proposal: PayProposal): Promise<PayProposalReview> => {
  const date = LocalDate.parse(proposal.effectiveDate);
  const changes = proposal.changes;
  const shapedPlacement = changes[PAY_PLACEMENT_GROUP] === undefined ? undefined : shapePlacement(changes[PAY_PLACEMENT_GROUP]).value;

  const hire = proposal.type === 'hire';
  const offCycle = proposal.offCycle === true;
  const empty = reviewFigures({ hire, promotion: false, offCycle, range: null, before: null, after: null, stepCode: null, policies: NO_POLICIES });

  let subject: RangeSubject;
  let current: RangeSubject | null = null;
  let relationshipId: Id | null = null;
  if ('proposedHire' in proposal.subject) {
    const proposed = proposal.subject.proposedHire;
    subject = {
      key: 'proposed',
      placement: { legalEntityId: proposed.legalEntityId, establishmentId: proposed.establishmentId ?? null, workLocationId: proposed.workLocationId ?? null, kind: proposed.kind },
      jobId: proposed.jobId,
      weeklyHours: proposed.weeklyHours ?? null,
      personId: null,
      payPlacement: shapedPlacement ?? null,
    };
  }
  else {
    relationshipId = proposal.subject.relationshipId;
    current = (await subjectsOf(ctx, [relationshipId], date)).get(relationshipId) ?? null;
    const legalEntityId = proposal.subject.legalEntityId ?? current?.placement.legalEntityId ?? (await people(ctx).employment(ctx, { relationshipId }))?.legalEntityId ?? null;
    if (legalEntityId === null) {
      return { status: 'no_range', range: NOT_CONFIGURED, rangeBefore: null, before: null, after: null, increase: null, warnings: [], facts: empty.facts, pins: [] };
    }
    subject = await proposedSubject(ctx, {
      relationshipId,
      legalEntityId: legalEntityId as Id,
      kind: proposal.subject.kind ?? current?.placement.kind ?? 'employee',
      date,
      changes,
      ...(shapedPlacement === undefined ? {} : { payPlacement: shapedPlacement }),
    });
  }

  const withBefore = current !== null && !hire;
  const ranges = await answerFor(ctx, withBefore && current ? [subject, { ...current, key: `${current.key}:before` }] : [subject], date);
  const range = ranges.get(subject.key) ?? NOT_CONFIGURED;
  const rangeBefore = withBefore && current ? ranges.get(`${current.key}:before`) ?? null : null;
  const promotion = await isPromotion(ctx, { legalEntityId: subject.placement.legalEntityId as Id, code: proposal.reasonCode, on: date });

  // Pay before and after: the proposal's own values, or what is in force.
  const entityCurrency = (await getLegalEntity(ctx, { id: subject.placement.legalEntityId as Id })).currency;
  const beforeGiven = proposal.before && proposal.before[BASE_PAY] !== undefined ? payOf(proposal.before[BASE_PAY], entityCurrency) : null;
  const inForce = beforeGiven ?? (relationshipId && !hire ? await payInForce(ctx, relationshipId, date) : { status: 'none' as const });
  const before: PayReading = inForce === 'unsupported' ? { status: 'none' } : inForce;
  const after: PayReading = changes[BASE_PAY] === undefined ? before : payOf(changes[BASE_PAY], entityCurrency);

  const unplaced = (status: PayReviewStatus): PayProposalReview => ({ status, range, rangeBefore, before: null, after: null, increase: null, warnings: [], facts: { ...empty.facts, promotion }, pins: [] });
  if (range.status !== 'found') return unplaced('no_range');
  if (after.status === 'commission_only') return unplaced('commission_only');
  if (after.status === 'not_comparable') return unplaced('not_comparable');
  if (after.status === 'none') return unplaced(inForce === 'unsupported' && changes[BASE_PAY] === undefined ? 'pay_unsupported' : 'no_pay');

  const structure = (await allStructures(ctx)).find(row => row.id === range.structureId)!;
  const normaliseFor = (pay: PayReading, weeklyHours: string | null): string | null => {
    if (pay.status !== 'comparable') return null;
    const contract: ContractPay = { amount: pay.amount, currency: pay.currency, basis: pay.basis, weeklyHours };
    const result = normalise(contract, structure);
    return result.status === 'normalised' ? result.amount : null;
  };
  const afterPay = normaliseFor(after, subject.weeklyHours);
  if (afterPay === null) return unplaced('not_comparable');
  const beforePay = normaliseFor(before, current?.weeklyHours ?? subject.weeklyHours);

  const policies = relationshipId && !hire
    ? await policiesOf(ctx, relationshipId, date, { hire, promotion, offCycle })
    : { values: NO_POLICIES, pins: [] };
  const outcome = reviewFigures({
    hire,
    promotion,
    offCycle,
    range: { min: range.min, midpoint: range.midpoint, max: range.max, steps: range.steps, stepEnforcement: range.stepEnforcement },
    before: hire ? null : beforePay,
    after: afterPay,
    stepCode: range.step,
    policies: policies.values,
  });
  const warnings: PayReviewWarning[] = outcome.warnings.map(warning => ({
    code: warning.code,
    labelKey: `huvela.compensation.structures.review.warnings.${warning.code}`,
    params: { ...warning.params, currency: range.currency, grade: range.grade.code },
    group: WARNING_GROUP[warning.code] ?? (changes[BASE_PAY] === undefined ? null : BASE_PAY),
  }));
  if (changes.assignment !== undefined && changes[BASE_PAY] === undefined && rangeBefore && !sameRange(range, rangeBefore)) {
    warnings.push({
      code: 'grade_changed_without_pay',
      labelKey: 'huvela.compensation.structures.review.warnings.grade_changed_without_pay',
      params: { grade: range.grade.code, before: rangeBefore.status === 'found' ? rangeBefore.grade.code : '—' },
      group: null,
    });
  }
  const beforeMeasured = !hire && beforePay !== null && outcome.before ? { referencePay: beforePay, position: outcome.before } : null;
  return {
    status: 'reviewed',
    range,
    rangeBefore: rangeBefore && !sameRange(range, rangeBefore) ? rangeBefore : null,
    before: beforeMeasured,
    after: outcome.after ? { referencePay: afterPay, position: outcome.after } : null,
    increase: outcome.increase,
    warnings,
    facts: outcome.facts,
    pins: [{ kind: 'structure_version', ref: range.structureVersionId }, ...policies.pins],
  };
});

// ---------------------------------------------------------------------------------------------
// The registered reviews

/** A Movement as the engine's review hook hands it over (the `people` area's `ProposedMovement`, structurally). */
export interface ReviewedMovement {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: string;
  readonly type: string;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly changes: Readonly<Record<string, unknown>>;
  readonly before: Readonly<Record<string, unknown>>;
  readonly origin: { readonly area: string; readonly ref: string } | null;
}

/** What the engine shows: the copy key, its parameters, and the fact group to point at. */
export interface MovementWarningOut {
  readonly labelKey: string;
  readonly params: Readonly<Record<string, string>>;
  readonly group: string | null;
}

/**
 * Compensation's review of a Movement (`registerMovementReview('compensation', …)`): warnings only,
 * for the four types that may carry the Pay Placement and only when the proposal changes pay, the
 * placement, the Job, the place or the hours. A Movement an Off-cycle Pay Change authorised was
 * reviewed on its own route; it is reviewed again here, as every proposal is, and still only warns.
 */
export async function movementPayReview(ctx: OperationContext, movement: ReviewedMovement): Promise<readonly MovementWarningOut[]> {
  if (!(REVIEWED_TYPES as readonly string[]).includes(movement.type)) return [];
  if (!RELEVANT_GROUPS.some(code => movement.changes[code] !== undefined)) return [];
  const review = await reviewPayProposal(ctx, {
    subject: { relationshipId: movement.relationshipId, legalEntityId: movement.legalEntityId, kind: movement.kind },
    type: movement.type,
    effectiveDate: movement.effectiveDate,
    reasonCode: movement.reasonCode,
    changes: movement.changes,
    before: movement.before,
    offCycle: movement.origin?.area === 'compensation',
  });
  return review.warnings.map(warning => ({ labelKey: warning.labelKey, params: warning.params, group: warning.group }));
}

/** A row of the `pay` area's Collective Adjustment as its reviewers see it (structurally). */
export interface AdjustmentRow {
  readonly relationshipId: Id;
  readonly proposedAmount: string;
  readonly currency: string;
  readonly payUnit: string;
}

/**
 * Compensation's review of the rows of a Collective Adjustment (ADR 0170): a warning on each row
 * the proposed amount leaves below the range minimum or above its maximum. Never a refusal: the row
 * keeps its state and the batch its atomicity.
 */
export async function adjustmentPayReview(
  ctx: OperationContext,
  input: { readonly legalEntityId: Id; readonly effectDate: LocalDate; readonly rows: readonly AdjustmentRow[] },
): Promise<readonly { readonly relationshipId: Id; readonly labelKey: string; readonly params: Readonly<Record<string, string>> }[]> {
  const out: { relationshipId: Id; labelKey: string; params: Readonly<Record<string, string>> }[] = [];
  for (const row of input.rows) {
    const review = await reviewPayProposal(ctx, {
      subject: { relationshipId: row.relationshipId, legalEntityId: input.legalEntityId },
      type: 'pay_change',
      effectiveDate: input.effectDate,
      reasonCode: null,
      changes: { [BASE_PAY]: { amount: row.proposedAmount, currency: row.currency, payUnit: row.payUnit } },
    });
    for (const warning of review.warnings) {
      if (warning.code === 'below_minimum' || warning.code === 'above_maximum') out.push({ relationshipId: row.relationshipId, labelKey: warning.labelKey, params: warning.params });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The Movement form's compensation panel

/** What the panel shows: the review, or `hidden` when the viewer's rule does not reach pay. */
export type PayProposalPanel
  = | ({ readonly visibility: 'shown' } & PayProposalReview)
    | { readonly visibility: 'hidden' };

/**
 * The Movement form's compensation panel: the review of the proposal as the form holds it, for a
 * viewer whose Grant covers `compensation` on the relationship under `huvela.compensation.view`. A
 * relationship outside the viewer's population is `not_found`; inside it but without the class, the
 * answer is `hidden` and carries no figure.
 */
export const payProposalReview = defineQuery('compensation.payProposalReview', async (ctx, input: {
  relationshipId: Id;
  type: string;
  effectiveDate: LocalDate;
  reasonCode?: string | null;
  changes: Readonly<Record<string, unknown>>;
}): Promise<PayProposalPanel> => {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw new HuvelaError('not_found', { params: { subject: 'relationship' }, message: 'compensation: no relationship' });
  const reached = (await reachedPay(ctx, {
    capability: 'huvela.compensation.view',
    subjects: [{ relationshipId: input.relationshipId, personId: employment.personId, legalEntityId: employment.legalEntityId }],
  })).get(input.relationshipId);
  if (!reached) throw new HuvelaError('not_found', { params: { subject: 'relationship' }, message: 'compensation: relationship not reached' });
  if (!reached.pay) return { visibility: 'hidden' };
  const review = await reviewPayProposal(ctx, {
    subject: { relationshipId: input.relationshipId, legalEntityId: employment.legalEntityId },
    type: input.type,
    effectiveDate: input.effectiveDate,
    reasonCode: input.reasonCode ?? null,
    changes: input.changes,
  });
  return { visibility: 'shown', ...review };
});
