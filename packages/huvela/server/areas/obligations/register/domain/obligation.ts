/**
 * The rules of an Obligation, pure (ADR 0053): its stored states and the moves between them,
 * evidence levels and what completes an Obligation, urgency computed from the due date, lateness
 * stored at delivery, and the reconciliation of what a producer reports against what the register
 * holds.
 *
 * Nothing here reads a table or a clock: callers pass "today" and the rows.
 */
import { LocalDate } from '../../../../kernel/time';

/** The stored states. "Upcoming", "due soon" and "overdue" are computed, never stored. */
export const OBLIGATION_STATES = ['open', 'delivered', 'fulfilled', 'returned', 'not_applicable', 'waived', 'cancelled'] as const;
export type ObligationState = (typeof OBLIGATION_STATES)[number];

/** States in which the Obligation still asks for something (a delivered one lacks the evidence its definition needs). */
export const LIVE_STATES = ['open', 'delivered', 'returned'] as const satisfies readonly ObligationState[];

export const isLive = (state: ObligationState): boolean => (LIVE_STATES as readonly ObligationState[]).includes(state);

/**
 * How strongly an attempt is proven: the deliverer's word (`claimed`), a document of what was
 * delivered (`document`), or the counterparty's receipt (`receipt`). "Delivered without a receipt"
 * is weaker and shown so.
 */
export const EVIDENCE_LEVELS = ['claimed', 'document', 'receipt'] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

/** What completes an Obligation, as its definition says. `payment`: a document proving the payment. */
export const COMPLETION_EVIDENCE = ['none', 'document', 'receipt', 'payment'] as const;
export type CompletionEvidence = (typeof COMPLETION_EVIDENCE)[number];

/** Who delivers: the employer's own people, or the external processor (the "who files" setting for filings). */
export const DELIVERERS = ['employer', 'processor'] as const;
export type Deliverer = (typeof DELIVERERS)[number];

/** The urgency of an Obligation on a date, computed. */
export const URGENCIES = ['upcoming', 'due_soon', 'due_today', 'overdue', 'closed'] as const;
export type Urgency = (typeof URGENCIES)[number];

const RANK: Readonly<Record<EvidenceLevel, number>> = { claimed: 0, document: 1, receipt: 2 };

/** One attempt's evidence, as far as completion is concerned. */
export interface AttemptEvidence {
  readonly level: EvidenceLevel;
  /** The document proves a payment. */
  readonly paymentProof: boolean;
}

/** Whether an attempt's evidence completes an Obligation that asks for `required`. */
export function meetsCompletion(required: CompletionEvidence, attempt: AttemptEvidence): boolean {
  switch (required) {
    case 'none':
      return true;
    case 'document':
      return RANK[attempt.level] >= RANK.document;
    case 'receipt':
      return attempt.level === 'receipt';
    case 'payment':
      return attempt.paymentProof && RANK[attempt.level] >= RANK.document;
  }
}

/**
 * Why an attempt is refused as typed, or `null`: a level above `claimed` needs a Document or a
 * receipt, `receipt` needs the counterparty's receipt, a payment proof needs a Document.
 */
export function attemptProblem(attempt: AttemptEvidence & { readonly documentId: string | null; readonly receipt: string | null }): 'evidence_required' | 'receipt_required' | 'payment_needs_document' | null {
  if (attempt.level === 'receipt' && !attempt.receipt) return 'receipt_required';
  if (attempt.level === 'document' && !attempt.documentId) return 'evidence_required';
  if (attempt.paymentProof && !attempt.documentId) return 'payment_needs_document';
  return null;
}

/**
 * The urgency of an Obligation on `today`: closed when it no longer asks for anything; overdue
 * after its due date while live (a delivered one whose evidence falls short is still live, as
 * "evidence missing"); due soon inside the lead time.
 */
export function urgencyOf(input: { readonly state: ObligationState; readonly due: LocalDate; readonly leadDays: number; readonly today: LocalDate }): Urgency {
  if (!isLive(input.state)) return 'closed';
  const days = LocalDate.daysBetween(input.today, input.due);
  if (days < 0) return 'overdue';
  if (days === 0) return 'due_today';
  if (days <= input.leadDays) return 'due_soon';
  return 'upcoming';
}

/** Days late at delivery: `0` on time, the calendar days after the due date otherwise. */
export function daysLate(due: LocalDate, deliveredOn: LocalDate): number {
  return Math.max(0, LocalDate.daysBetween(due, deliveredOn));
}

/** The state after an attempt: fulfilled when its evidence meets the definition, otherwise delivered with evidence missing. */
export function stateAfterAttempt(required: CompletionEvidence, attempt: AttemptEvidence): 'delivered' | 'fulfilled' {
  return meetsCompletion(required, attempt) ? 'fulfilled' : 'delivered';
}

/** Whether a person may record that an Obligation does not apply: only before anything was delivered. */
export function canMarkNotApplicable(state: ObligationState): boolean {
  return state === 'open' || state === 'returned';
}

/** Whether a person may waive an Obligation: an Organization-defined one, while live. Never a statutory duty. */
export function canWaive(state: ObligationState, waivable: boolean): boolean {
  return waivable && isLive(state);
}

// ---------------------------------------------------------------------------------------------
// Reconciliation

/** One Obligation a producer's fact gives rise to now: its key (definition code and the fact's reference, never a date). */
export interface ExpectedObligation {
  readonly key: string;
}

/** One Obligation the register holds for the same fact. */
export interface HeldObligation {
  readonly key: string;
  readonly state: ObligationState;
}

export interface Reconciliation<E extends ExpectedObligation> {
  /** Expected and not held (or held only as cancelled): to open. */
  readonly open: readonly E[];
  /** Held while open or returned, no longer expected: to cancel (trigger reversed). */
  readonly cancel: readonly string[];
  /** Held and already delivered or fulfilled, no longer expected: a person decides. */
  readonly decide: readonly string[];
  /** Expected and held live: to refresh (a moved fact date moves the due date of an open one). */
  readonly keep: readonly E[];
}

/**
 * Compares what a fact gives rise to now with what the register holds for it. Opening is
 * idempotent by key; a cancelled occurrence expected again is opened as a new row. Nothing
 * delivered is ever cancelled silently, and nothing closed by a person (fulfilled, waived, not
 * applicable) is reopened.
 */
export function reconcile<E extends ExpectedObligation>(expected: readonly E[], held: readonly HeldObligation[]): Reconciliation<E> {
  const heldByKey = new Map<string, HeldObligation>();
  for (const row of held) {
    const current = heldByKey.get(row.key);
    // A key may have cancelled rows and one that is not; the one that is not wins.
    if (!current || current.state === 'cancelled') heldByKey.set(row.key, row);
  }
  const expectedKeys = new Set(expected.map(item => item.key));
  const open: E[] = [];
  const keep: E[] = [];
  for (const item of expected) {
    const row = heldByKey.get(item.key);
    if (!row || row.state === 'cancelled') open.push(item);
    else keep.push(item);
  }
  const cancel: string[] = [];
  const decide: string[] = [];
  for (const [key, row] of heldByKey) {
    if (expectedKeys.has(key)) continue;
    if (row.state === 'open' || row.state === 'returned') cancel.push(key);
    else if (row.state === 'delivered' || row.state === 'fulfilled') decide.push(key);
  }
  return { open, cancel, decide, keep };
}
