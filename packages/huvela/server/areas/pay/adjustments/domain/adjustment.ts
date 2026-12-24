/**
 * The Collective Adjustment's rules that need no database (ADR 0170): its states
 * and what each allows, how a resolved case moves it, how a row is revised and how a revised amount
 * is carried into the later intervals a retroactive clause rebuilds, and the decisions of a lapsed
 * clause review. Pure.
 */
import { Money } from '../../../../kernel/quantities';
import type { LocalDate } from '../../../../kernel/time';
import type { RowSegment, RowState } from '../ports';

export const ADJUSTMENT_STATES = ['draft', 'previewed', 'pending', 'applied', 'withdrawn'] as const;
export type AdjustmentState = (typeof ADJUSTMENT_STATES)[number];

/** The decisions of a lapsed clause review. */
export const LAPSED_DECISIONS = ['continue_as_policy', 'stop_from', 'provisional_pending_successor'] as const;
export type LapsedDecision = (typeof LAPSED_DECISIONS)[number];

/** Rows may be revised and the adjustment previewed while nobody is deciding it. */
export const canEdit = (state: AdjustmentState): boolean => state === 'draft' || state === 'previewed';

/** Withdrawn before it applies, whoever is deciding it. */
export const canWithdraw = (state: AdjustmentState): boolean => state === 'draft' || state === 'previewed' || state === 'pending';

/** The rows a submission is refused for: any left for review, or none to apply. */
export function submissionRefusal(state: AdjustmentState, rows: readonly { readonly state: RowState }[]): 'not_previewed' | 'rows_need_review' | 'nothing_to_apply' | null {
  if (state !== 'previewed') return 'not_previewed';
  if (rows.some(row => row.state === 'needs_review')) return 'rows_need_review';
  if (!rows.some(row => row.state === 'resolved')) return 'nothing_to_apply';
  return null;
}

/** Where a resolved case leaves a pending adjustment (applying it is the command's work). */
export function stateAfterResolution(outcome: 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled'): 'apply' | 'draft' | 'withdrawn' {
  if (outcome === 'approved') return 'apply';
  if (outcome === 'returned') return 'draft';
  return 'withdrawn';
}

/** One interval of base pay from the effect date on, as a row keeps it for its rebuild and its staleness check. */
export interface BasisSegment {
  readonly from: LocalDate;
  readonly rowId: string;
  readonly amount: string | null;
}

/** Whether the base pay a row was planned on changed since (another Movement, a Correction, a cancellation). */
export function isStale(basis: readonly BasisSegment[], current: readonly BasisSegment[]): boolean {
  if (basis.length !== current.length) return true;
  return basis.some((segment, index) => {
    const now = current[index]!;
    return now.rowId !== segment.rowId || now.from !== segment.from || now.amount !== segment.amount;
  });
}

/**
 * A row revised to an amount on the effect date: its later intervals carry the same increase over
 * what was recorded in each. The basis's first interval is the one in force on the effect date.
 */
export function carriedSegments(basis: readonly BasisSegment[], proposedAmount: string, currency: string): RowSegment[] {
  const [first, ...later] = basis;
  if (!first || first.amount === null) return [];
  const increase = Money.parse(proposedAmount, currency).minus(Money.parse(first.amount, currency));
  return later.filter(segment => segment.amount !== null).map(segment => ({
    from: segment.from,
    rowId: segment.rowId as RowSegment['rowId'],
    oldAmount: Money.parse(segment.amount!, currency).toDecimalString(),
    newAmount: Money.parse(segment.amount!, currency).plus(increase).toDecimalString(),
  }));
}

/** What a revision may set: resolved with an amount never below the base, or excluded with a reason. Answers the refusal's rule. */
export function revisionRefusal(input: {
  readonly rowReason: string | null;
  readonly rowState: RowState;
  readonly state: 'resolved' | 'excluded';
  readonly proposedAmount: string | null;
  readonly amountOnEffectDate: string | null;
  readonly currency: string | null;
  readonly note: string;
}): 'note_required' | 'not_covered' | 'amount_required' | 'amount_invalid' | 'below_current' | null {
  if (input.note.trim() === '') return 'note_required';
  if (input.state === 'excluded') return null;
  // Whom the agreement covers is a person's Applicability Decision, never a row's revision.
  if (input.rowState === 'excluded' && input.rowReason === 'not_covered') return 'not_covered';
  if (input.proposedAmount === null || input.currency === null || input.amountOnEffectDate === null) return 'amount_required';
  let proposed: Money;
  try {
    proposed = Money.parse(input.proposedAmount, input.currency);
  }
  catch {
    return 'amount_invalid';
  }
  if (proposed.isNegative()) return 'amount_invalid';
  if (proposed.compare(Money.parse(input.amountOnEffectDate, input.currency)) < 0) return 'below_current';
  return null;
}

/** A lapsed clause decision's dates: `stop_from` and `continue_as_policy` need a first day, `provisional_pending_successor` a review date. */
export function lapsedRefusal(input: { readonly decision: LapsedDecision; readonly from: LocalDate | null; readonly reviewOn: LocalDate | null; readonly lapsedOn: LocalDate }): 'from_required' | 'from_before_lapse' | 'review_required' | 'review_before_lapse' | null {
  if (input.decision === 'provisional_pending_successor') {
    if (input.reviewOn === null) return 'review_required';
    return input.reviewOn < input.lapsedOn ? 'review_before_lapse' : null;
  }
  if (input.from === null) return 'from_required';
  return input.from < input.lapsedOn ? 'from_before_lapse' : null;
}
