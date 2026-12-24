/**
 * The rules of where a relationship sits (ADR 0015 item 1, ADR 0016 items 2 and 7), as pure
 * functions over what the structure modules answered. Pure.
 *
 * - `referenceIssue`: whether a unit, a Job, a Function or a Cost Centre may be pointed at by a row
 *   of a relationship of a Legal Entity: valid on the row's first day, of that Legal Entity (or
 *   unrestricted), usable as a Function where it is one, and still valid on the row's last day, so
 *   a row never outlives what it points at.
 * - `allocationOrDefault`: a Cost Allocation as stored: the one proposed, or the unit's default
 *   Cost Centre copied at 100% when the Movement omits it. The copy is a value from then on:
 *   changing the unit's default never rewrites a relationship.
 * - `usedAfter`: whether rows point at something on or after a date, given each row's interval and
 *   the relationship's last day (the `org.usage` answer).
 * - `reportingLineIssues`: the shape of a Reporting Line and the rules on its named manager and
 *   Dotted-line Managers that need no graph (the graph is the `management` group's).
 */
import type { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export const REPORTING_MODES = ['unit_head', 'explicit'] as const;
export type ReportingMode = (typeof REPORTING_MODES)[number];

/** Where a structure record stands on a date, as `org.resolveStructure` answers. */
export type Standing = 'valid' | 'not_yet' | 'ended' | 'missing';

/** What the structure modules say about a record on one date. */
export interface ReferenceRecord {
  readonly standing: Standing;
  /** The Legal Entity it is restricted to; `null` when any may use it. */
  readonly legalEntityId: Id | null;
  /** For a Job: whether a Function may reference it on the date. */
  readonly usableAsFunction?: boolean;
}

export type ReferenceKind = 'unit' | 'job' | 'function' | 'cost_centre';

export type ReferenceIssue = 'unknown' | 'not_valid' | 'other_legal_entity' | 'not_usable_as_function' | 'ends_during';

/**
 * The issue with pointing a row at a record, or `null`. `first` is the record on the row's first
 * day; `last` on its last day, or `null` when the row has no end it can know of (the relationship's
 * end is not known yet), in which case the record must not end at all.
 */
export function referenceIssue(kind: ReferenceKind, input: { first: ReferenceRecord | undefined; last: ReferenceRecord | undefined; legalEntityId: Id }): ReferenceIssue | null {
  const { first, last } = input;
  if (!first || first.standing === 'missing') return 'unknown';
  if (first.standing !== 'valid') return 'not_valid';
  if (first.legalEntityId !== null && first.legalEntityId !== input.legalEntityId) return 'other_legal_entity';
  if (kind === 'function' && first.usableAsFunction !== true) return 'not_usable_as_function';
  if (last && last.standing !== 'valid') return 'ends_during';
  return null;
}

/** One share of a Cost Allocation. */
export interface Share {
  readonly costCentreId: Id;
  readonly share: string;
}

/**
 * The allocation a Movement records: the proposed shares when there are any, otherwise the unit's
 * default Cost Centre at 100% (`copied`), or `no_default` when the unit has none.
 */
export function allocationOrDefault(proposed: readonly Share[] | null | undefined, unitDefault: Id | null): { readonly shares: readonly Share[]; readonly copied: boolean } | { readonly issue: 'no_default' } {
  if (proposed && proposed.length > 0) return { shares: proposed.map(row => ({ costCentreId: row.costCentreId, share: String(row.share).trim() })), copied: false };
  if (unitDefault === null) return { issue: 'no_default' };
  return { shares: [{ costCentreId: unitDefault, share: '1' }], copied: true };
}

/** A believed row that points at something, with its interval and its relationship's last day. */
export interface PointingRow {
  readonly from: LocalDate;
  /** First day it no longer holds; `null` when open. */
  readonly to: LocalDate | null;
  /** The relationship's last day (inclusive); `null` while it has no end. */
  readonly relationshipEnd: LocalDate | null;
}

/** Whether a row holds on `after` or any later day while its relationship lasts. */
export function usedAfter(row: PointingRow, after: LocalDate): boolean {
  const first = LocalDate.compare(row.from, after) >= 0 ? row.from : after;
  if (row.to !== null && LocalDate.compare(first, row.to) >= 0) return false;
  return row.relationshipEnd === null || LocalDate.compare(first, row.relationshipEnd) <= 0;
}

/** A relationship that may be named on a Reporting Line, as the relationship core describes it. */
export interface CandidateManager {
  readonly id: Id;
  readonly personId: Id;
  /** Whether its traits allow managing on the date. */
  readonly mayManage: boolean;
  /** Whether it is confirmed and in force (or starting) on the date. */
  readonly inForce: boolean;
}

export type ReportingIssue
  = | { readonly field: 'mode'; readonly issue: 'mode_unknown' }
    | { readonly field: 'managerRelationshipId'; readonly issue: 'manager_required' | 'manager_not_allowed' | 'manager_unknown' | 'manager_is_self' | 'manager_may_not_manage' | 'manager_not_in_force' }
    | { readonly field: 'dottedLineIds'; readonly issue: 'dotted_line_unknown' | 'dotted_line_is_self' | 'dotted_line_repeated' };

/**
 * The issues of a Reporting Line for the relationship `self` (of Person `personId`): `explicit`
 * needs a named manager, `unit_head` takes none; the manager is a relationship that exists, is not
 * the Person's own (any of their relationships), may manage and is in force on the date; it may
 * belong to another Legal Entity. A Dotted-line Manager exists, is not the Person's own and is
 * listed once; it carries no right, so its traits do not matter.
 */
export function reportingLineIssues(input: {
  readonly mode: string;
  readonly managerRelationshipId: Id | null;
  readonly dottedLineIds: readonly Id[];
  readonly self: { readonly id: Id; readonly personId: Id };
  readonly candidates: ReadonlyMap<Id, CandidateManager>;
}): ReportingIssue[] {
  const issues: ReportingIssue[] = [];
  if (!(REPORTING_MODES as readonly string[]).includes(input.mode)) issues.push({ field: 'mode', issue: 'mode_unknown' });
  const own = (id: Id) => id === input.self.id || input.candidates.get(id)?.personId === input.self.personId;
  if (input.mode === 'explicit' && input.managerRelationshipId === null) issues.push({ field: 'managerRelationshipId', issue: 'manager_required' });
  if (input.mode === 'unit_head' && input.managerRelationshipId !== null) issues.push({ field: 'managerRelationshipId', issue: 'manager_not_allowed' });
  if (input.mode === 'explicit' && input.managerRelationshipId !== null) {
    const manager = input.candidates.get(input.managerRelationshipId);
    if (own(input.managerRelationshipId)) issues.push({ field: 'managerRelationshipId', issue: 'manager_is_self' });
    else if (!manager) issues.push({ field: 'managerRelationshipId', issue: 'manager_unknown' });
    else if (!manager.mayManage) issues.push({ field: 'managerRelationshipId', issue: 'manager_may_not_manage' });
    else if (!manager.inForce) issues.push({ field: 'managerRelationshipId', issue: 'manager_not_in_force' });
  }
  const seen = new Set<Id>();
  for (const id of input.dottedLineIds) {
    if (seen.has(id)) issues.push({ field: 'dottedLineIds', issue: 'dotted_line_repeated' });
    else if (own(id)) issues.push({ field: 'dottedLineIds', issue: 'dotted_line_is_self' });
    else if (!input.candidates.has(id)) issues.push({ field: 'dottedLineIds', issue: 'dotted_line_unknown' });
    seen.add(id);
  }
  return issues;
}

/** The last day a row starting on `from` can be known to hold: the day before the next row, else the relationship's last day, else `null` (open). */
export function lastDayOf(input: { from: LocalDate; nextFrom: LocalDate | null; relationshipEnd: LocalDate | null }): LocalDate | null {
  const candidates = [input.nextFrom ? LocalDate.addDays(input.nextFrom, -1) : null, input.relationshipEnd].filter((day): day is LocalDate => day !== null);
  if (candidates.length === 0) return null;
  const last = candidates.reduce((a, b) => (LocalDate.compare(a, b) <= 0 ? a : b));
  return LocalDate.compare(last, input.from) < 0 ? input.from : last;
}
