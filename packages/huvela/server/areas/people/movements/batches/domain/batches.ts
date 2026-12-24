/**
 * The rules of a Movement Batch (ADR 0015 item 5). Pure.
 *
 * - Membership is frozen when the batch is drafted: the relationships a filter matched (or the rows
 *   of a sheet named) are the batch; a new match of the filter never joins later (`freezeMembership`).
 * - After submission, removing rows keeps the decisions taken; adding rows needs a new approval
 *   (`membershipChange`).
 * - A row whose basis went stale returns the batch to draft (`stateAfterApproval`).
 * - Common values are merged into each row's values in force, so every Movement still carries
 *   absolute values (`mergeCommon`).
 */
import type { Id } from '../../../../../kernel/ids';

/** The states of a batch. `split`: no route covered it whole, so its rows went into the batches it was split into. */
export const BATCH_STATES = ['draft', 'pending', 'applied', 'rejected', 'withdrawn', 'split'] as const;
export type BatchState = (typeof BATCH_STATES)[number];

/** Where a batch's rows came from. */
export const BATCH_SOURCES = ['filter', 'sheet', 'reorganization'] as const;
export type BatchSource = (typeof BATCH_SOURCES)[number];

/**
 * The Movement types a batch may carry: the types that change facts of relationships already
 * confirmed. A hire drafts a relationship, and terminations and reinstatements have their own
 * flows, so none of them is offered in bulk.
 */
export const BATCH_MOVEMENT_TYPES = ['job_change', 'transfer', 'reporting_change', 'contract_change', 'pay_change'] as const;
export type BatchMovementType = (typeof BATCH_MOVEMENT_TYPES)[number];

export const isBatchMovementType = (value: string): value is BatchMovementType => (BATCH_MOVEMENT_TYPES as readonly string[]).includes(value);

/** The states in which rows may still be added or removed. */
export const EDITABLE_STATES: readonly BatchState[] = ['draft', 'pending'];

/**
 * The frozen membership of a batch: every candidate once, in the order found, without the ones
 * outside the author's population (they are reported, never silently dropped by the caller).
 */
export function freezeMembership(candidates: readonly Id[], reachable: ReadonlySet<Id>): { readonly members: readonly Id[]; readonly outside: readonly Id[] } {
  const members: Id[] = [];
  const outside: Id[] = [];
  const seen = new Set<Id>();
  for (const id of candidates) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (reachable.has(id)) members.push(id);
    else outside.push(id);
  }
  return { members, outside };
}

/** How a membership changed, and whether the change needs a new approval. */
export interface MembershipChange {
  readonly added: readonly Id[];
  readonly removed: readonly Id[];
  /** `none`, `removal` (decisions kept), `addition` or `mixed` (a new approval round). */
  readonly kind: 'none' | 'removal' | 'addition' | 'mixed';
  readonly needsApproval: boolean;
}

/**
 * Compares two memberships of a batch. Removing rows from a batch being decided keeps the
 * decisions; adding any row (with or without removals) asks for a new approval, since nobody
 * approved the new rows.
 */
export function membershipChange(before: readonly Id[], after: readonly Id[], state: BatchState): MembershipChange {
  const was = new Set(before);
  const is = new Set(after);
  const added = after.filter(id => !was.has(id));
  const removed = before.filter(id => !is.has(id));
  const kind = added.length === 0 && removed.length === 0
    ? 'none'
    : added.length === 0
      ? 'removal'
      : removed.length === 0 ? 'addition' : 'mixed';
  return { added, removed, kind, needsApproval: state === 'pending' && (kind === 'addition' || kind === 'mixed') };
}

/** Whether a membership change is allowed in a state: only a draft or a batch being decided can change. */
export function canChangeMembership(state: BatchState): boolean {
  return EDITABLE_STATES.includes(state);
}

/**
 * What happens to a batch whose Approval Case approved it: applied when every row's basis still
 * holds; back to draft, naming the stale rows, when any changed. All or none: one stale row stops
 * every row.
 */
export function stateAfterApproval(rows: readonly { readonly relationshipId: Id; readonly stale: boolean }[]): { readonly state: 'applied' | 'draft'; readonly stale: readonly Id[] } {
  const stale = rows.filter(row => row.stale).map(row => row.relationshipId);
  return stale.length > 0 ? { state: 'draft', stale } : { state: 'applied', stale: [] };
}

/** The batch state an Approval Case's other outcomes lead to. */
export function stateAfterResolution(outcome: 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled'): BatchState {
  if (outcome === 'rejected') return 'rejected';
  if (outcome === 'returned') return 'draft';
  return 'withdrawn';
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * One row's proposed values from the batch's common values: for each group, the value in force with
 * the common fields laid over it (a field set to `null` or left out keeps the value in force), so a
 * Movement carries the whole absolute value of its group, never a delta.
 */
export function mergeCommon(before: Readonly<Record<string, unknown>>, common: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [group, value] of Object.entries(common)) {
    if (value === undefined) continue;
    const held = before[group];
    if (!isObject(value) || !isObject(held)) {
      out[group] = value;
      continue;
    }
    const laid: Record<string, unknown> = { ...held };
    for (const [field, item] of Object.entries(value)) {
      if (item !== null && item !== undefined && item !== '') laid[field] = item;
    }
    out[group] = laid;
  }
  return out;
}

/**
 * The revision an Approval Case is about: the batch's version and its members, so the same
 * submission is recognised and a change of members is a new revision.
 */
export function revisionOf(version: number, members: readonly Id[]): string {
  return `${version}:${[...members].sort().join(',')}`;
}

/** Splits members into the groups the approvals module named, keeping each member once and in the batch's order. */
export function splitMembers(members: readonly Id[], groups: readonly (readonly Id[])[]): Id[][] {
  const groupOf = new Map<Id, number>();
  groups.forEach((group, index) => {
    for (const id of group) {
      if (!groupOf.has(id)) groupOf.set(id, index);
    }
  });
  const out: Id[][] = groups.map(() => []);
  const rest: Id[] = [];
  for (const id of members) {
    const index = groupOf.get(id);
    if (index === undefined) rest.push(id);
    else out[index]!.push(id);
  }
  if (rest.length > 0) out.push(rest);
  return out.filter(group => group.length > 0);
}
