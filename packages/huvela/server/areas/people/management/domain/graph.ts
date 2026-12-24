/**
 * Who manages whom on one date, as pure functions over a loaded graph (ADR 0016). The graph is what
 * is in force on the date: the relationships with their reporting mode, named manager and unit, the
 * unit tree, and the head and acting appointments.
 *
 * - `explicit` mode: the named manager, or nobody when that relationship is not in force (an ended
 *   manager is never replaced silently). An Acting Manager covering the named manager stands in.
 * - `unit_head` mode: the head of the assigned unit. A person who heads the unit, or a vacant
 *   headship, walks up the tree (`inherited`). An Acting Manager over a headship stands in for the
 *   head for the period and leaves the substantive holder on record (`null` when vacant).
 * - A relationship whose kind is not managed (a contractor, an external worker: their Contract
 *   Coordinator is never a manager) has no manager. Dotted lines are never read here.
 *
 * `findCycle` walks every chain; a graph in which a chain returns to its start is refused by the
 * commands, over every date of the interval they change.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { RelationshipKind } from '../../relationships/core/domain/traits';

export const APPOINTMENT_ROLES = ['head', 'acting'] as const;
export type AppointmentRole = (typeof APPOINTMENT_ROLES)[number];

export const MANAGER_SOURCES = ['explicit', 'unit_head', 'inherited', 'acting', 'none'] as const;
export type ManagerSource = (typeof MANAGER_SOURCES)[number];

export const REPORTING_MODES = ['unit_head', 'explicit'] as const;
export type ReportingMode = (typeof REPORTING_MODES)[number];

/** The relationship kinds that have a line manager (ADR 0014: never a contractor or an external worker). */
export const MANAGED_KINDS: readonly RelationshipKind[] = ['employee', 'intern', 'officer'];

/** A relationship in force on the graph's date, as resolution reads it. */
export interface GraphRelationship {
  readonly id: Id;
  /** Whether its kind has a line manager. */
  readonly managed: boolean;
  /** `null` when no reporting line is recorded for the date: the unit head rule applies. */
  readonly mode: ReportingMode | null;
  readonly explicitManagerId: Id | null;
  /** `null` when no assignment is recorded for the date. */
  readonly unitId: Id | null;
}

export interface GraphAppointment {
  readonly id: Id;
  readonly role: AppointmentRole;
  readonly unitId: Id | null;
  readonly coveredRelationshipId: Id | null;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  /** Last day, inclusive. */
  readonly until: LocalDate | null;
}

export interface Graph {
  readonly on: LocalDate;
  /** The relationships in force on `on`. */
  readonly relationships: ReadonlyMap<Id, GraphRelationship>;
  /** Each open unit's parent on `on`. */
  readonly parents: ReadonlyMap<Id, Id | null>;
  /** Every appointment that is not cancelled; those not in force on `on` are ignored. */
  readonly appointments: readonly GraphAppointment[];
}

export interface Resolution {
  readonly relationshipId: Id | null;
  readonly source: ManagerSource;
  readonly substantiveRelationshipId: Id | null;
}

/** A resolution with whether the missing manager needs HR (nobody manages a relationship that is not the top of the tree). */
export interface ResolvedEdge extends Resolution {
  readonly missing: boolean;
}

export const NO_MANAGER: Resolution = Object.freeze({ relationshipId: null, source: 'none', substantiveRelationshipId: null });

export function appointmentInForce(appointment: Pick<GraphAppointment, 'from' | 'until'>, on: LocalDate): boolean {
  return LocalDate.compare(appointment.from, on) <= 0 && (appointment.until === null || LocalDate.compare(on, appointment.until) <= 0);
}

/** The appointments in force on the graph's date whose appointee is in force too, by what they hold. */
interface Holders {
  readonly heads: ReadonlyMap<Id, Id>;
  readonly actingUnits: ReadonlyMap<Id, Id>;
  readonly actingManagers: ReadonlyMap<Id, Id>;
}

const holdersCache = new WeakMap<Graph, Holders>();

function holdersOf(graph: Graph): Holders {
  const cached = holdersCache.get(graph);
  if (cached) return cached;
  const heads = new Map<Id, Id>();
  const actingUnits = new Map<Id, Id>();
  const actingManagers = new Map<Id, Id>();
  for (const appointment of graph.appointments) {
    if (!appointmentInForce(appointment, graph.on) || !graph.relationships.has(appointment.relationshipId)) continue;
    if (appointment.role === 'head' && appointment.unitId) heads.set(appointment.unitId, appointment.relationshipId);
    else if (appointment.role === 'acting' && appointment.unitId) actingUnits.set(appointment.unitId, appointment.relationshipId);
    else if (appointment.role === 'acting' && appointment.coveredRelationshipId) actingManagers.set(appointment.coveredRelationshipId, appointment.relationshipId);
  }
  const holders = { heads, actingUnits, actingManagers };
  holdersCache.set(graph, holders);
  return holders;
}

/** The substantive head of a unit on the graph's date, or `null` when the headship is vacant. */
export function headOf(graph: Graph, unitId: Id): Id | null {
  return holdersOf(graph).heads.get(unitId) ?? null;
}

/** Whether a relationship holds a substantive headship on the graph's date. */
export function headsAUnit(graph: Graph, relationshipId: Id): boolean {
  return [...holdersOf(graph).heads.values()].includes(relationshipId);
}

/** A named manager, through the Acting Manager covering them when there is one (and it is not the report itself). */
function throughCover(graph: Graph, reportId: Id | null, managerId: Id, source: 'explicit' | 'unit_head' | 'inherited'): Resolution {
  const cover = holdersOf(graph).actingManagers.get(managerId);
  if (cover && cover !== reportId) return { relationshipId: cover, source: 'acting', substantiveRelationshipId: managerId };
  return { relationshipId: managerId, source, substantiveRelationshipId: managerId };
}

/** The line manager of one relationship on the graph's date, and how it was found. */
export function resolveManager(graph: Graph, relationshipId: Id): Resolution {
  const relationship = graph.relationships.get(relationshipId);
  if (!relationship || !relationship.managed) return NO_MANAGER;
  if (relationship.mode === 'explicit') {
    const managerId = relationship.explicitManagerId;
    if (!managerId || managerId === relationshipId || !graph.relationships.has(managerId)) return NO_MANAGER;
    return throughCover(graph, relationshipId, managerId, 'explicit');
  }
  return walkUnits(graph, relationshipId, relationship.unitId);
}

/**
 * The unit head rule from a unit upward, for `reportId` (`null`: an ordinary member who heads
 * nothing). A unit the report heads, substantively or acting, or a vacant headship is passed by.
 */
function walkUnits(graph: Graph, reportId: Id | null, startUnitId: Id | null): Resolution {
  const { actingUnits } = holdersOf(graph);
  let unitId = startUnitId;
  let walked = false;
  const seen = new Set<Id>();
  while (unitId && !seen.has(unitId)) {
    seen.add(unitId);
    const head = headOf(graph, unitId);
    const acting = actingUnits.get(unitId) ?? null;
    const headsThisUnit = reportId !== null && (head === reportId || acting === reportId);
    if (!headsThisUnit) {
      if (acting) return { relationshipId: acting, source: 'acting', substantiveRelationshipId: head };
      if (head) return throughCover(graph, reportId, head, walked ? 'inherited' : 'unit_head');
    }
    walked = true;
    unitId = graph.parents.get(unitId) ?? null;
  }
  return NO_MANAGER;
}

/** Who manages an ordinary member of a unit on the graph's date (the unit page shows it). */
export function resolveForUnit(graph: Graph, unitId: Id): Resolution {
  return walkUnits(graph, null, unitId);
}

/**
 * The manager at `level` (1: the line manager, 2: the manager's manager). Above an Acting Manager
 * the walk continues from the substantive holder when there is one, so cover never shortens the
 * chain.
 */
export function resolveAtLevel(graph: Graph, relationshipId: Id, level: number): Resolution {
  let current: Id | null = relationshipId;
  let result: Resolution = NO_MANAGER;
  const seen = new Set<Id>([relationshipId]);
  for (let step = 0; step < Math.max(1, level); step += 1) {
    if (!current) return NO_MANAGER;
    result = resolveManager(graph, current);
    if (!result.relationshipId) return NO_MANAGER;
    current = result.source === 'acting' && result.substantiveRelationshipId ? result.substantiveRelationshipId : result.relationshipId;
    if (seen.has(current)) return NO_MANAGER;
    seen.add(current);
  }
  return result;
}

/** Every relationship's resolution on the graph's date, with whether a missing manager needs HR. */
export function resolveAll(graph: Graph): Map<Id, ResolvedEdge> {
  const out = new Map<Id, ResolvedEdge>();
  for (const relationship of graph.relationships.values()) {
    if (!relationship.managed) continue;
    const resolution = resolveManager(graph, relationship.id);
    out.set(relationship.id, { ...resolution, missing: resolution.source === 'none' && !headsAUnit(graph, relationship.id) });
  }
  return out;
}

/** A chain that returns to where it started, as the relationships in it; `null` when there is none. */
export function findCycle(graph: Graph): Id[] | null {
  const resolved = new Map<Id, Id | null>();
  for (const relationship of graph.relationships.values()) resolved.set(relationship.id, resolveManager(graph, relationship.id).relationshipId);
  const done = new Set<Id>();
  for (const start of resolved.keys()) {
    if (done.has(start)) continue;
    const path: Id[] = [];
    const onPath = new Set<Id>();
    let current: Id | null = start;
    while (current && !done.has(current)) {
      if (onPath.has(current)) return path.slice(path.indexOf(current));
      onPath.add(current);
      path.push(current);
      current = resolved.get(current) ?? null;
    }
    for (const id of path) done.add(id);
  }
  return null;
}

/**
 * The first date of an interval on which a chain returns to its start, given the graph on every
 * date the interval changes (oldest first), with the relationships of the chain; `null` when no
 * date has one.
 */
export function firstCycle(graphs: readonly Graph[]): { readonly on: LocalDate; readonly chain: readonly Id[] } | null {
  for (const graph of graphs) {
    const chain = findCycle(graph);
    if (chain) return { on: graph.on, chain };
  }
  return null;
}

export function sameResolution(a: ResolvedEdge | undefined, b: ResolvedEdge | undefined): boolean {
  if (!a || !b) return a === b;
  return a.relationshipId === b.relationshipId && a.source === b.source && a.substantiveRelationshipId === b.substantiveRelationshipId && a.missing === b.missing;
}

/** One change of manager between two resolutions of the same date. */
export interface ManagerChange {
  readonly relationshipId: Id;
  readonly before: Resolution;
  readonly after: Resolution;
}

/** What differs between two graphs' resolutions (the access diff of an appointment). */
export function diffResolutions(before: ReadonlyMap<Id, ResolvedEdge>, after: ReadonlyMap<Id, ResolvedEdge>): ManagerChange[] {
  const ids = new Set([...before.keys(), ...after.keys()]);
  const changes: ManagerChange[] = [];
  for (const id of ids) {
    const was = before.get(id);
    const now = after.get(id);
    if (was?.relationshipId === now?.relationshipId && was?.source === now?.source) continue;
    changes.push({ relationshipId: id, before: was ?? NO_MANAGER, after: now ?? NO_MANAGER });
  }
  return changes.sort((a, b) => (a.relationshipId < b.relationshipId ? -1 : 1));
}

/** One row of the projection: a report's resolution over `[from, to)`. */
export interface EdgeInterval extends ResolvedEdge {
  readonly reportRelationshipId: Id;
  readonly from: LocalDate;
  /** First day it no longer holds; `null` when open. */
  readonly to: LocalDate | null;
}

/**
 * Turns the resolutions of consecutive segments (each holding from its date to the next segment's)
 * into intervals, merging a report's equal resolutions across segments.
 */
export function toIntervals(segments: readonly { readonly from: LocalDate; readonly edges: ReadonlyMap<Id, ResolvedEdge> }[]): EdgeInterval[] {
  const open = new Map<Id, { edge: ResolvedEdge; from: LocalDate }>();
  const out: EdgeInterval[] = [];
  for (const segment of segments) {
    for (const [id, current] of open) {
      if (sameResolution(current.edge, segment.edges.get(id))) continue;
      out.push({ ...current.edge, reportRelationshipId: id, from: current.from, to: segment.from });
      open.delete(id);
    }
    for (const [id, edge] of segment.edges) if (!open.has(id)) open.set(id, { edge, from: segment.from });
  }
  for (const [id, current] of open) out.push({ ...current.edge, reportRelationshipId: id, from: current.from, to: null });
  return out;
}

/** The reports of `managerIds` from direct edges, level by level down to `depth`, each once. */
export function reportsOf(edges: ReadonlyMap<Id, Resolution>, managerIds: readonly Id[], depth: number): Id[] {
  const found: Id[] = [];
  const seen = new Set<Id>(managerIds);
  let level = [...managerIds];
  for (let step = 0; step < depth && level.length > 0; step += 1) {
    const next: Id[] = [];
    for (const [report, resolution] of edges) {
      if (seen.has(report) || !resolution.relationshipId) continue;
      if (level.includes(resolution.relationshipId)) next.push(report);
    }
    for (const id of next) seen.add(id);
    found.push(...next);
    level = next;
  }
  return found;
}
