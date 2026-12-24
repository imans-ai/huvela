/**
 * The planning hierarchy and the Decision Package (ADR 0062). Pure.
 *
 * - A participant belongs to the budget unit of the nearest organisational unit above (or at) its
 *   own unit that has one, or to the first root when none does.
 * - **Nobody plans their own row**: a row whose Person is the unit's planner moves to the unit
 *   above; at the root it stays and is planned by compensation alone (in calibration).
 * - A Decision Package exports the facts its route reads: `budget_exceeded`, `exception_count`,
 *   `any_above_max`, `any_below_min`, `max_increase_percent` and `promotion_count`.
 * - Rows of anyone who would decide a package go to a package of their own, which that person
 *   never decides (`splitForDeciders`).
 */
import type { Id } from '../../../../kernel/ids';
import { compare, parse } from '../../structures/domain/decimal';
import type { RowFlag } from './guidance';

export interface BudgetUnitNode {
  readonly id: Id;
  readonly parentId: Id | null;
  /** The organisational unit it plans, or `null` for a unit of its own. */
  readonly unitId: Id | null;
  readonly plannerPersonId: Id;
}

export interface Placement {
  readonly budgetUnitId: Id;
  /** The row was moved away from its own planner (it is theirs). */
  readonly routedUpward: boolean;
  /** At the root and the planner's own: only compensation plans it. */
  readonly plannedByCompensation: boolean;
}

/** Where a participant is planned, or `null` when the review has no budget unit. */
export function placeParticipant(units: readonly BudgetUnitNode[], participant: { readonly personId: Id; readonly unitLine: readonly Id[] }): Placement | null {
  const root = units.find(unit => unit.parentId === null) ?? units[0];
  if (!root) return null;
  let home = root;
  for (const unitId of participant.unitLine) {
    const found = units.find(unit => unit.unitId === unitId);
    if (found) {
      home = found;
      break;
    }
  }
  if (home.plannerPersonId !== participant.personId) return { budgetUnitId: home.id, routedUpward: false, plannedByCompensation: false };
  const seen = new Set<Id>([home.id]);
  let current = home;
  while (current.plannerPersonId === participant.personId) {
    const parent = current.parentId === null ? undefined : units.find(unit => unit.id === current.parentId);
    if (!parent || seen.has(parent.id)) return { budgetUnitId: current.id, routedUpward: true, plannedByCompensation: true };
    seen.add(parent.id);
    current = parent;
  }
  return { budgetUnitId: current.id, routedUpward: true, plannedByCompensation: false };
}

/** The units of a subtree: the unit and every unit below it. */
export function subtreeOf(units: readonly BudgetUnitNode[], rootId: Id): Set<Id> {
  const out = new Set<Id>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const unit of units) {
      if (unit.parentId !== null && out.has(unit.parentId) && !out.has(unit.id)) {
        out.add(unit.id);
        grew = true;
      }
    }
  }
  return out;
}

/** The first problem of a hierarchy (a cycle, an unknown parent, two roots planning one unit), or `null`. */
export function hierarchyProblem(units: readonly BudgetUnitNode[]): string | null {
  if (units.length === 0) return 'budget_units_required';
  const ids = new Set(units.map(unit => unit.id));
  if (ids.size !== units.length) return 'budget_unit_duplicate';
  for (const unit of units) {
    if (unit.parentId !== null && !ids.has(unit.parentId)) return 'budget_unit_parent';
    const seen = new Set<Id>();
    let current: BudgetUnitNode | undefined = unit;
    while (current && current.parentId !== null) {
      if (seen.has(current.id)) return 'budget_unit_cycle';
      seen.add(current.id);
      const parentId: Id = current.parentId;
      current = units.find(candidate => candidate.id === parentId);
    }
  }
  const planned = units.flatMap(unit => (unit.unitId ? [unit.unitId] : []));
  if (new Set(planned).size !== planned.length) return 'budget_unit_same_org_unit';
  return null;
}

export interface PackageRow {
  readonly personId: Id;
  readonly increasePercent: string | null;
  readonly flags: readonly RowFlag[];
  readonly promotion: boolean;
}

export interface PackageFacts {
  readonly budget_exceeded: boolean;
  readonly exception_count: number;
  readonly any_above_max: boolean;
  readonly any_below_min: boolean;
  readonly max_increase_percent: number;
  readonly promotion_count: number;
}

const EXCEPTIONS: readonly RowFlag[] = ['outside_guideline', 'above_maximum', 'below_minimum'];

/** The facts a package's route reads. */
export function packageFacts(rows: readonly PackageRow[], budgetExceeded: boolean): PackageFacts {
  let max = '0';
  for (const row of rows) if (row.increasePercent !== null && compare(parse(row.increasePercent), parse(max)) > 0) max = row.increasePercent;
  return {
    budget_exceeded: budgetExceeded,
    exception_count: rows.filter(row => row.flags.some(flag => EXCEPTIONS.includes(flag))).length,
    any_above_max: rows.some(row => row.flags.includes('above_maximum')),
    any_below_min: rows.some(row => row.flags.includes('below_minimum')),
    max_increase_percent: Number(max),
    promotion_count: rows.filter(row => row.promotion).length,
  };
}

/** The rows a package's deciders may decide, and the rows about the deciders themselves. */
export function splitForDeciders<R extends { readonly personId: Id }>(rows: readonly R[], deciders: ReadonlySet<Id>): { readonly ordinary: R[]; readonly deciders: R[] } {
  return {
    ordinary: rows.filter(row => !deciders.has(row.personId)),
    deciders: rows.filter(row => deciders.has(row.personId)),
  };
}
