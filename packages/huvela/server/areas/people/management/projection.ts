/**
 * The derived projection `people_reporting_edge` (ADR 0016 item 5): who manages whom, with
 * validity intervals, rebuilt from a date onward whenever something that `managerOf` reads changes
 * (an appointment here; an Assignment, a Reporting Line, a hire or an ending through
 * `people.movement.applied.v1`; the unit tree through `org.unit.changed.v1`). It is never
 * authoritative: `managerOf` resolves from the recorded facts, and the projection serves `reports`
 * and the population predicates, which need SQL.
 *
 * A rebuild returns what changed (each report whose manager differs from a date on), so the caller
 * publishes `people.management.changed.v1`, tells the managers concerned and watches a missing
 * manager.
 */
import { type SQL, and, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type EdgeInterval, type ResolvedEdge, resolveAll, sameResolution, toIntervals } from './domain/graph';
import { type GraphOverlay, earliestDate, graphReader, loadSource, sweep } from './loading';
import { peopleReportingEdge } from './schema';

type EdgeRow = typeof peopleReportingEdge.$inferSelect;

/** A report whose resolved manager differs from `on`, as the rebuild found it. */
export interface EdgeChange {
  readonly relationshipId: Id;
  readonly on: LocalDate;
  readonly before: ResolvedEdge | null;
  readonly after: ResolvedEdge | null;
}

export interface RebuildResult {
  readonly changes: readonly EdgeChange[];
  /** The intervals now recorded from the rebuild date on. */
  readonly intervals: readonly EdgeInterval[];
}

const toEdge = (row: EdgeRow): ResolvedEdge => ({
  relationshipId: row.managerRelationshipId,
  source: row.source,
  substantiveRelationshipId: row.substantiveRelationshipId,
  missing: row.missing,
});

const holds = (row: { validFrom: LocalDate; validTo: LocalDate | null }, on: LocalDate) =>
  LocalDate.compare(row.validFrom, on) <= 0 && (row.validTo === null || LocalDate.compare(on, row.validTo) < 0);

/** The recorded rows that hold on or after `from`. */
async function rowsFrom(ctx: OperationContext, from: LocalDate): Promise<EdgeRow[]> {
  return ctx.tx.select().from(peopleReportingEdge)
    .where(and(eq(peopleReportingEdge.organizationId, ctx.organization.id), or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, from))));
}

/** The intervals the recorded facts (with an optional overlay) give from `from` on. */
export async function computeIntervals(ctx: OperationContext, from: LocalDate, overlay: GraphOverlay = {}): Promise<{ intervals: EdgeInterval[]; dates: LocalDate[] }> {
  const source = await loadSource(ctx, overlay);
  const graphs = await sweep(graphReader(ctx, source), from);
  const segments = graphs.map(graph => ({ from: graph.on, edges: resolveAll(graph) }));
  return { intervals: toIntervals(segments), dates: segments.map(segment => segment.from) };
}

/**
 * Rebuilds the projection from `from` on (default: the first day anything is recorded) and returns
 * what changed. The caller holds the organisation-design lock when the rebuild follows its own
 * write; a rebuild after another module's event takes it too, so rebuilds never interleave.
 */
export async function rebuildEdges(ctx: CommandContext, input: { from?: LocalDate | null } = {}): Promise<RebuildResult> {
  const source = await loadSource(ctx);
  const first = earliestDate(source);
  const from = input.from && first ? LocalDate.max(input.from, first) : input.from ?? first;
  if (from === null) return { changes: [], intervals: [] };
  const { intervals, dates } = await computeIntervals(ctx, from);
  const old = await rowsFrom(ctx, from);

  // What changed: on each date the new intervals change, compare with the recorded rows.
  const changes: EdgeChange[] = [];
  const reports = new Set([...intervals.map(item => item.reportRelationshipId), ...old.map(row => row.reportRelationshipId)]);
  const checkDates = [...new Set([from, ...dates, ...old.flatMap(row => [row.validFrom, ...(row.validTo ? [row.validTo] : [])])])]
    .filter(date => LocalDate.compare(date, from) >= 0)
    .sort(LocalDate.compare);
  for (const report of reports) {
    const mine = intervals.filter(item => item.reportRelationshipId === report);
    const theirs = old.filter(row => row.reportRelationshipId === report);
    let previous: { before: ResolvedEdge | null; after: ResolvedEdge | null } | null = null;
    for (const on of checkDates) {
      const after = mine.find(item => holds({ validFrom: item.from, validTo: item.to }, on)) ?? null;
      const beforeRow = theirs.find(row => holds(row, on));
      const before = beforeRow ? toEdge(beforeRow) : null;
      const state = { before, after };
      const differs = !sameResolution(before ?? undefined, after ?? undefined);
      const moved = previous === null || !sameResolution(previous.after ?? undefined, after ?? undefined) || !sameResolution(previous.before ?? undefined, before ?? undefined);
      if (differs && moved) changes.push({ relationshipId: report, on, before, after });
      previous = state;
    }
  }

  // Clip the rows that started before `from`, drop the rest, write the new intervals.
  const org = eq(peopleReportingEdge.organizationId, ctx.organization.id);
  await ctx.tx.delete(peopleReportingEdge).where(and(org, gte(peopleReportingEdge.validFrom, from)));
  const clipped = old.filter(row => LocalDate.compare(row.validFrom, from) < 0);
  for (const row of clipped) {
    const continued = intervals.find(item => item.reportRelationshipId === row.reportRelationshipId && item.from === from && sameResolution(item, toEdge(row)));
    await ctx.tx.update(peopleReportingEdge)
      .set({ validTo: continued ? continued.to : from })
      .where(and(org, eq(peopleReportingEdge.id, row.id)));
  }
  const continuedIds = new Set(clipped
    .filter(row => intervals.some(item => item.reportRelationshipId === row.reportRelationshipId && item.from === from && sameResolution(item, toEdge(row))))
    .map(row => row.reportRelationshipId));
  const fresh = intervals.filter(item => !(item.from === from && continuedIds.has(item.reportRelationshipId)));
  if (fresh.length > 0) {
    await ctx.tx.insert(peopleReportingEdge).values(fresh.map(item => ({
      id: newId(),
      organizationId: ctx.organization.id,
      reportRelationshipId: item.reportRelationshipId,
      managerRelationshipId: item.relationshipId,
      substantiveRelationshipId: item.substantiveRelationshipId,
      source: item.source,
      missing: item.missing,
      validFrom: item.from,
      validTo: item.to,
    })));
  }
  return { changes, intervals };
}

/** The direct edges holding on a date, keyed by report. */
export async function edgesOn(ctx: OperationContext, on: LocalDate): Promise<Map<Id, ResolvedEdge>> {
  const rows = await ctx.tx.select().from(peopleReportingEdge)
    .where(and(
      eq(peopleReportingEdge.organizationId, ctx.organization.id),
      lte(peopleReportingEdge.validFrom, on),
      or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, on)),
    ));
  return new Map(rows.map(row => [row.reportRelationshipId, toEdge(row)]));
}

/** Every recorded interval of some reports, for history screens, oldest first. */
export async function intervalsOf(ctx: OperationContext, reportIds: readonly Id[], window: { from: LocalDate; to: LocalDate }): Promise<EdgeRow[]> {
  if (reportIds.length === 0) return [];
  const rows = await ctx.tx.select().from(peopleReportingEdge)
    .where(and(
      eq(peopleReportingEdge.organizationId, ctx.organization.id),
      inArray(peopleReportingEdge.reportRelationshipId, [...reportIds]),
      lt(peopleReportingEdge.validFrom, window.to),
      or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, window.from)),
    ));
  return rows.sort((a, b) => LocalDate.compare(a.validFrom, b.validFrom));
}

/** Rows naming `managerIds` as manager or substantive holder in a window (incoming and leaving reports). */
export async function edgesOfManagers(ctx: OperationContext, managerIds: readonly Id[], window: { from: LocalDate; to: LocalDate }): Promise<EdgeRow[]> {
  if (managerIds.length === 0) return [];
  const ids = [...managerIds];
  return ctx.tx.select().from(peopleReportingEdge)
    .where(and(
      eq(peopleReportingEdge.organizationId, ctx.organization.id),
      or(inArray(peopleReportingEdge.managerRelationshipId, ids), inArray(peopleReportingEdge.substantiveRelationshipId, ids)),
      lt(peopleReportingEdge.validFrom, window.to),
      or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, window.from)),
    ));
}

/** The deepest walk an "every level" reporting line follows. */
const ALL_LEVELS = 64;

/**
 * Population predicate "reporting line": `column` is a relationship that reports, down to `depth`
 * levels (every level when omitted), on `on`, to one of `managerIds` as manager or as the
 * substantive holder an Acting Manager covers. A recursive walk over the projection's rows of the
 * date, so it costs one query whatever the depth.
 */
export function reportingLineCondition(ctx: OperationContext, input: { managerIds: readonly Id[]; on: LocalDate; depth?: number; column: AnyPgColumn }): SQL {
  if (input.managerIds.length === 0) return sql`false`;
  const depth = Math.max(1, Math.min(input.depth ?? ALL_LEVELS, ALL_LEVELS));
  const ids = sql.join(input.managerIds.map(id => sql`${id}::uuid`), sql`, `);
  const holdsOn = sql`"edge"."organization_id" = ${ctx.organization.id} and "edge"."valid_from" <= ${input.on} and ("edge"."valid_to" is null or "edge"."valid_to" > ${input.on})`;
  return sql`${input.column} in (
    with recursive "line" ("report", "level") as (
      select "edge"."report_relationship_id", 1 from ${peopleReportingEdge} as "edge"
        where ${holdsOn} and ("edge"."manager_relationship_id" in (${ids}) or "edge"."substantive_relationship_id" in (${ids}))
      union
      select "edge"."report_relationship_id", "line"."level" + 1 from ${peopleReportingEdge} as "edge"
        join "line" on "edge"."manager_relationship_id" = "line"."report" or "edge"."substantive_relationship_id" = "line"."report"
        where ${holdsOn} and "line"."level" < ${depth}
    )
    select "report" from "line")`;
}
