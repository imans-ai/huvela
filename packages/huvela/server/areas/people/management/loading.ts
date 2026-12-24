/**
 * Loads the management graph from what is authoritative: the confirmed relationships (start and end
 * from `relationships/core`), their Assignment and Reporting Line (through the fact-group
 * registry), the unit tree (`org`) and this group's appointments. A proposed change can be laid
 * over it (`GraphOverlay`) so the access diff and the cycle check see the graph as it would be.
 *
 * `graphReader` reads the graph on a date and says when it may next change, so a sweep visits only
 * the dates on which something changes: the projection and the interval checks are built from it.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { unitTree } from '../../org';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { RelationshipKind } from '../relationships/core/domain/traits';
import { peopleRelationship } from '../relationships/core/schema';
import { type Graph, type GraphAppointment, type GraphRelationship, MANAGED_KINDS, type ReportingMode } from './domain/graph';
import { assignmentsOn, reportingLinesOn } from './placement';
import { peopleManagementAppointment } from './schema';

/** A proposed Reporting Line for one relationship over `[from, to)`, laid over what is recorded. */
export interface ProposedReportingLine {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly mode: ReportingMode;
  readonly managerRelationshipId: Id | null;
  /** The unit over the same interval, when the same Movement changes the Assignment. */
  readonly unitId?: Id | null;
}

export interface GraphOverlay {
  /** Appointments added, or replacing the recorded one with the same id. */
  readonly appointments?: readonly GraphAppointment[];
  /** Appointments left out (a cancellation). */
  readonly withoutAppointmentIds?: readonly Id[];
  readonly reportingLine?: ProposedReportingLine;
}

interface RelationshipSpan {
  readonly id: Id;
  /** Typed by the column, whose check constraint admits only the core kinds. */
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

export interface GraphSource {
  readonly relationships: readonly RelationshipSpan[];
  readonly appointments: readonly GraphAppointment[];
  readonly overlay: GraphOverlay;
}

/** The recorded appointments (not cancelled), as the graph reads them. */
export async function recordedAppointments(ctx: OperationContext): Promise<GraphAppointment[]> {
  const rows = await ctx.tx.select().from(peopleManagementAppointment)
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), isNull(peopleManagementAppointment.cancelledAt)));
  return rows.map(row => ({
    id: row.id,
    role: row.role,
    unitId: row.unitId,
    coveredRelationshipId: row.coveredRelationshipId,
    relationshipId: row.relationshipId,
    from: row.fromDate,
    until: row.untilDate,
  }));
}

export async function loadSource(ctx: OperationContext, overlay: GraphOverlay = {}): Promise<GraphSource> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id, kind: peopleRelationship.kind, start: peopleRelationship.startDate, end: peopleRelationship.endDate })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.recordState, 'confirmed')));
  const added = new Map((overlay.appointments ?? []).map(item => [item.id, item]));
  const left = new Set(overlay.withoutAppointmentIds ?? []);
  const recorded = (await recordedAppointments(ctx)).filter(item => !left.has(item.id) && !added.has(item.id));
  return { relationships: rows, appointments: [...recorded, ...added.values()], overlay };
}

const later = (candidate: LocalDate | null, on: LocalDate) => candidate !== null && LocalDate.compare(candidate, on) > 0;
const inSpan = (span: RelationshipSpan, on: LocalDate) => LocalDate.compare(span.start, on) <= 0 && (span.end === null || LocalDate.compare(on, span.end) <= 0);

export interface GraphReading {
  readonly graph: Graph;
  /** The first later date on which anything the graph is built from may change; `null`: never. */
  readonly next: LocalDate | null;
}

export interface GraphReader {
  at(on: LocalDate): Promise<GraphReading>;
}

/** Reads the graph of a source on any date, reusing the unit tree until it changes. */
export function graphReader(ctx: OperationContext, source: GraphSource): GraphReader {
  let tree: { parents: Map<Id, Id | null>; from: LocalDate; until: LocalDate | null } | null = null;

  async function parentsOn(on: LocalDate) {
    const reusable = tree !== null && LocalDate.compare(tree.from, on) <= 0 && (tree.until === null || LocalDate.compare(on, tree.until) < 0);
    if (!reusable) {
      const read = await unitTree(ctx, { on });
      const upcoming = read.upcoming.map(item => item.on).filter(date => later(date, on)).sort(LocalDate.compare);
      tree = { parents: new Map(read.units.map(unit => [unit.id, unit.parentId])), from: on, until: upcoming[0] ?? null };
    }
    return tree!;
  }

  return {
    async at(on) {
      const spans = source.relationships.filter(span => inSpan(span, on));
      const ids = spans.map(span => span.id);
      const assignments = await assignmentsOn(ctx, ids, on);
      const lines = await reportingLinesOn(ctx, ids, on);
      const units = await parentsOn(on);
      const candidates: (LocalDate | null)[] = [units.until];
      for (const span of source.relationships) {
        candidates.push(span.start);
        if (span.end !== null) candidates.push(LocalDate.addDays(span.end, 1));
      }
      for (const appointment of source.appointments) {
        candidates.push(appointment.from);
        if (appointment.until !== null) candidates.push(LocalDate.addDays(appointment.until, 1));
      }
      for (const reading of [...assignments.values(), ...lines.values()]) candidates.push(reading.next);
      const proposed = source.overlay.reportingLine;
      if (proposed) candidates.push(proposed.from, proposed.to);

      const relationships = new Map<Id, GraphRelationship>();
      for (const span of spans) {
        const line = lines.get(span.id)?.value ?? null;
        const holdsHere = proposed !== undefined
          && proposed.relationshipId === span.id
          && LocalDate.compare(proposed.from, on) <= 0
          && (proposed.to === null || LocalDate.compare(on, proposed.to) < 0);
        const override = holdsHere ? proposed : null;
        relationships.set(span.id, {
          id: span.id,
          managed: MANAGED_KINDS.includes(span.kind),
          mode: override ? override.mode : line?.mode ?? null,
          explicitManagerId: override ? override.managerRelationshipId : line?.managerRelationshipId ?? null,
          unitId: override?.unitId ?? assignments.get(span.id)?.value?.unitId ?? null,
        });
      }
      const next = candidates.filter((date): date is LocalDate => later(date, on)).sort(LocalDate.compare)[0] ?? null;
      return { graph: { on, relationships, parents: units.parents, appointments: source.appointments }, next };
    },
  };
}

/** At most this many dates are visited by one sweep; beyond it the graph is taken as settled. */
const MAX_SEGMENTS = 2000;

/** The graph on every date it changes, from `from` until `until` (exclusive; open when `null`). */
export async function sweep(reader: GraphReader, from: LocalDate, until: LocalDate | null = null): Promise<Graph[]> {
  const graphs: Graph[] = [];
  let on: LocalDate | null = from;
  while (on !== null && graphs.length < MAX_SEGMENTS) {
    if (until !== null && LocalDate.compare(on, until) >= 0) break;
    const reading: GraphReading = await reader.at(on);
    graphs.push(reading.graph);
    on = reading.next;
  }
  return graphs;
}

/** The first day anything is recorded: the earliest confirmed start, or `null` with nobody. */
export function earliestDate(source: GraphSource): LocalDate | null {
  const starts = source.relationships.map(span => span.start).sort(LocalDate.compare);
  return starts[0] ?? null;
}
