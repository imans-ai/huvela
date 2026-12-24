/**
 * The Position part of the Assignment fact group (ADR 0017): what the placement group's
 * `assignment` validation and apply ask, so the equality between a Position and its holders'
 * Assignments lives in one place.
 *
 * With position management off an Assignment references no Position. With it on, it must reference
 * one (the Position held before when the Movement names none), its unit and Job are the Position's
 * (filled in when the Movement leaves them out, refused when it names others), and `org` checks the
 * state, the Legal Entity and the capacity with the holder's full-time equivalent over the interval
 * the row would hold.
 */
import { checkPositionHold, positionManagementOn } from '../../../org';
import { HuvelaError } from '../../../../kernel/errors';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { FactGroupContext, FactIssue } from '../core/ports';
import { contractTermsTimeline } from '../core/timelines';

const CONTRACT_TERMS_GROUP = 'contract_terms';

/** The full-time equivalent of a relationship's contract terms on a date; `'1'` when none is stated or none is known. */
export async function fteOn(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<string> {
  const reading = await contractTermsTimeline.at(ctx, { subjectId: relationshipId, date });
  return reading.state === 'known' ? reading.value.fullTimeEquivalent ?? '1' : '1';
}

export interface PositionHoldResult {
  /** The Position the Assignment references, or `null`. */
  readonly positionId: Id | null;
  /** The Position's unit and Job, which the Assignment carries; `null` when no Position is known. */
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly issues: readonly FactIssue[];
}

/** The holder's full-time equivalent: the one the same Movement proposes, else the one in force. */
async function fteOf(ctx: OperationContext, context: FactGroupContext): Promise<string> {
  const proposed = context.earlier?.[CONTRACT_TERMS_GROUP] as { fullTimeEquivalent?: string | null } | undefined;
  if (proposed?.fullTimeEquivalent) return proposed.fullTimeEquivalent;
  return fteOn(ctx, context.relationshipId, context.effectiveDate);
}

/**
 * The Position an Assignment proposed from `context.effectiveDate` to `lastDay` (inclusive; `null`:
 * open) would reference, the unit and Job it then carries, and the issues. `positionId` is what the
 * Movement names; `before` the Position in force.
 */
export async function positionForAssignment(ctx: OperationContext, input: {
  readonly positionId: Id | null;
  readonly before: Id | null;
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly context: FactGroupContext;
  readonly lastDay: LocalDate | null;
}): Promise<PositionHoldResult> {
  const { context } = input;
  const named = input.positionId;
  // The common case while the setting is off: nothing named, nothing held, nothing to check.
  if (named === null && input.before === null && !(await positionManagementOn(ctx))) return { positionId: null, unitId: null, jobId: null, issues: [] };
  const check = await checkPositionHold(ctx, {
    relationshipId: context.relationshipId,
    legalEntityId: context.legalEntityId,
    positionId: named ?? input.before,
    from: context.effectiveDate,
    until: input.lastDay === null ? null : LocalDate.addDays(input.lastDay, 1),
    fte: await fteOf(ctx, context),
    unitId: input.unitId,
    jobId: input.jobId,
  });
  if (!check.required) {
    // Off: a Position held before stays on the row untouched only if nobody names one; naming one is refused.
    return { positionId: null, unitId: null, jobId: null, issues: named ? check.issues.map(toFactIssue) : [] };
  }
  return {
    positionId: check.position?.id ?? named ?? null,
    unitId: check.position?.unitId ?? null,
    jobId: check.position?.jobId ?? null,
    issues: check.issues.map(toFactIssue),
  };
}

const toFactIssue = (issue: { field: string; labelKey: string; params?: Readonly<Record<string, string>> }): FactIssue =>
  ({ field: [issue.field], labelKey: issue.labelKey, ...(issue.params ? { params: issue.params } : {}) });

/**
 * Before an Assignment row is written: refuses, with the first issue as a typed error, a row that
 * no longer satisfies the Position rules on its effective date (a stale proposal). Capacity is
 * checked from the effective date on, as the row's end is not known here.
 */
export async function assertPositionHold(ctx: OperationContext, input: {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly effectiveDate: LocalDate;
  readonly value: { readonly unitId: Id; readonly jobId: Id; readonly positionId: Id | null };
  readonly lastDay?: LocalDate | null;
}): Promise<void> {
  if (input.value.positionId === null && !(await positionManagementOn(ctx))) return;
  const check = await checkPositionHold(ctx, {
    relationshipId: input.relationshipId,
    legalEntityId: input.legalEntityId,
    positionId: input.value.positionId,
    from: input.effectiveDate,
    until: input.lastDay ? LocalDate.addDays(input.lastDay, 1) : null,
    fte: await fteOn(ctx, input.relationshipId, input.effectiveDate),
    unitId: input.value.unitId,
    jobId: input.value.jobId,
  });
  const [first] = check.issues;
  if (!first) return;
  throw new HuvelaError('domain_rule_violated', {
    i18nKey: first.labelKey,
    params: first.params ?? {},
    message: `people: ${first.rule}`,
    details: { rule: first.rule, issues: [{ path: ['assignment', first.field], code: first.rule, message: first.labelKey }] },
  });
}
