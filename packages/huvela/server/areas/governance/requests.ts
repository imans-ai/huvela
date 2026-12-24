/**
 * Data-subject requests (LGPD arts. 18 and 19): registered with a protocol,
 * tracked against their legal deadline, answered with what Huvela holds about the person (the
 * privacy kernel's export), closed with an outcome and the answer.
 *
 * - Opening, exporting and closing need `huvela.requests.manage`; the export also needs the privacy
 *   kernel's `huvela.privacy.manage`, which that kernel checks, and is written to the access log with
 *   the protocol as its reason.
 * - A request may span Legal Entities; its deadline is the earliest of theirs (`deadlines.ts`).
 * - Reads go through the access projection: a viewer sees the requests of the Persons they may see
 *   (`huvela.people.view`), and the person's words and the answer only with the class they carry.
 * - Records whose purpose ended (retained-restricted) are out of the lists (`activeOnly`).
 */
import { and, asc, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { nextNumber } from '../../kernel/numbering';
import { type PersonExport, activeOnly, exportFor, resumePurpose } from '../../kernel/privacy';
import { getLegalEntity } from '../../kernel/structure';
import type { Instant, LocalDate } from '../../kernel/time';
import { governanceDeadline } from './deadlines';
import type { StoredDeadline } from './deadline-types';
import {
  type RequestChannel, type RequestOutcome, type RequestRight, type RequestStanding, type RequestState, closeRefusal, daysBetween, moveRequest,
  requestStanding,
} from './domain/requests';
import { notFound, refuse } from './errors';
import { dataSubjectRequestKind, governanceToday, requestProtocol } from './kinds';
import { PEOPLE_VIEW, REQUESTS_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { dataSubjectRequest } from './schema';
import { REQUESTS_ACTIVITY, personNames, registryHolds, requireKnownPerson, text, userNames } from './shared';

export interface OpenRequestInput {
  readonly personId: Id;
  /** The Legal Entity that received the request. */
  readonly legalEntityId: Id;
  /** Other Legal Entities the request concerns. */
  readonly otherLegalEntityIds?: readonly Id[] | null;
  readonly right: RequestRight;
  readonly channel: RequestChannel;
  /** Default: today. Never in the future. */
  readonly receivedOn?: LocalDate | null;
  readonly details?: string | null;
}

export interface CloseRequestInput {
  readonly id: Id;
  readonly outcome: RequestOutcome;
  readonly answer: string;
}

export interface RequestView {
  readonly id: Id;
  readonly protocol: string;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly legalEntityIds: readonly Id[];
  readonly right: RequestRight;
  readonly channel: RequestChannel;
  readonly receivedOn: LocalDate;
  readonly details: string | null;
  readonly state: RequestState;
  readonly standing: RequestStanding;
  readonly dueOn: LocalDate | null;
  /** Days left until the deadline (negative once past); `null` without one or once closed. */
  readonly daysLeft: number | null;
  readonly deadline: StoredDeadline | null;
  readonly exportId: Id | null;
  readonly exportedAt: Instant | null;
  readonly outcome: RequestOutcome | null;
  readonly answer: string | null;
  readonly closedAt: Instant | null;
  readonly closedBy: string | null;
  readonly closedByName: string | null;
  readonly registeredAt: Instant;
  readonly registeredBy: string | null;
  readonly registeredByName: string | null;
  readonly version: number;
  /** Fields the viewer's access did not allow. */
  readonly accessHidden: readonly string[];
}

type RequestRow = typeof dataSubjectRequest.$inferSelect;
type Projected = Partial<RequestRow> & { id: Id; accessHidden: readonly string[] };

async function views(ctx: OperationContext, rows: readonly Projected[]): Promise<RequestView[]> {
  const today = governanceToday(ctx);
  const names = await personNames(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const users = await userNames(ctx, rows.flatMap(row => [row.closedBy ?? null, row.registeredBy ?? null]));
  return rows.map((row) => {
    const state = row.state!;
    const dueOn = row.dueOn ?? null;
    return {
      id: row.id,
      protocol: row.protocol!,
      personId: row.personId!,
      personName: names.get(row.personId!) ?? null,
      legalEntityId: row.legalEntityId!,
      legalEntityIds: row.legalEntityIds ?? [row.legalEntityId!],
      right: row.right!,
      channel: row.channel!,
      receivedOn: row.receivedOn!,
      details: row.details ?? null,
      state,
      standing: requestStanding({ state, dueOn }, today),
      dueOn,
      daysLeft: state === 'closed' || dueOn === null ? null : daysBetween(today, dueOn),
      deadline: row.deadline ?? null,
      exportId: row.exportId ?? null,
      exportedAt: row.exportedAt ?? null,
      outcome: row.outcome ?? null,
      answer: row.answer ?? null,
      closedAt: row.closedAt ?? null,
      closedBy: row.closedBy ?? null,
      closedByName: row.closedBy ? users.get(row.closedBy) ?? null : null,
      registeredAt: row.registeredAt!,
      registeredBy: row.registeredBy ?? null,
      registeredByName: row.registeredBy ? users.get(row.registeredBy) ?? null : null,
      version: row.version!,
      accessHidden: row.accessHidden,
    };
  });
}

/** The requests the viewer may see, through the access projection; `extra` narrows them. */
async function readRequests(ctx: OperationContext, extra: ReturnType<typeof and>): Promise<RequestView[]> {
  if (!ctx.can(PEOPLE_VIEW)) return [];
  const rows = await readWithAccess<RequestRow>(ctx, {
    capability: PEOPLE_VIEW,
    subjectKind: dataSubjectRequestKind,
    subject: { person: dataSubjectRequest.personId, legalEntity: dataSubjectRequest.legalEntityId },
    tables: dataSubjectRequest,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(dataSubjectRequest), ...select })
      .from(dataSubjectRequest)
      .where(and(
        eq(dataSubjectRequest.organizationId, ctx.organization.id),
        where,
        extra,
        registryHolds(REQUESTS_ACTIVITY)
          ? activeOnly(ctx, { activity: REQUESTS_ACTIVITY, person: dataSubjectRequest.personId, legalEntity: dataSubjectRequest.legalEntityId })
          : undefined,
      ))
      .orderBy(
        sql`${dataSubjectRequest.state} = 'closed'`,
        sql`${dataSubjectRequest.dueOn} asc nulls last`,
        asc(dataSubjectRequest.receivedOn),
        asc(dataSubjectRequest.protocol),
      ) as unknown as Promise<RequestRow[]>,
  });
  return views(ctx, rows as Projected[]);
}

async function findRow(ctx: CommandContext, id: Id): Promise<RequestRow> {
  const [row] = await ctx.tx.select().from(dataSubjectRequest)
    .where(and(eq(dataSubjectRequest.organizationId, ctx.organization.id), eq(dataSubjectRequest.id, id)))
    .for('update');
  if (!row) throw notFound('data_subject_request');
  return row;
}

async function viewOf(ctx: OperationContext, row: RequestRow): Promise<RequestView> {
  const [found] = await views(ctx, [{ ...row, accessHidden: [] }]);
  return found!;
}

/**
 * Registers a request, numbers it and computes its deadline; the command and the demo seed come
 * here. Opening a request about a Person whose earlier requests were retained-restricted makes them
 * active again: the person is in contact with the controller once more.
 */
export async function insertRequest(ctx: CommandContext, input: OpenRequestInput, options: { closed?: { outcome: RequestOutcome; answer: string } } = {}): Promise<RequestRow> {
  const today = governanceToday(ctx);
  const receivedOn = input.receivedOn ?? today;
  if (receivedOn > today) throw refuse('invalid_input', 'received_in_future', ['receivedOn']);
  const legalEntityIds = [...new Set([input.legalEntityId, ...(input.otherLegalEntityIds ?? [])])];
  for (const id of legalEntityIds) await getLegalEntity(ctx, { id });
  const protocol = await nextNumber(ctx, requestProtocol, { year: Number(receivedOn.slice(0, 4)) });
  const deadline = await governanceDeadline(ctx, { legalEntityIds, kind: 'requests', key: input.right, anchor: receivedOn });
  const now = ctx.clock.now();
  const closed = options.closed;
  const [row] = await ctx.tx.insert(dataSubjectRequest).values({
    organizationId: ctx.organization.id,
    protocol,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    legalEntityIds,
    right: input.right,
    channel: input.channel,
    receivedOn,
    details: text(input.details),
    state: closed ? 'closed' : 'open',
    dueOn: deadline?.dueOn ?? null,
    deadline,
    outcome: closed?.outcome ?? null,
    answer: closed ? text(closed.answer) : null,
    closedAt: closed ? now : null,
    closedBy: closed ? actorId(ctx) : null,
    registeredAt: now,
    registeredBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'governance.data_subject_request.opened',
    subject: { kind: dataSubjectRequestKind, id: row!.id, legalEntityId: input.legalEntityId, personId: input.personId },
  });
  if (registryHolds(REQUESTS_ACTIVITY)) await resumePurpose(ctx, { activity: REQUESTS_ACTIVITY, legalEntityId: input.legalEntityId, personId: input.personId });
  return row!;
}

/** Registers a data-subject request with its protocol and deadline. */
export const openRequest = defineCommand('governance.openRequest', async (ctx, input: OpenRequestInput): Promise<RequestView> => {
  requirePermission(ctx, REQUESTS_MANAGE);
  await requireKnownPerson(ctx, input.personId);
  return viewOf(ctx, await insertRequest(ctx, input));
});

/**
 * Gathers what Huvela holds about the request's person (every module's export handler, across Legal
 * Entities) and marks the request in progress. Returns the export to hand to the person.
 */
export const exportRequest = defineCommand('governance.exportRequest', async (ctx, input: { id: Id }): Promise<{ request: RequestView; export: PersonExport }> => {
  requirePermission(ctx, REQUESTS_MANAGE);
  const row = await findRow(ctx, input.id);
  ctx.expectVersion(row.version);
  const moved = moveRequest(row.state, 'export');
  if ('refused' in moved) throw refuse('domain_rule_violated', moved.refused);
  const gathered = await exportFor(ctx, { personId: row.personId, reason: `${row.protocol} (${row.right})` });
  const [updated] = await ctx.tx.update(dataSubjectRequest)
    .set({ state: moved.state, exportId: gathered.id, exportedAt: ctx.clock.now(), version: sql`${dataSubjectRequest.version} + 1` })
    .where(eq(dataSubjectRequest.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.data_subject_request.exported',
    subject: { kind: dataSubjectRequestKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId },
    changes: [{ table: dataSubjectRequest, id: row.id, fields: [{ column: dataSubjectRequest.state, from: row.state, to: moved.state }, dataSubjectRequest.exportId] }],
  });
  return { request: await viewOf(ctx, updated!), export: gathered };
});

/** Closes a request with its outcome and the answer given. Send its `version` as the expected version. */
export const closeRequest = defineCommand('governance.closeRequest', async (ctx, input: CloseRequestInput): Promise<RequestView> => {
  requirePermission(ctx, REQUESTS_MANAGE);
  const row = await findRow(ctx, input.id);
  ctx.expectVersion(row.version);
  const answer = text(input.answer);
  if (answer === null) throw refuse('invalid_input', 'answer_required', ['answer']);
  const refusal = closeRefusal({ state: row.state, right: row.right, exported: row.exportId !== null }, input.outcome);
  if (refusal) throw refuse('domain_rule_violated', refusal);
  const [updated] = await ctx.tx.update(dataSubjectRequest)
    .set({ state: 'closed', outcome: input.outcome, answer, closedAt: ctx.clock.now(), closedBy: actorId(ctx), version: sql`${dataSubjectRequest.version} + 1` })
    .where(eq(dataSubjectRequest.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.data_subject_request.closed',
    subject: { kind: dataSubjectRequestKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId },
    changes: [{
      table: dataSubjectRequest,
      id: row.id,
      fields: [{ column: dataSubjectRequest.state, from: row.state, to: 'closed' }, { column: dataSubjectRequest.outcome, to: input.outcome }, dataSubjectRequest.answer],
    }],
  });
  return viewOf(ctx, updated!);
});

/** The requests the viewer may see: open ones first by deadline, then closed ones; `state` narrows them. */
export const listRequests = defineQuery('governance.listRequests', async (ctx, input: { state?: 'open' | 'closed' | 'all' | null; personId?: Id | null }): Promise<RequestView[]> => {
  requireView(ctx, REQUESTS_MANAGE);
  const state = input.state ?? 'open';
  return readRequests(ctx, and(
    state === 'open' ? ne(dataSubjectRequest.state, 'closed') : state === 'closed' ? eq(dataSubjectRequest.state, 'closed') : undefined,
    input.personId ? eq(dataSubjectRequest.personId, input.personId) : undefined,
  ));
});

/** One request, if the viewer may see it. */
export const getRequest = defineQuery('governance.getRequest', async (ctx, input: { id: Id }): Promise<RequestView> => {
  requireView(ctx, REQUESTS_MANAGE);
  const [found] = await readRequests(ctx, and(eq(dataSubjectRequest.id, input.id)));
  if (!found) throw notFound('data_subject_request');
  return found;
});

/** Counts for the overview: open requests, and those past their deadline. */
export async function requestCounts(ctx: OperationContext): Promise<{ open: number; overdue: number }> {
  const open = await readRequests(ctx, and(ne(dataSubjectRequest.state, 'closed')));
  return { open: open.length, overdue: open.filter(item => item.standing === 'overdue').length };
}
