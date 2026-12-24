/**
 * The one function that says who manages a relationship (ADR 0016 item 5), and what is built on
 * it: reports, managers by level, the population predicates and unit membership. Reports, the
 * access predicates and approver resolution all go through here.
 *
 * - `managerOf` resolves from the recorded facts on the date asked (never from the projection),
 *   and says how the manager was found; at `level` 2 it is the manager's manager.
 * - `reports` and the reporting-line predicate read the projection, which holds every date's
 *   resolution already.
 * - `unitMembers`: relationships assigned to units (with descendants) on a date, for the unit page.
 *
 * Stable reads for other modules' entry points: they run no access projection, as the
 * relationship reads of `relationships/core` do not; the calling module decides access for its
 * own subject. Screens read through `myTeam`, `teamMember` and `unitManagement`.
 */
import { type SQL, and, eq } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { unitDescendants } from '../../org';
import { activeOn } from '../relationships/core/reads';
import { peopleRelationship } from '../relationships/core/schema';
import { type Graph, type ManagerSource, headOf, reportsOf, resolveAtLevel } from './domain/graph';
import { graphReader, loadSource } from './loading';
import { assignmentsOn } from './placement';
import { edgesOn, reportingLineCondition } from './projection';

export interface ManagerView {
  /** The manager's relationship, or `null` when `source` is `none`. */
  readonly relationshipId: Id | null;
  readonly source: ManagerSource;
  /** For `acting`: the covered holder (`null` for a vacant headship); otherwise the manager. */
  readonly substantiveRelationshipId: Id | null;
}

/** The graph on a date, read from the recorded facts. */
export async function graphOn(ctx: OperationContext, on: LocalDate): Promise<Graph> {
  return (await graphReader(ctx, await loadSource(ctx)).at(on)).graph;
}

/**
 * The line manager of a relationship on a date (`level` 2: the manager's manager), how it was
 * found (`explicit`, `unit_head`, `inherited`, `acting`, `none`) and, when acting, the substantive
 * holder. A Contract Coordinator, a Dotted-line Manager or a Substitute is never returned; an
 * explicit manager whose relationship ended gives `none`.
 */
export const managerOf = defineQuery('people.managerOf', async (ctx, input: { relationshipId: Id; date: LocalDate; level?: number }): Promise<ManagerView> => {
  const graph = await graphOn(ctx, LocalDate.parse(input.date));
  return resolveAtLevel(graph, input.relationshipId, input.level ?? 1);
});

/** The managers of a relationship level by level, up to `levels` (default 3), stopping at the first level with nobody. */
export const managersByLevel = defineQuery('people.managersByLevel', async (ctx, input: { relationshipId: Id; date: LocalDate; levels?: number }): Promise<readonly ManagerView[]> => {
  const graph = await graphOn(ctx, LocalDate.parse(input.date));
  const out: ManagerView[] = [];
  for (let level = 1; level <= (input.levels ?? 3); level += 1) {
    const found = resolveAtLevel(graph, input.relationshipId, level);
    if (!found.relationshipId) break;
    out.push(found);
  }
  return out;
});

export interface ReportsView {
  /** The reports, level by level, each once. */
  readonly ids: readonly Id[];
  /** The same set as a condition on a column of relationship ids, for another module's query. */
  where(column: AnyPgColumn): SQL;
}

/** The relationships that report to a manager on a date, directly (`depth` 1) or down to `depth` levels (default: every level). */
export const reports = defineQuery('people.reports', async (ctx, input: { relationshipId: Id; date: LocalDate; depth?: number }): Promise<ReportsView> => {
  const on = LocalDate.parse(input.date);
  const depth = input.depth ?? Number.POSITIVE_INFINITY;
  const ids = reportsOf(await edgesOn(ctx, on), [input.relationshipId], depth);
  return {
    ids,
    where: column => reportingLineCondition(ctx, { managerIds: [input.relationshipId], on, column, ...(Number.isFinite(depth) ? { depth } : {}) }),
  };
});

/** The relationships assigned, on a date, to `unitIds` (with their descendants unless `direct`). */
export async function unitMembers(ctx: OperationContext, input: { unitIds: readonly Id[]; on: LocalDate; direct?: boolean }): Promise<Id[]> {
  if (input.unitIds.length === 0) return [];
  const units = new Set(input.direct ? input.unitIds : await unitDescendants(ctx, { unitIds: input.unitIds, on: input.on }));
  const active = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), activeOn(ctx, { date: input.on, column: peopleRelationship.id })));
  const assignments = await assignmentsOn(ctx, active.map(row => row.id), input.on);
  return [...assignments].flatMap(([id, reading]) => (reading.value?.unitId && units.has(reading.value.unitId) ? [id] : []));
}

/** The substantive head of a unit on a date, or `null` when the headship is vacant. */
export async function unitHeadOf(ctx: OperationContext, input: { unitId: Id; on: LocalDate }): Promise<Id | null> {
  return headOf(await graphOn(ctx, input.on), input.unitId);
}
