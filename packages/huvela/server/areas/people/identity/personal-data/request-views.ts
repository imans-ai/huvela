/**
 * Reading Personal Data Change Requests through the access module. The person reads their own under
 * the self rule; staff read them under `huvela.people.manage`, which the group registers as reached
 * by no derived rule, so a line manager never reads a request about a report. The proposed values
 * keep the field group's Data Class: a reader without it gets the request without them.
 */
import { type SQL, and, desc, eq, inArray, sql } from 'drizzle-orm';
import { readWithAccess } from '../../../../kernel/access';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { Instant, LocalDate } from '../../../../kernel/time';
import { SELF_CAPABILITY, type Reader } from './about';
import type { FieldGroup, Policy } from './domain/policy';
import type { ChangeKind, RequestState } from './domain/requests';
import { changeRequestKind } from './kinds';
import { peopleChangeRequest } from './schema';

export const STAFF_REQUESTS = 'huvela.people.manage';

export interface ChangeRequestView {
  readonly id: Id;
  readonly personId: Id;
  readonly group: FieldGroup;
  readonly policy: Policy;
  readonly kind: ChangeKind;
  /** The kind the person asked for, when the decider recorded the other one. */
  readonly reclassifiedFrom: ChangeKind | null;
  readonly effectiveDate: LocalDate;
  /** The proposed values; `null` when the reader may not see the group's class. */
  readonly proposed: Readonly<Record<string, unknown>> | null;
  readonly note: string | null;
  readonly evidence: readonly Id[];
  readonly state: RequestState;
  /** The person changed or asked themself; otherwise an HR edit. */
  readonly bySelf: boolean;
  readonly approvalCaseId: Id | null;
  readonly decisionComment: string | null;
  readonly createdAt: Instant;
  readonly submittedAt: Instant | null;
  readonly decidedAt: Instant | null;
  readonly appliedAt: Instant | null;
  readonly version: number;
}

const COLUMNS = {
  id: peopleChangeRequest.id,
  personId: peopleChangeRequest.personId,
  group: peopleChangeRequest.fieldGroup,
  policy: peopleChangeRequest.policy,
  kind: peopleChangeRequest.kind,
  reclassifiedFrom: peopleChangeRequest.reclassifiedFrom,
  effectiveDate: peopleChangeRequest.effectiveDate,
  proposedIdentity: peopleChangeRequest.proposedIdentity,
  proposedDirectory: peopleChangeRequest.proposedDirectory,
  note: peopleChangeRequest.note,
  evidence: peopleChangeRequest.evidence,
  state: peopleChangeRequest.state,
  bySelf: peopleChangeRequest.bySelf,
  approvalCaseId: peopleChangeRequest.approvalCaseId,
  decisionComment: peopleChangeRequest.decisionComment,
  createdAt: peopleChangeRequest.createdAt,
  submittedAt: peopleChangeRequest.submittedAt,
  decidedAt: peopleChangeRequest.decidedAt,
  appliedAt: peopleChangeRequest.appliedAt,
  version: peopleChangeRequest.version,
};

interface Row { readonly id: Id; readonly [field: string]: unknown }

function viewOf(row: Row & { accessHidden: readonly string[] }): ChangeRequestView {
  const proposed = (row.proposedIdentity ?? row.proposedDirectory ?? null) as Record<string, unknown> | null;
  return {
    id: row.id,
    personId: row.personId as Id,
    group: row.group as FieldGroup,
    policy: row.policy as Policy,
    kind: row.kind as ChangeKind,
    reclassifiedFrom: (row.reclassifiedFrom ?? null) as ChangeKind | null,
    effectiveDate: row.effectiveDate as LocalDate,
    proposed,
    note: (row.note ?? null) as string | null,
    evidence: (row.evidence ?? []) as Id[],
    state: row.state as RequestState,
    bySelf: row.bySelf as boolean,
    approvalCaseId: (row.approvalCaseId ?? null) as Id | null,
    decisionComment: (row.decisionComment ?? null) as string | null,
    createdAt: row.createdAt as Instant,
    submittedAt: (row.submittedAt ?? null) as Instant | null,
    decidedAt: (row.decidedAt ?? null) as Instant | null,
    appliedAt: (row.appliedAt ?? null) as Instant | null,
    version: row.version as number,
  };
}

const staffSubject = { person: peopleChangeRequest.personId, relationship: peopleChangeRequest.relationshipId, legalEntity: peopleChangeRequest.legalEntityId };

/** Requests matching `condition`, newest first, as the reader may see them. */
export async function readRequests(ctx: OperationContext, reader: Reader, input: { condition: SQL; limit: number; offset?: number }): Promise<ChangeRequestView[]> {
  const rows = await readWithAccess<Row>(ctx, {
    capability: reader === 'self' ? SELF_CAPABILITY : STAFF_REQUESTS,
    subjectKind: changeRequestKind,
    subject: reader === 'self' ? { person: peopleChangeRequest.personId } : staffSubject,
    ...(reader === 'self' ? { selfOnly: true } : {}),
    tables: peopleChangeRequest,
    query: ({ where, select }) => ctx.tx.select({ ...COLUMNS, ...select }).from(peopleChangeRequest)
      .where(and(eq(peopleChangeRequest.organizationId, ctx.organization.id), input.condition, where))
      .orderBy(desc(peopleChangeRequest.createdAt), desc(peopleChangeRequest.id))
      .limit(input.limit)
      .offset(input.offset ?? 0) as unknown as Promise<Row[]>,
  });
  return rows.map(viewOf);
}

/** A Person's requests and changes, newest first. */
export async function requestsAbout(ctx: OperationContext, reader: Reader, input: { personId: Id; limit: number }): Promise<ChangeRequestView[]> {
  if (reader === 'staff' && !ctx.can(STAFF_REQUESTS)) return [];
  return readRequests(ctx, reader, { condition: eq(peopleChangeRequest.personId, input.personId), limit: input.limit });
}

/** One request as the reader may see it, or `null`. */
export async function requestFor(ctx: OperationContext, reader: Reader, id: Id): Promise<ChangeRequestView | null> {
  return (await readRequests(ctx, reader, { condition: eq(peopleChangeRequest.id, id), limit: 1 }))[0] ?? null;
}

/** The condition of the queue's state filter: `open` (submitted or returned), or one state. */
export function stateCondition(state: 'open' | RequestState | null | undefined): SQL {
  if (!state) return sql`true`;
  if (state === 'open') return inArray(peopleChangeRequest.state, ['submitted', 'returned']);
  return eq(peopleChangeRequest.state, state);
}
