/**
 * What resolution reads of the placement fact groups (`relationships/placement`), in bulk on a
 * date, through the fact-group registry of `relationships/core`: the unit of the Assignment and the
 * mode and named manager of the Reporting Line, with the first later date on which each reading may
 * differ (what a sweep of the graph needs). Dotted-line Managers are never read here: they confer
 * nothing.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type FactReading, factGroup } from '../relationships/core/ports';
import { ASSIGNMENT_GROUP, type AssignmentFact, REPORTING_LINE_GROUP, type ReportingLineFact } from '../relationships/placement';

export interface AssignmentRead {
  readonly unitId: Id | null;
  readonly jobId: Id | null;
}

export interface ReportingLineRead {
  readonly mode: ReportingLineFact['mode'];
  readonly managerRelationshipId: Id | null;
}

/** A reading's value, and the first later date on which the reading may differ (`null`: never). */
export interface Dated<V> {
  readonly value: V | null;
  /** `unknown`: nothing recorded for the date although the relationship may be in force. */
  readonly state: 'known' | 'unknown' | 'none';
  readonly next: LocalDate | null;
}

const parseAssignment = (value: unknown): AssignmentRead => {
  const fact = value as Partial<AssignmentFact> | null;
  return { unitId: fact?.unitId ?? null, jobId: fact?.jobId ?? null };
};

const parseReportingLine = (value: unknown): ReportingLineRead => {
  const fact = value as Partial<ReportingLineFact> | null;
  return { mode: fact?.mode === 'explicit' ? 'explicit' : 'unit_head', managerRelationshipId: fact?.managerRelationshipId ?? null };
};

function dated<V>(reading: FactReading | undefined, on: LocalDate, parse: (value: unknown) => V): Dated<V> {
  if (!reading || reading.state === 'not_applicable') return { value: null, state: 'none', next: null };
  if (reading.state === 'unknown') {
    const next = reading.knownFrom && LocalDate.compare(reading.knownFrom, on) > 0 ? reading.knownFrom : null;
    return { value: null, state: 'unknown', next };
  }
  return { value: parse(reading.value), state: 'known', next: reading.to };
}

async function readGroup<V>(ctx: OperationContext, code: string, relationshipIds: readonly Id[], on: LocalDate, parse: (value: unknown) => V): Promise<Map<Id, Dated<V>>> {
  const group = factGroup(code);
  const out = new Map<Id, Dated<V>>();
  if (!group || relationshipIds.length === 0) return out;
  const readings = await group.read(ctx, { relationshipIds, date: on });
  for (const id of relationshipIds) out.set(id, dated(readings.get(id), on, parse));
  return out;
}

/** The Assignments of many relationships on a date. */
export const assignmentsOn = (ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate) =>
  readGroup(ctx, ASSIGNMENT_GROUP, relationshipIds, on, parseAssignment);

/** The Reporting Lines of many relationships on a date. */
export const reportingLinesOn = (ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate) =>
  readGroup(ctx, REPORTING_LINE_GROUP, relationshipIds, on, parseReportingLine);
