/**
 * The manager's fixed population, with the exception for exits, composed over People's dated
 * projections.
 */
import { and, count, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { type PopulationSpineRow, myTeam, populationSpine, spine } from '../../areas/people';
import { peopleManagementAppointment, peopleReportingEdge } from '../../areas/people/management/schema';
import { peopleRelationship } from '../../areas/people/relationships/core/schema';
import type { TeamKind, TeamWorkforce } from '../../areas/insights/boards/ports';
import { type ManagerExitsPort, accessContext, managerExitPredicate, population } from '../../kernel/access';
import type { Period } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { Rate } from '../../kernel/quantities';
import { LocalDate } from '../../kernel/time';

const CAPABILITY = 'huvela.team.use';
const HORIZON = 60;
const holds = (row: PopulationSpineRow, on: LocalDate) => row.from <= on && (row.to === null || row.to >= on);
const isHeadcount = (row: PopulationSpineRow) => row.values.counts_as_headcount === 'true';

async function graphOf(ctx: OperationContext, period: Period) {
  const edges = await ctx.tx.select({
    report: peopleReportingEdge.reportRelationshipId,
    manager: peopleReportingEdge.managerRelationshipId,
    substantive: peopleReportingEdge.substantiveRelationshipId,
    from: peopleReportingEdge.validFrom,
    to: peopleReportingEdge.validTo,
  }).from(peopleReportingEdge).where(and(
    eq(peopleReportingEdge.organizationId, ctx.organization.id),
    lte(peopleReportingEdge.validFrom, period.to),
    or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, period.from)),
  ));
  const changes = [...new Set(edges.flatMap(({ from, to }) => to === null ? [from] : [from, to]))].sort();
  const childrenAt = new Map<LocalDate, Map<Id, Set<Id>>>();
  return {
    changes,
    reports(on: LocalDate, roots: readonly Id[]): Set<Id> {
      let children = childrenAt.get(on);
      if (!children) {
        children = new Map();
        for (const edge of edges) {
          if (edge.from > on || (edge.to !== null && edge.to <= on)) continue;
          for (const parent of [edge.manager, edge.substantive]) {
            if (!parent) continue;
            if (!children.has(parent)) children.set(parent, new Set());
            children.get(parent)!.add(edge.report);
          }
        }
        childrenAt.set(on, children);
      }
      const seen = new Set(roots);
      const reports = new Set<Id>();
      const queue = [...roots];
      for (const parent of queue) {
        for (const child of children.get(parent) ?? []) {
          if (seen.has(child)) continue;
          seen.add(child);
          reports.add(child);
          queue.push(child);
        }
      }
      return reports;
    },
  };
}

type Graph = Awaited<ReturnType<typeof graphOf>>;

/** The port serves only the predicate; statistical objections and retention are honoured by the spine. */
export const teamExitPort: ManagerExitsPort = {
  async exitsWhere(ctx, { managerRelationshipId, today, window, column }) {
    const period = { from: window.from, to: window.until };
    const graph = await graphOf(ctx, period);
    const heads = await ctx.tx.select({ unit: peopleManagementAppointment.unitId }).from(peopleManagementAppointment).where(and(
      eq(peopleManagementAppointment.organizationId, ctx.organization.id),
      eq(peopleManagementAppointment.relationshipId, managerRelationshipId),
      eq(peopleManagementAppointment.role, 'head'),
      isNull(peopleManagementAppointment.cancelledAt),
      lte(peopleManagementAppointment.fromDate, today),
      or(isNull(peopleManagementAppointment.untilDate), gte(peopleManagementAppointment.untilDate, today)),
    ));
    const units = new Set(heads.map(({ unit }) => unit));
    const rows = await populationSpine.rows(ctx, {
      period, asKnownAt: null,
      where: ne(peopleRelationship.id, managerRelationshipId),
    }) as readonly PopulationSpineRow[];
    const reportsByDate = new Map<LocalDate, Set<Id>>();
    const ids = rows.flatMap((row) => {
      const end = row.ending;
      if (!end || end.chained || end.lastDay < window.from || end.lastDay > window.until || !isHeadcount(row)) return [];
      if (!reportsByDate.has(end.lastDay)) reportsByDate.set(end.lastDay, graph.reports(end.lastDay, [managerRelationshipId]));
      return row.units.some(unit => units.has(unit as Id)) || reportsByDate.get(end.lastDay)?.has(row.relationshipId)
        ? [row.relationshipId]
        : [];
    });
    return ids.length === 0 ? sql`false` : inArray(column, ids);
  },
};

async function countsOfExits(ctx: OperationContext, personId: Id, roots: readonly Id[], period: Period): Promise<number | null> {
  try {
    const predicates = await Promise.all(roots.map(managerRelationshipId => managerExitPredicate(ctx, {
      managerRelationshipId, window: { from: period.from, until: period.to }, column: peopleRelationship.id,
    })));
    const [result] = await ctx.tx.select({ total: count() }).from(peopleRelationship).where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      ne(peopleRelationship.personId, personId),
      or(...predicates),
    ));
    return result?.total ?? 0;
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return null;
    throw error;
  }
}

async function allowedIds(ctx: OperationContext, ids: readonly Id[], ownPersonId: Id): Promise<Id[]> {
  if (ids.length === 0) return [];
  const where = await population(ctx, { capability: CAPABILITY, subject: populationSpine.subject, subjectKind: populationSpine.subjectKind });
  return (await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship).where(and(
    eq(peopleRelationship.organizationId, ctx.organization.id),
    inArray(peopleRelationship.id, [...ids]),
    ne(peopleRelationship.personId, ownPersonId),
    where,
  ))).map(({ id }) => id);
}

export async function currentTeam(ctx: OperationContext): Promise<PopulationSpineRow[]> {
  const { personId, relationshipIds, today: on } = await accessContext(ctx);
  if (!personId || relationshipIds.length === 0) return [];
  const graph = await graphOf(ctx, { from: on, to: on });
  const relationshipIdsInScope = await allowedIds(ctx, [...graph.reports(on, relationshipIds)], personId);
  return (await spine(ctx, { asOf: on, relationshipIds: relationshipIdsInScope })).filter(row => !row.restricted);
}

function snapshot(rows: readonly PopulationSpineRow[]): TeamKind[] {
  const kinds = new Map<string, { headcount: number; fte: Rate; unknown: boolean }>();
  for (const row of rows) {
    const kind = String(row.values.kind);
    const group = kinds.get(kind) ?? { headcount: 0, fte: Rate.zero, unknown: false };
    if (isHeadcount(row)) {
      group.headcount++;
      if (row.fullTimeEquivalent === null) group.unknown = true;
      else group.fte = group.fte.plus(Rate.parse(row.fullTimeEquivalent));
    }
    kinds.set(kind, group);
  }
  return [...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([kind, group]) => ({
    kind, headcount: group.headcount, fte: group.unknown ? null : Number(group.fte.toDecimalString()),
  }));
}

export async function teamHeadcount(ctx: OperationContext): Promise<number | null> {
  const rows = await currentTeam(ctx);
  return rows.length === 0 ? null : rows.filter(isHeadcount).length;
}

function teamChanges(graph: Graph, roots: readonly Id[], rows: readonly PopulationSpineRow[], on: LocalDate, until: LocalDate) {
  const people = (date: LocalDate) => {
    const ids = graph.reports(date, roots);
    return new Set(rows.filter(row => ids.has(row.relationshipId) && holds(row, date)).map(row => row.personId));
  };
  const cuts = new Set([...graph.changes, ...rows.flatMap(row => row.to === null ? [row.from] : [row.from, LocalDate.addDays(row.to, 1)])]);
  const before = people(on);
  const incoming = new Set<string>();
  const leaving = new Set<string>();
  for (const date of cuts) {
    if (date <= on || date > until) continue;
    const after = people(date);
    for (const id of before) if (!after.has(id)) leaving.add(id);
    for (const id of after) if (!before.has(id)) incoming.add(id);
  }
  return { incoming: incoming.size, leaving: leaving.size };
}

/** Exact relationship-days along the historical reporting line, not today's roster × 365. */
function exposedDays(graph: Graph, roots: readonly Id[], rows: readonly PopulationSpineRow[], period: Period) {
  const end = LocalDate.addDays(period.to, 1);
  const cuts = [...new Set([period.from, ...graph.changes.filter(on => on > period.from && on < end), end])].sort();
  let days = 0;
  for (const [index, from] of cuts.entries()) {
    const until = cuts[index + 1];
    if (!until) break;
    const reports = graph.reports(from, roots);
    for (const row of rows) {
      if (!isHeadcount(row) || !reports.has(row.relationshipId)) continue;
      const start = LocalDate.max(row.from, from);
      const end = row.to === null ? until : LocalDate.min(until, LocalDate.addDays(row.to, 1));
      if (start < end) days += LocalDate.daysBetween(start, end);
    }
  }
  return days;
}

const empty: TeamWorkforce = { current: [], trend: [], incoming: 0, leaving: 0, exits: null, exposureYears: 0, historyIncomplete: false };

export async function teamWorkforce(ctx: OperationContext, period: Period): Promise<TeamWorkforce> {
  const { personId, relationshipIds: roots } = await accessContext(ctx);
  if (personId === null || roots.length === 0) return empty;
  const on = period.to;
  const horizon = LocalDate.addDays(on, HORIZON);
  const graph = await graphOf(ctx, { from: period.from, to: horizon });
  const currentIds = await allowedIds(ctx, [...graph.reports(on, roots)], personId);
  const current = (await spine(ctx, { asOf: on, relationshipIds: currentIds })).filter(row => !row.restricted);
  if (current.length === 0) return empty;

  const prospective = new Set(currentIds);
  for (const date of graph.changes) {
    if (date > on && date <= horizon) for (const id of graph.reports(date, roots)) prospective.add(id);
  }
  const futureIds = new Set(await allowedIds(ctx, [...prospective], personId));
  // People already releases upcoming direct reports to this manager. The ordinary present-day
  // population does not yet contain them; this does not release any further prospective records.
  if (prospective.size > currentIds.length) {
    for (const { relationshipId } of (await myTeam(ctx, {})).incoming) futureIds.add(relationshipId);
  }
  const forward = (await spine(ctx, { period: { from: on, to: horizon }, relationshipIds: [...futureIds] })).filter(row => !row.restricted);
  const { incoming, leaving } = teamChanges(graph, roots, forward, on, horizon);

  const pastIds = new Set(graph.reports(period.from, roots));
  for (const date of graph.changes) {
    if (date > period.from && date <= on) for (const id of graph.reports(date, roots)) pastIds.add(id);
  }
  const history = (await spine(ctx, { period, relationshipIds: [...pastIds] })).filter(row => row.personId !== personId);
  const coverage = await populationSpine.coverage(ctx, { kind: 'organization' }, period);
  const currentSet = new Set(currentIds);
  const trend = Array.from({ length: 12 }, (_, index) => {
    const date = LocalDate.min(on, LocalDate.endOfMonth(LocalDate.addMonths(on, index - 11)));
    const reports = graph.reports(date, roots);
    return { on: date, headcount: coverage.completeSince && date < coverage.completeSince
      ? null
      : history.filter(row =>
        !row.restricted && currentSet.has(row.relationshipId) && reports.has(row.relationshipId) && holds(row, date) && isHeadcount(row),
      ).length };
  });
  return {
    current: snapshot(current), trend, incoming, leaving,
    exits: await countsOfExits(ctx, personId, roots, period),
    exposureYears: exposedDays(graph, roots, history, period) / (LocalDate.daysBetween(period.from, period.to) + 1),
    historyIncomplete: (coverage.completeSince !== null && coverage.completeSince > period.from) || (coverage.notes?.length ?? 0) > 0,
  };
}
