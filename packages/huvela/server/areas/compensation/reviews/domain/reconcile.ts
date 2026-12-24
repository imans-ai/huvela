/**
 * The reconciliation of a frozen review population: what happened to the people since launch that a
 * compensation holder should look at. Pure. None of it changes the review by itself: each item
 * waits on the worklist until someone includes, excludes or keeps the row.
 *
 * - `new_hire`: eligible today but not in the population (hired or moved in after the launch);
 * - `terminated`: in the population but no longer in force, or ending before the effective date;
 * - `entity_transfer`: now in another Legal Entity than at launch;
 * - `job_change` and `unit_change`: another Job or unit than at launch (a unit change is how a
 *   change of manager shows here);
 * - `pay_change`: an off-cycle pay change applied after launch (reported by the Movement event,
 *   not by this function).
 */
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';

export const RECONCILIATION_KINDS = ['new_hire', 'terminated', 'entity_transfer', 'job_change', 'unit_change', 'pay_change'] as const;
export type ReconciliationKind = (typeof RECONCILIATION_KINDS)[number];

export interface FrozenRow {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly jobId: Id | null;
  readonly unitId: Id | null;
}

export interface CurrentRow {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly jobId: Id | null;
  readonly unitId: Id | null;
  readonly end: LocalDate | null;
}

export interface Finding {
  readonly relationshipId: Id;
  readonly kind: ReconciliationKind;
}

/** The findings, frozen rows first in their order, then new hires in theirs. */
export function reconcile(input: {
  readonly frozen: readonly FrozenRow[];
  readonly current: readonly CurrentRow[];
  readonly eligibleNow: ReadonlySet<Id>;
  readonly effectiveDate: LocalDate;
}): Finding[] {
  const current = new Map(input.current.map(row => [row.relationshipId, row]));
  const frozenIds = new Set(input.frozen.map(row => row.relationshipId));
  const findings: Finding[] = [];
  for (const row of input.frozen) {
    const now = current.get(row.relationshipId);
    if (!now || (now.end !== null && now.end < input.effectiveDate)) {
      findings.push({ relationshipId: row.relationshipId, kind: 'terminated' });
      continue;
    }
    if (now.legalEntityId !== row.legalEntityId) findings.push({ relationshipId: row.relationshipId, kind: 'entity_transfer' });
    if (now.jobId !== row.jobId) findings.push({ relationshipId: row.relationshipId, kind: 'job_change' });
    if (now.unitId !== row.unitId) findings.push({ relationshipId: row.relationshipId, kind: 'unit_change' });
  }
  for (const row of input.current) {
    if (!frozenIds.has(row.relationshipId) && input.eligibleNow.has(row.relationshipId)) findings.push({ relationshipId: row.relationshipId, kind: 'new_hire' });
  }
  return findings;
}

/** The stable key of a finding, so that the same finding is listed once however often it is computed. */
export const findingKey = (finding: Finding, movementId: Id | null = null): string => `${finding.kind}:${finding.relationshipId}${movementId ? `:${movementId}` : ''}`;
