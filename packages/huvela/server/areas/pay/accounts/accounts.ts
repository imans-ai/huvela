/**
 * Payment Accounts and Payment Destinations: the classic pay-diversion fraud is closed by four
 * eyes, never by a single holder.
 *
 * - `requestAccountChange`: the worker for themself (`huvela.pay.request_account`, the self rule),
 *   or HR on their behalf (`huvela.pay.manage`, with a note of how the worker asked). The details
 *   are checked by the payment scheme of the pack serving the Legal Entity; the requester confirms
 *   that the worker holds the account; one request waits at a time per relationship. It opens an
 *   Approval Case of `pay.account_change` and the worker is told (in the app only: the Host has
 *   no mail seam, so no out-of-band notice is claimed).
 * - `decideAccountChange`: a holder of the case's step who is neither the worker nor the requester
 *   approves with a mandatory verification note, or refuses with a reason. The approval's effect,
 *   in the deciding transaction, writes the destination from the request's day (or today, when
 *   that has passed); the worker is told of the decision and of a refusal, never with digits.
 * - `withdrawAccountChange`: the requester withdraws a waiting request.
 * - `paymentDestination` (stable, no access projection): the account a relationship is paid into
 *   on a date, for payroll's hand-off; `destinationChanges`, the days destinations were decided,
 *   for the recent-change finding.
 * - Screens: `accountRequests` (the decision page), `paymentOf` (the Person Record),
 *   `myPaymentAccount` ("My pay").
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type Resolution, decideCase, openCase, pendingApprovals, withdrawCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { payToday } from '../base/kinds';
import { ensureSubject, relationshipAnchors } from '../base/subjects';
import { notFoundIn, refuseIn, refuseIssues } from '../recurring/errors';
import { destinationChanged } from '../recurring/events';
import { PAY_MANAGE, PAY_VIEW, PAY_VIEW_OWN } from '../recurring/kinds';
import { type RequestState, type SchemeDescription, deciderRefusal } from './domain/accounts';
import { ACCOUNT_REQUEST, DECIDE_ACCOUNT, REQUEST_OWN_ACCOUNT, accountRequestKind } from './kinds';
import { accountRequestNotice } from './notices';
import { schemesFor } from './schemes';
import { payAccount, payAccountRequest, payDestination } from './schema';

const G = 'accounts';

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The Timeline of a relationship's Payment Destination; written only by a decided request, no Movement origin. */
export const destinationTimeline = defineTimeline({
  name: 'pay.payment_destination',
  table: payDestination,
  subject: relationshipKind,
  anchors: relationshipAnchors,
});

type RequestRow = typeof payAccountRequest.$inferSelect;

const auditSubject = (row: Pick<RequestRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) =>
  ({ kind: accountRequestKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

async function lockRequest(ctx: OperationContext, id: Id): Promise<RequestRow> {
  const [row] = await ctx.tx.select().from(payAccountRequest)
    .where(and(eq(payAccountRequest.organizationId, ctx.organization.id), eq(payAccountRequest.id, id)))
    .limit(1)
    .for('update');
  if (!row) throw notFoundIn('pay_account_request');
  return row;
}

async function updateRequest(ctx: CommandContext, row: RequestRow, set: Partial<RequestRow>): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(payAccountRequest).set({ ...set, version: row.version + 1 })
    .where(and(eq(payAccountRequest.organizationId, ctx.organization.id), eq(payAccountRequest.id, row.id)))
    .returning();
  return updated!;
}

async function tell(ctx: CommandContext, row: RequestRow, state: RequestState): Promise<void> {
  await emit(ctx, {
    type: accountRequestNotice,
    recipients: [{ personId: row.personId }],
    subject: { kind: accountRequestKind, id: row.id, personId: row.personId },
    params: { state },
    key: `pay.account_request:${row.id}:${state}`,
  });
}

export interface RequestAccountChangeInput {
  readonly id?: Id | null;
  readonly relationshipId: Id;
  readonly scheme: string;
  readonly details: Readonly<Record<string, unknown>>;
  /** The requester confirms that the worker holds the account (the holder is the worker). */
  readonly holderConfirmed: boolean;
  /** The first day pay goes to it; today when absent. */
  readonly effectiveFrom?: LocalDate | null;
  /** HR on the worker's behalf: how the worker asked (required then). */
  readonly note?: string | null;
}

/** Asks for a relationship's pay to go to a new account, decided by someone else (four eyes). */
export const requestAccountChange = defineCommand('pay.requestAccountChange', async (ctx, input: RequestAccountChangeInput): Promise<AccountRequestView> => {
  const today = payToday(ctx);
  const effectiveFrom = input.effectiveFrom ? LocalDate.parse(input.effectiveFrom) : today;
  if (LocalDate.compare(effectiveFrom, today) < 0) throw refuseIn(G, 'invalid_input', 'past_date', ['effectiveFrom']);
  const subject = await ensureSubject(ctx, input.relationshipId, today);
  const requesterPersonId = await linkedPersonOf(ctx);
  const own = requesterPersonId === subject.personId;
  await authorize(ctx, {
    capability: own ? REQUEST_OWN_ACCOUNT : PAY_MANAGE,
    subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    classes: ['payroll_financial'],
  });
  const note = input.note?.trim() || null;
  if (!own && !note) throw refuseIn(G, 'invalid_input', 'note_required', ['note']);
  if (input.holderConfirmed !== true) throw refuseIn(G, 'invalid_input', 'holder_not_confirmed', ['holderConfirmed']);
  const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  const { port, recordsOnly } = schemesFor(entity.country, today);
  if (!port.schemes.some(item => item.code === input.scheme)) throw refuseIn(G, 'invalid_input', 'scheme', ['scheme']);
  const checked = port.check(input.scheme, input.details ?? {});
  if (checked.issues.length > 0) throw refuseIssues(G, checked.issues);
  const [waiting] = await ctx.tx.select({ id: payAccountRequest.id }).from(payAccountRequest)
    .where(and(eq(payAccountRequest.organizationId, ctx.organization.id), eq(payAccountRequest.relationshipId, subject.relationshipId), eq(payAccountRequest.state, 'pending')))
    .limit(1);
  if (waiting) throw refuseIn(G, 'domain_rule_violated', 'request_pending');
  const [account] = await ctx.tx.insert(payAccount).values({
    organizationId: ctx.organization.id,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    packCode: recordsOnly ? null : entity.country.toLowerCase(),
    scheme: input.scheme,
    details: checked.details,
    masked: checked.masked,
    holderConfirmed: true,
    verification: 'unverified',
  }).returning();
  const [row] = await ctx.tx.insert(payAccountRequest).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    accountId: account!.id,
    state: 'pending',
    effectiveFrom,
    requestedBy: actorOf(ctx),
    requesterPersonId,
    onBehalf: !own,
    note,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.account_request.filed',
    subject: auditSubject(row!),
    changes: [
      { table: payAccount, id: account!.id, fields: [payAccount.scheme, payAccount.details, payAccount.masked, payAccount.holderConfirmed] },
      { table: payAccountRequest, id: row!.id, fields: [{ column: payAccountRequest.state, to: 'pending' }, payAccountRequest.effectiveFrom, payAccountRequest.onBehalf] },
    ],
  });
  const opened = await openCase(ctx, {
    requestType: ACCOUNT_REQUEST,
    subject: { ...auditSubject(row!), relationshipId: subject.relationshipId },
    revision: `${row!.id}:1`,
    facts: { legal_entity: subject.legalEntityId },
    ...(requesterPersonId && !own ? { excludedPersons: [requesterPersonId] } : {}),
  });
  if (opened.status === 'not_coverable') throw refuseIn(G, 'domain_rule_violated', 'not_coverable');
  const updated = await updateRequest(ctx, row!, { approvalCaseId: opened.caseId });
  await tell(ctx, updated, 'pending');
  return requestView(ctx, updated.id);
});

export interface DecideAccountChangeInput {
  readonly requestId: Id;
  readonly outcome: 'approved' | 'rejected';
  /** How the decider verified the account with the worker: required to approve. */
  readonly verificationNote?: string | null;
  /** Why it was refused: required to refuse; the worker reads it. */
  readonly comment?: string | null;
}

/**
 * Decides a waiting request (send its version): only the holder of the case's step, never the
 * worker or the requester, approving with a verification note or refusing with a reason. The
 * effect is the Request Type's: the destination is written when the case is approved.
 */
export const decideAccountChange = defineCommand('pay.decideAccountChange', async (ctx, input: DecideAccountChangeInput): Promise<AccountRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  ctx.expectVersion(row.version);
  if (row.state !== 'pending' || !row.approvalCaseId) throw refuseIn(G, 'domain_rule_violated', 'not_pending', null, { state: row.state });
  const refusal = deciderRefusal({
    deciderPersonId: await linkedPersonOf(ctx),
    deciderUserId: actorOf(ctx),
    workerPersonId: row.personId,
    requestedBy: row.requestedBy,
    requesterPersonId: row.requesterPersonId,
  });
  if (refusal) throw refuseIn(G, 'no_access', refusal);
  const verificationNote = input.verificationNote?.trim() || null;
  const comment = input.comment?.trim() || null;
  if (input.outcome === 'approved' && !verificationNote) throw refuseIn(G, 'invalid_input', 'verification_required', ['verificationNote']);
  if (input.outcome === 'rejected' && !comment) throw refuseIn(G, 'invalid_input', 'comment_required', ['comment']);
  const step = (await pendingApprovals(ctx, {})).find(item => item.caseId === row.approvalCaseId);
  if (!step) throw refuseIn(G, 'no_access', 'not_a_decider');
  await authorize(ctx, {
    capability: DECIDE_ACCOUNT,
    subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    classes: ['payroll_financial'],
  });
  await updateRequest(ctx, row, { verificationNote: verificationNote ?? comment });
  await recordAuditEvent(ctx, {
    action: 'pay.account_request.verified',
    subject: auditSubject(row),
    changes: [{ table: payAccountRequest, id: row.id, fields: [payAccountRequest.verificationNote] }],
  });
  await decideCase(ctx, { caseId: row.approvalCaseId, outcome: input.outcome, comment: comment ?? null }, { expectedVersion: step.version });
  const after = await lockRequest(ctx, row.id);
  if (after.state === 'pending') await updateRequest(ctx, after, { verificationNote: null });
  return requestView(ctx, row.id);
});

/** The requester withdraws a waiting request (send its version). */
export const withdrawAccountChange = defineCommand('pay.withdrawAccountChange', async (ctx, input: { requestId: Id }): Promise<AccountRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  ctx.expectVersion(row.version);
  if (row.requestedBy !== actorOf(ctx)) throw refuseIn(G, 'no_access', 'not_the_requester');
  if (row.state !== 'pending') throw refuseIn(G, 'domain_rule_violated', 'not_pending', null, { state: row.state });
  if (row.approvalCaseId) await withdrawCase(ctx, { caseId: row.approvalCaseId });
  const after = await lockRequest(ctx, row.id);
  if (after.state === 'pending') await settle(ctx, after, 'withdrawn');
  return requestView(ctx, row.id);
});

/** Moves a request to its decided state, with its audit event and the worker's notice. */
async function settle(ctx: CommandContext, row: RequestRow, state: Exclude<RequestState, 'pending' | 'approved'>): Promise<void> {
  const updated = await updateRequest(ctx, row, { state, decidedAt: ctx.clock.now(), decidedBy: state === 'withdrawn' ? null : actorOf(ctx) });
  if (state === 'refused') await ctx.tx.update(payAccount).set({ verification: 'refused' }).where(eq(payAccount.id, row.accountId));
  await recordAuditEvent(ctx, {
    action: `pay.account_request.${state}`,
    subject: auditSubject(row),
    changes: [{ table: payAccountRequest, id: row.id, fields: [{ column: payAccountRequest.state, from: row.state, to: state }] }],
  });
  if (state === 'refused') await tell(ctx, updated, state);
}

/** The effect of the Request Type `pay.account_change`, in the deciding transaction. */
export async function onAccountRequestResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await lockRequest(ctx, resolution.subject.id);
  if (row.state !== 'pending') return;
  if (resolution.state === 'returned') throw refuseIn(G, 'domain_rule_violated', 'not_pending');
  if (resolution.state === 'approved' || resolution.state === 'rejected') {
    await authorize(ctx, {
      capability: DECIDE_ACCOUNT,
      subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      classes: ['payroll_financial'],
    });
    const refusal = deciderRefusal({
      deciderPersonId: await linkedPersonOf(ctx),
      deciderUserId: actorOf(ctx),
      workerPersonId: row.personId,
      requestedBy: row.requestedBy,
      requesterPersonId: row.requesterPersonId,
    });
    if (refusal) throw refuseIn(G, 'no_access', refusal);
    // Only the dedicated account action records this note, in the same transaction as the decision.
    if (!row.verificationNote?.trim()) {
      if (resolution.state === 'approved') throw refuseIn(G, 'invalid_input', 'verification_required', ['verificationNote']);
      throw refuseIn(G, 'invalid_input', 'comment_required', ['comment']);
    }
  }
  if (resolution.state !== 'approved') {
    await settle(ctx, row, resolution.state === 'rejected' ? 'refused' : 'withdrawn');
    return;
  }
  const today = payToday(ctx);
  const from = LocalDate.compare(row.effectiveFrom, today) < 0 ? today : row.effectiveFrom;
  const written = await destinationTimeline.change(ctx, { subjectId: row.relationshipId, from, value: { accountId: row.accountId }, reason: `pay.account_request:${row.id}` });
  await ctx.tx.update(payAccount).set({ verification: 'verified' }).where(eq(payAccount.id, row.accountId));
  const updated = await updateRequest(ctx, row, { state: 'approved', decidedAt: ctx.clock.now(), decidedBy: actorOf(ctx), destinationRowId: written.id, effectiveFrom: from });
  await recordAuditEvent(ctx, {
    action: 'pay.account_request.approved',
    subject: auditSubject(row),
    changes: [
      { table: payAccountRequest, id: row.id, fields: [{ column: payAccountRequest.state, from: row.state, to: 'approved' }, payAccountRequest.destinationRowId] },
      { table: payAccount, id: row.accountId, fields: [{ column: payAccount.verification, to: 'verified' }] },
    ],
  });
  await publish(ctx, destinationChanged, {
    subject: { kind: relationshipKind, id: row.relationshipId },
    data: { relationshipId: row.relationshipId, requestId: row.id, effectiveDate: from },
  });
  await tell(ctx, updated, 'approved');
}

/** Who may never decide a request: the person who asked for it (the worker is the case's subject). */
export async function accountRequestExcluded(ctx: OperationContext, input: { readonly subject: { readonly id: Id } }): Promise<readonly Id[]> {
  const [row] = await ctx.tx.select({ requesterPersonId: payAccountRequest.requesterPersonId, personId: payAccountRequest.personId }).from(payAccountRequest)
    .where(and(eq(payAccountRequest.organizationId, ctx.organization.id), eq(payAccountRequest.id, input.subject.id)))
    .limit(1);
  return row ? [row.personId, ...(row.requesterPersonId ? [row.requesterPersonId] : [])] : [];
}

// ---------------------------------------------------------------------------------------------
// Stable reads

export interface PaymentDestination {
  readonly relationshipId: Id;
  readonly accountId: Id;
  readonly scheme: string;
  readonly details: Readonly<Record<string, string>>;
  readonly masked: string;
  readonly from: LocalDate;
  /** The day the request was decided, for the "changed recently" finding. */
  readonly decidedAt: Instant | null;
  readonly rowId: Id;
}

/**
 * The accounts relationships are paid into on a date (stable, no access projection: payroll decides
 * access for its own subject and hands the destination to the processor). No entry: none recorded.
 */
export const paymentDestination = defineQuery('pay.paymentDestination', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, PaymentDestination>> => {
  if (input.relationshipIds.length === 0) return new Map();
  const readings = await destinationTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date: LocalDate.parse(input.date), ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  const known = [...readings.values()].flatMap(reading => (reading.state === 'known' ? [reading] : []));
  if (known.length === 0) return new Map();
  const accounts = await ctx.tx.select().from(payAccount).where(and(eq(payAccount.organizationId, ctx.organization.id), inArray(payAccount.id, known.map(reading => reading.value.accountId))));
  const decided = await ctx.tx.select({ rowId: payAccountRequest.destinationRowId, decidedAt: payAccountRequest.decidedAt }).from(payAccountRequest)
    .where(and(eq(payAccountRequest.organizationId, ctx.organization.id), inArray(payAccountRequest.destinationRowId, known.map(reading => reading.id))));
  const byAccount = new Map(accounts.map(row => [row.id, row]));
  const decidedAt = new Map(decided.map(row => [row.rowId, row.decidedAt]));
  const out = new Map<Id, PaymentDestination>();
  for (const reading of known) {
    const account = byAccount.get(reading.value.accountId);
    if (!account) continue;
    out.set(reading.subjectId, {
      relationshipId: reading.subjectId,
      accountId: account.id,
      scheme: account.scheme,
      details: account.details,
      masked: account.masked,
      from: reading.from,
      decidedAt: decidedAt.get(reading.id) ?? null,
      rowId: reading.id,
    });
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// Screens

export interface AccountRequestView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly state: RequestState;
  readonly scheme: string | null;
  readonly masked: string | null;
  readonly effectiveFrom: LocalDate;
  readonly onBehalf: boolean;
  readonly note: string | null;
  readonly verificationNote: string | null;
  readonly requestedAt: Instant;
  readonly decidedAt: Instant | null;
  /** The viewer holds the step that decides it now. */
  readonly waitingForYou: boolean;
  /** The viewer asked for it (and may withdraw it). */
  readonly yours: boolean;
  readonly version: number;
  readonly hidden: readonly string[];
}

type RequestScreenRow = RequestRow & { scheme?: string; masked?: string };

const requestSubject = { person: payAccountRequest.personId, relationship: payAccountRequest.relationshipId, legalEntity: payAccountRequest.legalEntityId };

async function readRequests(ctx: OperationContext, request: { capability: typeof PAY_VIEW | typeof PAY_VIEW_OWN; selfOnly: boolean; ids?: readonly Id[]; personId?: Id; states?: readonly RequestState[] }): Promise<AccountRequestView[]> {
  const rows = await readWithAccess<RequestScreenRow>(ctx, {
    capability: request.capability,
    subjectKind: accountRequestKind,
    subject: requestSubject,
    selfOnly: request.selfOnly,
    tables: [payAccountRequest, payAccount],
    ...(request.personId ? { describe: { personId: request.personId } } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: payAccountRequest.id,
      relationshipId: payAccountRequest.relationshipId,
      personId: payAccountRequest.personId,
      legalEntityId: payAccountRequest.legalEntityId,
      accountId: payAccountRequest.accountId,
      state: payAccountRequest.state,
      effectiveFrom: payAccountRequest.effectiveFrom,
      requestedBy: payAccountRequest.requestedBy,
      onBehalf: payAccountRequest.onBehalf,
      note: payAccountRequest.note,
      verificationNote: payAccountRequest.verificationNote,
      approvalCaseId: payAccountRequest.approvalCaseId,
      createdAt: payAccountRequest.createdAt,
      decidedAt: payAccountRequest.decidedAt,
      version: payAccountRequest.version,
      scheme: payAccount.scheme,
      masked: payAccount.masked,
      ...select,
    })
      .from(payAccountRequest)
      .innerJoin(payAccount, and(eq(payAccount.organizationId, payAccountRequest.organizationId), eq(payAccount.id, payAccountRequest.accountId)))
      .where(and(
        eq(payAccountRequest.organizationId, ctx.organization.id),
        ...(request.ids ? [inArray(payAccountRequest.id, [...request.ids])] : []),
        ...(request.personId ? [eq(payAccountRequest.personId, request.personId)] : []),
        ...(request.states ? [inArray(payAccountRequest.state, [...request.states])] : []),
        where,
      ))
      .orderBy(desc(payAccountRequest.createdAt))
      .limit(200) as never,
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.flatMap(row => row.personId === undefined ? [] : [row.personId]))], purpose: 'everyday' });
  const waiting = new Set((await pendingApprovals(ctx, {})).filter(step => step.requestType === ACCOUNT_REQUEST).map(step => step.subject.id));
  const actor = actorOf(ctx);
  return rows.flatMap((row) => {
    const { relationshipId, personId, legalEntityId, state, effectiveFrom, onBehalf, createdAt, decidedAt, version } = row;
    if (relationshipId === undefined || personId === undefined || legalEntityId === undefined || state === undefined
      || effectiveFrom === undefined || onBehalf === undefined || createdAt === undefined || decidedAt === undefined || version === undefined) return [];
    return [{
      id: row.id,
      relationshipId,
      personId,
      personName: names.get(personId) ?? null,
      legalEntityId,
      state,
      scheme: row.scheme ?? null,
      masked: row.masked ?? null,
      effectiveFrom,
      onBehalf,
      note: row.note ?? null,
      verificationNote: row.verificationNote ?? null,
      requestedAt: createdAt,
      decidedAt,
      waitingForYou: waiting.has(row.id),
      yours: row.requestedBy === actor,
      version,
      hidden: row.accessHidden,
    }];
  });
}

/** A request as its requester or decider reads it back: the worker under the self rule, anyone else through their Grant. */
async function requestView(ctx: OperationContext, id: Id): Promise<AccountRequestView> {
  const [row] = await ctx.tx.select().from(payAccountRequest).where(and(eq(payAccountRequest.organizationId, ctx.organization.id), eq(payAccountRequest.id, id))).limit(1);
  if (!row) throw notFoundIn('pay_account_request');
  const own = (await linkedPersonOf(ctx)) === row.personId;
  const capability = own ? PAY_VIEW_OWN : PAY_VIEW;
  const [found] = ctx.can(capability) ? await readRequests(ctx, { capability, selfOnly: own, ids: [id] }) : [];
  if (found) return found;
  return {
    id: row.id, relationshipId: row.relationshipId, personId: row.personId, personName: null, legalEntityId: row.legalEntityId, state: row.state, scheme: null, masked: null,
    effectiveFrom: row.effectiveFrom, onBehalf: row.onBehalf, note: null, verificationNote: null, requestedAt: row.createdAt, decidedAt: row.decidedAt,
    waitingForYou: false, yours: row.requestedBy === actorOf(ctx), version: row.version, hidden: [],
  };
}

/** The decision page: waiting requests first, then the latest decided ones, of every relationship the viewer reaches. */
export const accountRequests = defineQuery('pay.accountRequests', async (ctx, input: { state?: 'pending' | 'decided' | null }): Promise<readonly AccountRequestView[]> => {
  const states: readonly RequestState[] = input.state === 'decided' ? ['approved', 'refused', 'withdrawn'] : input.state === 'pending' ? ['pending'] : ['pending', 'approved', 'refused', 'withdrawn'];
  const views = await readRequests(ctx, { capability: PAY_VIEW, selfOnly: false, states });
  return [...views].sort((a, b) => Number(b.state === 'pending') - Number(a.state === 'pending'));
});

/** A relationship's current destination, masked, as a screen shows it. */
export interface DestinationView {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly scheme: string | null;
  readonly masked: string | null;
  readonly from: LocalDate | null;
}

/** What the account part of a page shows for one Person: each relationship's destination, the requests, the schemes to ask with. */
export interface PaymentView {
  readonly relationships: readonly {
    readonly relationshipId: Id;
    readonly legalEntityId: Id;
    readonly legalEntityName: string;
    readonly destination: DestinationView | null;
    readonly schemes: readonly SchemeDescription[];
  }[];
  readonly requests: readonly AccountRequestView[];
}

async function destinationsOf(ctx: OperationContext, personId: Id, capability: typeof PAY_VIEW | typeof PAY_VIEW_OWN, selfOnly: boolean): Promise<PaymentView> {
  const today = payToday(ctx);
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: accountRequestKind,
    subject: { person: payAccount.personId, relationship: payDestination.subjectId, legalEntity: payAccount.legalEntityId },
    selfOnly,
    tables: [payDestination, payAccount],
    describe: { personId },
    query: ({ where, select }) => ctx.tx.select({
      id: payDestination.id,
      relationshipId: payDestination.subjectId,
      personId: payAccount.personId,
      legalEntityId: payAccount.legalEntityId,
      validFrom: payDestination.validFrom,
      validTo: payDestination.validTo,
      scheme: payAccount.scheme,
      masked: payAccount.masked,
      ...select,
    })
      .from(payDestination)
      .innerJoin(payAccount, and(eq(payAccount.organizationId, payDestination.organizationId), eq(payAccount.id, payDestination.accountId)))
      .where(and(eq(payDestination.organizationId, ctx.organization.id), eq(payAccount.personId, personId), where)),
  });
  const current = new Map<Id, DestinationView>();
  for (const row of rows) {
    if (row.validFrom === undefined || row.validTo === undefined || row.relationshipId === undefined || row.legalEntityId === undefined) continue;
    if (LocalDate.compare(row.validFrom, today) > 0 || (row.validTo !== null && LocalDate.compare(row.validTo, today) <= 0)) continue;
    current.set(row.relationshipId, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, scheme: row.scheme ?? null, masked: row.masked ?? null, from: row.validFrom });
  }
  const subjects = await people(ctx).relationshipsOf(ctx, { personId, on: today });
  const relationships = [];
  for (const subject of subjects) {
    const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
    relationships.push({
      relationshipId: subject.relationshipId,
      legalEntityId: subject.legalEntityId,
      legalEntityName: entity.displayName,
      destination: current.get(subject.relationshipId) ?? null,
      schemes: schemesFor(entity.country, today).port.schemes,
    });
  }
  const requests = await readRequests(ctx, { capability, selfOnly, personId });
  return { relationships, requests };
}

/** The account part of the Person Record's Pay tab. */
export async function paymentOf(ctx: OperationContext, personId: Id): Promise<PaymentView> {
  return destinationsOf(ctx, personId, PAY_VIEW, false);
}

/** The account part of "My pay": the person's own destinations and requests, under the self rule. */
export async function myPaymentAccount(ctx: OperationContext): Promise<PaymentView | null> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return null;
  return destinationsOf(ctx, personId, PAY_VIEW_OWN, true);
}
