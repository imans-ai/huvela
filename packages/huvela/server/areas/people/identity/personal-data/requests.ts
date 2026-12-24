/**
 * The Personal Data Change Request after it is submitted:
 *
 * - `decideChangeRequest`: the decider approves (the change is applied), rejects or returns it, with
 *   a comment, and may reclassify a Change as a Correction or back. Who may decide is the approvals
 *   module's answer (a holder of the group's class, never the requester, the Person or their line
 *   manager): this group only finds the decider's step.
 * - `withdrawChangeRequest` and `resubmitChangeRequest`, for the requester.
 * - `changeRequestQueue` and `changeRequestDetail`, HR's queue and one request beside the values in
 *   force, under `huvela.people.manage`.
 */
import { and, count, eq, inArray, or, sql } from 'drizzle-orm';
import { linkedPersonOf, population } from '../../../../kernel/access';
import { decideCase, pendingApprovals, withdrawCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { DocumentFile } from '../../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../../kernel/time';
import { personToday } from '../persons/kinds';
import { everydayNames, personsMatching } from '../persons/names';
import { expectRevision, requestSubject } from './apply';
import { storeEvidence, submitToApproval } from './changes';
import { FIELD_GROUP_RULES, type FieldGroup } from './domain/policy';
import { CHANGE_KINDS, type ChangeKind, type RequestState, isEditable, nextState } from './domain/requests';
import { refuse } from './errors';
import { type PersonalDataView, personalData } from './reads';
import { type ChangeRequestView, STAFF_REQUESTS, readRequests, requestFor, stateCondition } from './request-views';
import { CHANGE_REQUEST_TYPE, lockRequest } from './request-type';
import { peopleChangeRequest } from './schema';
import { servingOf } from './serving';
import { parseValues } from './values';

async function requireRequester(ctx: CommandContext, personId: Id): Promise<void> {
  if ((await linkedPersonOf(ctx)) !== personId) throw refuse('no_access', 'not_the_requester');
}

export interface DecideChangeRequestInput {
  readonly requestId: Id;
  readonly outcome: 'approved' | 'rejected' | 'returned';
  /** Required to reject or return: the person reads it. */
  readonly comment?: string | null;
  /** The kind the decider records, when the person asked for the other one. */
  readonly kind?: ChangeKind | null;
}

/** Decides a submitted request (send its version); an approval applies the change. */
export const decideChangeRequest = defineCommand('people.decideChangeRequest', async (ctx, input: DecideChangeRequestInput): Promise<ChangeRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  ctx.expectVersion(row.version);
  if (row.state !== 'submitted' || !row.approvalCaseId) throw refuse('domain_rule_violated', 'not_submitted');
  const comment = input.comment?.trim() || null;
  if (input.outcome !== 'approved' && !comment) throw refuse('invalid_input', 'comment_required', ['comment']);
  if (input.kind && !(CHANGE_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'unknown_kind', ['kind']);
  const step = (await pendingApprovals(ctx, {})).find(item => item.caseId === row.approvalCaseId);
  if (!step) throw refuse('no_access', 'not_a_decider');
  const reclassified = input.kind && input.kind !== row.kind ? input.kind : null;
  await ctx.tx.update(peopleChangeRequest).set({
    decisionComment: comment,
    ...(reclassified ? { kind: reclassified, reclassifiedFrom: row.kind } : {}),
  }).where(eq(peopleChangeRequest.id, row.id));
  await recordAuditEvent(ctx, {
    action: reclassified ? 'people.change_request.reclassified' : 'people.change_request.decided',
    subject: requestSubject(row),
    changes: [{ table: peopleChangeRequest, id: row.id, fields: [peopleChangeRequest.decisionComment, ...(reclassified ? [{ column: peopleChangeRequest.kind, from: row.kind, to: reclassified }] : [])] }],
  });
  await decideCase(ctx, { caseId: row.approvalCaseId, outcome: input.outcome, comment }, { expectedVersion: step.version });
  return (await requestFor(ctx, 'staff', row.id))!;
});

/** The requester withdraws a request that is not decided (send its version). */
export const withdrawChangeRequest = defineCommand('people.withdrawChangeRequest', async (ctx, input: { requestId: Id }): Promise<ChangeRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  await requireRequester(ctx, row.personId);
  ctx.expectVersion(row.version);
  if (nextState(row.state, 'withdraw') === null) throw refuse('domain_rule_violated', 'not_open');
  if (row.approvalCaseId) await withdrawCase(ctx, { caseId: row.approvalCaseId });
  const after = await lockRequest(ctx, row.id);
  if (after.state !== 'withdrawn') {
    await ctx.tx.update(peopleChangeRequest).set({ state: 'withdrawn', version: after.version + 1 }).where(eq(peopleChangeRequest.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'people.change_request.withdrawn',
      subject: requestSubject(row),
      changes: [{ table: peopleChangeRequest, id: row.id, fields: [{ column: peopleChangeRequest.state, from: after.state, to: 'withdrawn' }] }],
    });
  }
  return (await requestFor(ctx, 'self', row.id))!;
});

export interface ResubmitChangeRequestInput {
  readonly requestId: Id;
  /** New values for the same field group; absent keeps the proposed ones. */
  readonly values?: Readonly<Record<string, unknown>> | null;
  readonly effectiveDate?: LocalDate | null;
  readonly evidence?: readonly DocumentFile[];
  readonly note?: string | null;
  /** The field group's revision, as read now. */
  readonly expectedRevision: string;
}

/** The requester submits a returned request again, changed or not (send its version): the case starts a new round. */
export const resubmitChangeRequest = defineCommand('people.resubmitChangeRequest', async (ctx, input: ResubmitChangeRequestInput): Promise<ChangeRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  await requireRequester(ctx, row.personId);
  ctx.expectVersion(row.version);
  if (!isEditable(row.state)) throw refuse('domain_rule_violated', 'not_returned');
  await expectRevision(ctx, row.personId, row.fieldGroup, input.expectedRevision);
  const rule = FIELD_GROUP_RULES[row.fieldGroup];
  const values = input.values ? parseValues(row.fieldGroup, input.values) as Record<string, unknown> : null;
  const serving = await servingOf(ctx, row.personId, personToday(ctx));
  const added = await storeEvidence(ctx, { personId: row.personId, group: row.fieldGroup, self: true, files: input.evidence ?? [], serving });
  const overwrite = rule.storage === 'profile' || rule.storage === 'emergency_contact';
  const [updated] = await ctx.tx.update(peopleChangeRequest).set({
    state: 'submitted',
    submittedAt: ctx.clock.now(),
    expectedRevision: input.expectedRevision,
    decisionComment: null,
    evidence: [...row.evidence, ...added],
    version: row.version + 1,
    ...(values ? (rule.dataClass === 'directory' ? { proposedDirectory: values } : { proposedIdentity: values }) : {}),
    ...(input.effectiveDate && !overwrite ? { effectiveDate: LocalDate.parse(input.effectiveDate) } : {}),
    ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
  }).where(eq(peopleChangeRequest.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'people.change_request.resubmitted',
    subject: requestSubject(row),
    changes: [{ table: peopleChangeRequest, id: row.id, fields: [{ column: peopleChangeRequest.state, from: row.state, to: 'submitted' }, rule.dataClass === 'directory' ? peopleChangeRequest.proposedDirectory : peopleChangeRequest.proposedIdentity] }],
  });
  await submitToApproval(ctx, updated!);
  return (await requestFor(ctx, 'self', row.id))!;
});

export interface QueueItem extends ChangeRequestView {
  readonly personName: string;
  /** The viewer holds the step that decides it now. */
  readonly waitingForYou: boolean;
}

export interface ChangeRequestQueue {
  readonly items: readonly QueueItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** What HR's queue takes: any of the states (`open` is submitted or returned; none is every state), field groups, the day sent, the Person's name, and the page. */
export interface ChangeRequestQueueInput {
  readonly state?: 'open' | RequestState | readonly ('open' | RequestState)[] | null;
  readonly group?: readonly FieldGroup[] | null;
  /** Words of the Person's name (the Persons matched inside the viewer's population, at most 50). */
  readonly q?: string | null;
  /** The first and the last day sent, inclusive. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** HR's queue: requests in the viewer's population, newest first. */
export const changeRequestQueue = defineQuery('people.changeRequestQueue', async (ctx, input: ChangeRequestQueueInput): Promise<ChangeRequestQueue> => {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));
  const states = input.state === null || input.state === undefined ? [] : typeof input.state === 'string' ? [input.state] : input.state;
  let persons: Id[] | null = null;
  if (input.q && input.q.trim() !== '') {
    persons = (await personsMatching(ctx, { text: input.q, on: personToday(ctx), limit: 50 })).map(match => match.personId);
    if (persons.length === 0) return { items: [], total: 0, page, pageSize };
  }
  const sent = sql`coalesce(${peopleChangeRequest.submittedAt}, ${peopleChangeRequest.createdAt})`;
  const condition = and(
    states.length > 0 ? or(...states.map(state => stateCondition(state))) : undefined,
    input.group && input.group.length > 0 ? inArray(peopleChangeRequest.fieldGroup, [...input.group]) : undefined,
    persons ? inArray(peopleChangeRequest.personId, persons) : undefined,
    input.from ? sql`${sent} >= ${Instant.startOfDay(input.from, TimeZone.utc)}` : undefined,
    input.to ? sql`${sent} < ${Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)}` : undefined,
    eq(peopleChangeRequest.bySelf, true),
  )!;
  const items = await readRequests(ctx, 'staff', { condition, limit: pageSize, offset: (page - 1) * pageSize });
  const reached = await population(ctx, {
    capability: STAFF_REQUESTS,
    subject: { person: peopleChangeRequest.personId, relationship: peopleChangeRequest.relationshipId, legalEntity: peopleChangeRequest.legalEntityId },
  });
  const [counted] = await ctx.tx.select({ total: count() }).from(peopleChangeRequest)
    .where(and(eq(peopleChangeRequest.organizationId, ctx.organization.id), condition, reached));
  const names = await everydayNames(ctx, items.map(item => item.personId));
  const waiting = new Set((await pendingApprovals(ctx, {})).filter(step => step.requestType === CHANGE_REQUEST_TYPE).map(step => step.subject.id));
  return {
    items: items.map(item => ({ ...item, personName: names.get(item.personId) ?? '', waitingForYou: waiting.has(item.id) })),
    total: Number(counted?.total ?? 0),
    page,
    pageSize,
  };
});

export interface ChangeRequestDetail {
  readonly request: QueueItem;
  /** The Person's personal data now, to compare with what is proposed. */
  readonly current: PersonalDataView;
}

/** One request with the Person's data in force, for the decider. */
export const changeRequestDetail = defineQuery('people.changeRequestDetail', async (ctx: OperationContext, input: { requestId: Id }): Promise<ChangeRequestDetail> => {
  const request = await requestFor(ctx, 'staff', input.requestId);
  if (!request) throw refuse('no_access', 'outside_population');
  const names = await everydayNames(ctx, [request.personId]);
  const waiting = (await pendingApprovals(ctx, {})).some(step => step.subject.id === request.id);
  return {
    request: { ...request, personName: names.get(request.personId) ?? '', waitingForYou: waiting },
    current: await personalData(ctx, { personId: request.personId }),
  };
});
