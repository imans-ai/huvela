/**
 * Views of the `treatment` group: a request with its operations and Justifications, a Declared
 * Time, a Contest, each with the names of the worker and of who asked (the worker sees the author
 * of what someone else did to their day). Host User ids are never sent.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import type { worktimeContest, worktimeDeclaredTime,
  worktimeTreatmentRequest,
  ContestState, ContestTarget, DeclaredState, Deviation, Disposition, MarkDirection, OperationKind,
  TreatmentOrigin, TreatmentState } from './schema';
import {
  worktimeJustification, worktimeTreatmentOperation,
} from './schema';

export interface OperationView {
  readonly id: Id;
  readonly kind: OperationKind;
  readonly targetJournalId: Id | null;
  readonly instant: Instant | null;
  readonly timeZone: TimeZone | null;
  readonly direction: MarkDirection | null;
  readonly pairDay: LocalDate | null;
  readonly reasonCode: string | null;
  readonly note: string | null;
}

export interface JustificationView {
  readonly id: Id;
  readonly deviation: Deviation;
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly seconds: number | null;
  readonly evidenceDocumentIds: readonly string[];
  readonly note: string | null;
}

/** Who a row is about and who asked, by name (`null` when the people area knows no name). */
interface Names {
  readonly personName: string | null;
  readonly requesterName: string | null;
}

export interface TreatmentRequestView extends Names {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly operationalDay: LocalDate;
  readonly state: TreatmentState;
  readonly origin: TreatmentOrigin;
  readonly requestedAt: Instant | null;
  readonly reason: string | null;
  readonly needsSecondHolder: boolean;
  readonly approvalCaseId: Id | null;
  readonly decisionComment: string | null;
  readonly decidedAt: Instant | null;
  readonly appliedAt: Instant | null;
  readonly supersededBy: Id | null;
  readonly operations: readonly OperationView[];
  readonly justifications: readonly JustificationView[];
  readonly version: number;
}

type RequestRow = typeof worktimeTreatmentRequest.$inferSelect;
type DeclaredRow = typeof worktimeDeclaredTime.$inferSelect;
type ContestRow = typeof worktimeContest.$inferSelect;

/** The everyday names of the Persons rows are about and of who asked. */
export async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

const nameIn = (names: ReadonlyMap<Id, string>, id: Id | null) => (id === null ? null : names.get(id) ?? null);

/** The views of request rows, with their content. */
export async function requestViews(ctx: OperationContext, rows: readonly RequestRow[]): Promise<TreatmentRequestView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(row => row.id);
  const operations = await ctx.tx.select().from(worktimeTreatmentOperation)
    .where(and(eq(worktimeTreatmentOperation.organizationId, ctx.organization.id), inArray(worktimeTreatmentOperation.requestId, ids)))
    .orderBy(asc(worktimeTreatmentOperation.position));
  const justifications = await ctx.tx.select().from(worktimeJustification)
    .where(and(eq(worktimeJustification.organizationId, ctx.organization.id), inArray(worktimeJustification.requestId, ids)))
    .orderBy(asc(worktimeJustification.createdAt));
  const names = await namesOf(ctx, rows.flatMap(row => [row.personId, row.requesterPersonId]));
  return rows.map(row => ({
    id: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    personName: nameIn(names, row.personId),
    requesterName: nameIn(names, row.requesterPersonId),
    operationalDay: row.operationalDay,
    state: row.state,
    origin: row.origin,
    requestedAt: row.requestedAt,
    reason: row.reason,
    needsSecondHolder: row.needsSecondHolder,
    approvalCaseId: row.approvalCaseId,
    decisionComment: row.decisionComment,
    decidedAt: row.decidedAt,
    appliedAt: row.appliedAt,
    supersededBy: row.supersededBy,
    operations: operations.filter(operation => operation.requestId === row.id).map(operation => ({
      id: operation.id,
      kind: operation.kind,
      targetJournalId: operation.targetJournalId,
      instant: operation.instant,
      timeZone: operation.timeZone,
      direction: operation.direction,
      pairDay: operation.pairDay,
      reasonCode: operation.reasonCode,
      note: operation.note,
    })),
    justifications: justifications.filter(item => item.requestId === row.id).map(item => ({
      id: item.id,
      deviation: item.deviation,
      reasonCode: item.reasonCode,
      disposition: item.disposition,
      seconds: item.seconds,
      evidenceDocumentIds: item.evidenceDocumentIds,
      note: item.note,
    })),
    version: row.version,
  }));
}

export interface DeclaredTimeView extends Names {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly operationalDay: LocalDate;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: TimeZone;
  readonly reasonCode: string;
  readonly note: string | null;
  readonly evidenceDocumentIds: readonly string[];
  readonly state: DeclaredState;
  readonly origin: TreatmentOrigin;
  readonly decisionComment: string | null;
  readonly appliedAt: Instant | null;
  readonly version: number;
}

export function declaredView(row: DeclaredRow, names: ReadonlyMap<Id, string> = new Map()): DeclaredTimeView {
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    personName: nameIn(names, row.personId),
    requesterName: nameIn(names, row.requesterPersonId),
    operationalDay: row.operationalDay,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    timeZone: row.timeZone,
    reasonCode: row.reasonCode,
    note: row.note,
    evidenceDocumentIds: row.evidenceDocumentIds,
    state: row.state,
    origin: row.origin,
    decisionComment: row.decisionComment,
    appliedAt: row.appliedAt,
    version: row.version,
  };
}

export interface ContestView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly target: ContestTarget;
  readonly targetId: Id | null;
  readonly operationalDay: LocalDate | null;
  readonly text: string;
  readonly state: ContestState;
  readonly openedAt: Instant;
  readonly answer: string | null;
  readonly answeredAt: Instant | null;
  readonly version: number;
}

export function contestView(row: ContestRow, names: ReadonlyMap<Id, string> = new Map()): ContestView {
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    personName: nameIn(names, row.personId),
    target: row.target,
    targetId: row.targetId,
    operationalDay: row.operationalDay,
    text: row.text,
    state: row.state,
    openedAt: row.openedAt,
    answer: row.answer,
    answeredAt: row.answeredAt,
    version: row.version,
  };
}
