/**
 * Bulk operations on Candidacies: what may be done to many Candidacies at once, the cap, and the
 * report. Each item is the single-item command, with its own guards, so one refusal never stops the
 * others; the report says what happened to each.
 *
 * Bulk operations do not create Interviews, assign interviewers or invite to the talent pool.
 */

/** What a bulk operation does to each Candidacy. */
export const BULK_ACTIONS = ['move', 'close', 'hold', 'release', 'wait', 'stop_waiting', 'message', 'add_tag', 'remove_tag'] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

/** Most Candidacies one call takes. */
export const MAX_BULK_ITEMS = 500;

/** What became of one Candidacy: applied, would be applied (a preview), or refused with the rule. */
export type BulkOutcome = 'applied' | 'would_apply' | 'refused';

export interface BulkItemReport {
  readonly candidacyId: string;
  readonly outcome: BulkOutcome;
  /** The error code of a refusal (`domain_rule_violated`, `version_conflict`, `not_found`, …). */
  readonly code: string | null;
  /** The rule a refusal names, when it names one. */
  readonly rule: string | null;
  /** A move that goes backward or skips a stage says so. */
  readonly warning: 'backward' | 'skip' | null;
}

export interface BulkCounts {
  readonly applied: number;
  readonly refused: number;
}

/** What is wrong with the list of Candidacies of a bulk call, if anything. */
export function bulkListProblem(ids: readonly string[]): 'bulk_empty' | 'bulk_too_large' | 'bulk_duplicate' | null {
  if (ids.length === 0) return 'bulk_empty';
  if (ids.length > MAX_BULK_ITEMS) return 'bulk_too_large';
  if (new Set(ids).size !== ids.length) return 'bulk_duplicate';
  return null;
}

/** The counts of a report: what was (or would be) applied and what was refused. */
export function bulkCounts(items: readonly BulkItemReport[]): BulkCounts {
  return {
    applied: items.filter(item => item.outcome !== 'refused').length,
    refused: items.filter(item => item.outcome === 'refused').length,
  };
}
