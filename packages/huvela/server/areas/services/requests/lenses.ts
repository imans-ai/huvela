/**
 * The two lenses of a Service Request (ADR 0091: "two lenses, never one read that guesses"), and
 * the lists that apply the same rule (invariants 1 to 3).
 *
 * - `myRequest(ctx, { id })`: the requester's view, also the subject's when the version lets them
 *   see it. Their answers (never an item marked "other party"), the Replies (never an Internal
 *   Note), the state in the requester's words (never the hold reason), the dates. Not the
 *   resolution code: it is the Desk's.
 * - `deskRequest(ctx, { id })`: a Desk Agent's view, with both keys and no conflict: everything, with
 *   Internal Notes, deliveries, events, the hold reason and the resolution code, who holds it, and
 *   for a Desk Lead the agents who could be given it.
 * - `myServiceRequests(ctx, { scope, until, limit })`: the requester's rows for My requests (the
 *   request source `services.requests`), waiting-for-you included.
 * - `deskRequests(ctx, { view })`: the requests the viewer reads as an agent, `open` or `to_tell`
 *   (Replies not yet given to a person who cannot sign in). The worklist (`desk` group) has the
 *   views and filters.
 *
 * A request the viewer may not read is `not_found`, or absent from a list: it is never redacted.
 */
import { and, asc, desc, eq, inArray, lte, notExists, or } from 'drizzle-orm';
import { linkedPersonOf, linkedUserOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, type LocalDate } from '../../../kernel/time';
import { desksByIds } from '../desk/desks';
import { dataLocale } from '../offer/catalog';
import type { RequestState as MyRequestsState, RequestScope, ServiceLabels } from '../offer/domain/catalog';
import type { FormItem, FormItemType, LocalizedText, ServiceDataClass } from '../offer/domain/desk-service';
import type { RequestSourceRow } from '../offer/registry';
import { servicesDeskService, servicesServiceVersion } from '../offer/schema';
import { type RequestAttachmentView, requestAttachments } from './attachments';
import type { IssuedLetterView } from './letters';
import { isActive, reopenCutoff, requestClocks, requesterAim, targetStatus, type TargetStatus } from './clocks';
import {
  type AuthorKind, type DeliveryMethod, type DeliveryOutcome, type EventKind, type HoldReason, type MessageKind, type RequestOrigin, type RequestState,
  type RequesterState, type ResolutionCode, may, myRequestsState, requesterState, waitsToTell,
} from './domain/lifecycle';
import { notFound } from './errors';
import { agentReach, eligibleAgents, requesterReach } from './keys';
import { deskRequestPage, myRequestPage } from './kinds';
import { calendarForRequest } from './level-settings';
import { ratingOf, type RatingValue, type RequestPriority } from './resolution';
import {
  type DeliveryRow, type MessageRow, type RequestRow, type StoredAnswer, servicesIssuedLetter, servicesMessage, servicesMessageDelivery, servicesRequest, servicesRequestEvent,
} from './schema';

/** One item of the form with its answer. */
export interface AnswerView {
  readonly id: string;
  readonly type: FormItemType;
  readonly text: LocalizedText;
  readonly options: readonly { readonly id: string; readonly text: LocalizedText }[];
  readonly answer: StoredAnswer | null;
  readonly otherParty: boolean;
}

/** One Message as a lens shows it. A system Message's body is a copy key, rendered for the reader. */
export interface MessageView {
  readonly attachments: readonly RequestAttachmentView[];
  readonly issuedLetter?: IssuedLetterView;
  readonly id: Id;
  readonly kind: MessageKind;
  readonly authorKind: AuthorKind;
  readonly authorName: string | null;
  /** Who recorded it for its author (an agent at the counter), when someone did. */
  readonly onBehalfByName: string | null;
  readonly body: string;
  readonly relatedRequest?: { readonly href: string; readonly protocol: string };
  readonly asks: boolean;
  readonly postedAt: Instant;
}

export interface MyRequestDetail {
  readonly attachments: readonly RequestAttachmentView[];
  readonly id: Id;
  readonly protocol: string;
  readonly serviceKey: string;
  readonly labels: ServiceLabels;
  readonly restricted: boolean;
  readonly state: RequesterState;
  /** The viewer is the subject of a manager's request about them, not its requester. */
  readonly aboutYou: boolean;
  readonly submittedAt: Instant;
  readonly resolvedAt: Instant | null;
  readonly answers: readonly AnswerView[];
  readonly messages: readonly MessageView[];
  /** The requester may write, or cancel, while the request is active. */
  readonly canReply: boolean;
  readonly canCancel: boolean;
  readonly expectedBy: LocalDate | null;
  readonly stillWorking: boolean;
  readonly updatedAt: Instant;
  readonly reopenUntil: Instant | null;
  readonly reopenThrough: LocalDate | null;
  readonly canReopen: boolean;
  readonly canRate: boolean;
  readonly canFollowUp: boolean;
  readonly followUpOf: Id | null;
  readonly version: number;
}

export interface DeliveryView {
  readonly method: DeliveryMethod;
  readonly outcome: DeliveryOutcome;
  readonly recordedAt: Instant;
  readonly recordedByName: string | null;
}

export interface DeskMessageView extends MessageView {
  readonly deliveries: readonly DeliveryView[];
  /** A Reply not yet given to a requester who cannot sign in. */
  readonly toTell: boolean;
}

export interface PartyView {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly name: string;
}

export interface DeskRequestDetail {
  readonly attachments: readonly RequestAttachmentView[];
  readonly priority: RequestPriority;
  readonly targetStatus: TargetStatus;
  readonly firstResponseDueOn: LocalDate | null;
  readonly resolutionDueOn: LocalDate | null;
  readonly rating: { readonly value: RatingValue; readonly comment: string | null } | null;
  readonly id: Id;
  readonly protocol: string;
  readonly serviceKey: string;
  readonly labels: ServiceLabels;
  readonly versionNumber: number;
  readonly desk: { readonly key: string; readonly name: string };
  readonly state: RequestState;
  readonly holdReason: HoldReason | null;
  readonly resolutionCode: ResolutionCode | null;
  readonly newMessage: boolean;
  readonly origin: RequestOrigin;
  readonly dataClass: ServiceDataClass;
  readonly restricted: boolean;
  readonly requester: PartyView;
  readonly subject: PartyView | null;
  readonly openedBy: PartyView | null;
  /** Whether the requester can sign in: Replies to someone who cannot wait in To tell. */
  readonly requesterSignsIn: boolean;
  readonly approvalCaseId: Id | null;
  readonly mergedInto: Id | null;
  /** The Desk Agent working on it; `null` while unassigned. */
  readonly assignee: PartyView | null;
  /** Nobody on the Desk could read it when it arrived (a routing gap), and nobody has taken it since. */
  readonly uncovered: boolean;
  /** The viewer may take it: it is active and unassigned. */
  readonly canClaim: boolean;
  /** The viewer is a Desk Lead of its Desk and may give it to one of `assignees`. */
  readonly canAssign: boolean;
  /** For a Desk Lead: the Desk's agents who could read it. Empty for anyone else. */
  readonly assignees: readonly PartyView[];
  readonly submittedAt: Instant;
  readonly resolvedAt: Instant | null;
  readonly answers: readonly AnswerView[];
  readonly messages: readonly DeskMessageView[];
  readonly events: readonly { readonly kind: EventKind; readonly at: Instant; readonly actorName: string | null; readonly toState: RequestState; readonly holdReason: HoldReason | null }[];
  readonly version: number;
}

interface Pinned {
  readonly key: string;
  readonly labels: ServiceLabels;
  readonly number: number;
  readonly form: readonly FormItem[];
}

async function pinnedOf(ctx: OperationContext, row: RequestRow): Promise<Pinned> {
  const [found] = await ctx.tx.select({
    key: servicesDeskService.key,
    labels: servicesDeskService.labels,
    number: servicesServiceVersion.number,
    terms: servicesServiceVersion.terms,
  })
    .from(servicesServiceVersion)
    .innerJoin(servicesDeskService, and(eq(servicesDeskService.organizationId, servicesServiceVersion.organizationId), eq(servicesDeskService.id, servicesServiceVersion.serviceId)))
    .where(and(eq(servicesServiceVersion.organizationId, ctx.organization.id), eq(servicesServiceVersion.id, row.serviceVersionId)));
  if (!found) throw notFound();
  const [intake] = row.intakeVersionId
    ? await ctx.tx.select({ terms: servicesServiceVersion.terms }).from(servicesServiceVersion)
        .where(and(eq(servicesServiceVersion.organizationId, ctx.organization.id), eq(servicesServiceVersion.id, row.intakeVersionId)))
    : [];
  return { key: found.key, labels: found.labels, number: found.number, form: intake?.terms.form ?? found.terms.form };
}

function answersOf(form: readonly FormItem[], answers: RequestRow['answers'], lens: 'requester' | 'desk'): AnswerView[] {
  return form
    .filter(item => lens === 'desk' || !item.otherParty)
    .map(item => ({
      id: item.id,
      type: item.type,
      text: item.text,
      options: item.options ?? [],
      answer: answers[item.id] ?? null,
      otherParty: item.otherParty === true,
    }));
}

export async function messagesOf(ctx: OperationContext, requestId: Id, kinds: readonly MessageKind[], requester = false): Promise<MessageRow[]> {
  const withheld = ctx.tx.select({ id: servicesRequestEvent.id }).from(servicesRequestEvent).where(and(
    eq(servicesRequestEvent.organizationId, ctx.organization.id), eq(servicesRequestEvent.requestId, requestId),
    eq(servicesRequestEvent.kind, 'withheld'), eq(servicesRequestEvent.messageId, servicesMessage.id),
  ));
  return ctx.tx.select().from(servicesMessage)
    .where(and(eq(servicesMessage.organizationId, ctx.organization.id), eq(servicesMessage.requestId, requestId), inArray(servicesMessage.kind, [...kinds]), requester ? notExists(withheld) : undefined))
    .orderBy(asc(servicesMessage.postedAt), asc(servicesMessage.id));
}

export async function namesOf(ctx: OperationContext, ids: readonly (Id | null | undefined)[]): Promise<ReadonlyMap<Id, string>> {
  const known = [...new Set(ids.filter((id): id is Id => typeof id === 'string'))];
  return known.length === 0 ? new Map() : people(ctx).displayNames(ctx, { personIds: known, purpose: 'everyday' });
}

async function relatedLinks(ctx: OperationContext, messages: readonly MessageRow[], lens: 'desk' | 'requester') {
  const ids = messages.flatMap(message => message.relatedRequestId ? [message.relatedRequestId] : []);
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), inArray(servicesRequest.id, ids)));
  const reach = await (lens === 'desk' ? agentReach : requesterReach)(ctx, rows);
  const page = lens === 'desk' ? deskRequestPage : myRequestPage;
  return new Map(rows.filter(row => reach.has(row.id)).map(row => [row.id, { href: page(row.id), protocol: row.protocol }]));
}

const messageView = (names: ReadonlyMap<Id, string>, links: ReadonlyMap<Id, NonNullable<MessageView['relatedRequest']>>, attachments: ReadonlyMap<Id | null, readonly RequestAttachmentView[]>, letters: ReadonlyMap<Id, IssuedLetterView>) => (message: MessageRow): MessageView => ({
  id: message.id,
  attachments: attachments.get(message.id) ?? [],
  ...issuedLetter(message.id, letters),
  kind: message.kind,
  authorKind: message.authorKind,
  authorName: message.authorPersonId ? names.get(message.authorPersonId) ?? null : null,
  onBehalfByName: message.onBehalfByPersonId ? names.get(message.onBehalfByPersonId) ?? null : null,
  body: message.body,
  ...relatedLink(message, links),
  asks: message.asks,
  postedAt: message.postedAt,
});

function issuedLetter(messageId: Id, letters: ReadonlyMap<Id, IssuedLetterView>) {
  const issuedLetter = letters.get(messageId);
  return issuedLetter ? { issuedLetter } : {};
}

async function lettersOf(ctx: OperationContext, requestId: Id): Promise<ReadonlyMap<Id, IssuedLetterView>> {
  const table = servicesIssuedLetter;
  const rows = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.requestId, requestId)));
  return new Map(rows.map(row => [row.messageId, { requestId, number: row.number, documentId: row.documentId, versionId: row.documentVersionId }]));
}

function relatedLink(message: MessageRow, links: ReadonlyMap<Id, NonNullable<MessageView['relatedRequest']>>) {
  const link = message.relatedRequestId ? links.get(message.relatedRequestId) : undefined;
  return link ? { relatedRequest: link } : {};
}

/** The request as its requester (or a subject who sees it) reads it; `not_found` for anyone else. */
export const myRequest = defineQuery('services.myRequest', async (ctx, input: { id: Id }): Promise<MyRequestDetail> => {
  const [row] = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, input.id)));
  if (!row || !(await requesterReach(ctx, [row])).has(row.id)) throw notFound();
  const pinned = await pinnedOf(ctx, row);
  const replies = await messagesOf(ctx, row.id, ['reply'], true);
  const names = await namesOf(ctx, replies.flatMap(message => [message.authorPersonId, message.onBehalfByPersonId]));
  const me = await linkedPersonOf(ctx);
  const attachments = await requestAttachments(ctx, row.id);
  const letters = me === row.dataSubjectPersonId ? await lettersOf(ctx, row.id) : new Map<Id, IssuedLetterView>();
  const active = isActive(row);
  const now = ctx.clock.now();
  const reopenUntil = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
  const state = reopenUntil && now >= reopenUntil ? 'closed' : row.state;
  const own = row.requesterPersonId === me;
  const canReopen = own && state === 'resolved' && reopenUntil !== null;
  const reopenThrough = canReopen && reopenUntil
    ? Instant.inZone(Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(reopenUntil) - 1), (await calendarForRequest(ctx, row)).calendar.timeZone).date
    : null;
  return {
    id: row.id,
    protocol: row.protocol,
    serviceKey: pinned.key,
    labels: pinned.labels,
    restricted: row.restricted,
    state: requesterState(state, row.answered),
    aboutYou: row.requesterPersonId !== me,
    submittedAt: row.submittedAt,
    resolvedAt: row.resolvedAt,
    ...requesterAim(await requestClocks(ctx, row), now),
    updatedAt: row.updatedAt,
    reopenUntil: canReopen ? reopenUntil : null,
    reopenThrough,
    canReopen,
    canRate: canReopen && !(await ratingOf(ctx, row)),
    canFollowUp: own && state === 'closed',
    followUpOf: own ? row.followUpOf : null,
    answers: answersOf(pinned.form, row.answers, 'requester'),
    attachments: attachments.get(null) ?? [],
    messages: replies.map(messageView(names, await relatedLinks(ctx, replies, 'requester'), attachments, letters)),
    canReply: active && row.requesterPersonId === me,
    canCancel: active && row.requesterPersonId === me,
    version: row.version,
  };
});

/** The request as a Desk Agent reads it; `not_found` without both keys or with a conflict. */
export const deskRequest = defineQuery('services.deskRequest', async (ctx, input: { id: Id }): Promise<DeskRequestDetail> => {
  const [row] = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, input.id)));
  if (!row || !(await agentReach(ctx, [row])).has(row.id)) throw notFound();
  const pinned = await pinnedOf(ctx, row);
  const desk = (await desksByIds(ctx, [row.deskId])).get(row.deskId);
  const messages = await messagesOf(ctx, row.id, ['reply', 'internal_note']);
  const deliveries = await ctx.tx.select().from(servicesMessageDelivery)
    .where(and(eq(servicesMessageDelivery.organizationId, ctx.organization.id), eq(servicesMessageDelivery.requestId, row.id)))
    .orderBy(asc(servicesMessageDelivery.recordedAt));
  const events = await ctx.tx.select().from(servicesRequestEvent)
    .where(and(eq(servicesRequestEvent.organizationId, ctx.organization.id), eq(servicesRequestEvent.requestId, row.id)))
    .orderBy(asc(servicesRequestEvent.at), asc(servicesRequestEvent.id));
  const me = await linkedPersonOf(ctx);
  const lead = me !== null && desk !== undefined && desk.leadPersonIds.includes(me);
  const active = may('assign', row.state);
  const assignees = lead && active && desk ? await eligibleAgents(ctx, row, desk) : [];
  const names = await namesOf(ctx, [
    row.requesterPersonId, row.subjectPersonId, row.openedByPersonId, row.assigneePersonId, ...assignees.map(agent => agent.personId),
    ...messages.flatMap(message => [message.authorPersonId, message.onBehalfByPersonId]),
    ...deliveries.map(item => item.recordedByPersonId),
    ...events.map(item => item.actorPersonId),
  ]);
  const signsIn = await signsInNow(ctx, row.requesterPersonId);
  const party = (personId: Id | null, relationshipId: Id | null): PartyView | null => (personId ? { personId, relationshipId, name: names.get(personId) ?? '' } : null);
  const attachments = await requestAttachments(ctx, row.id);
  const view = messageView(names, await relatedLinks(ctx, messages, 'desk'), attachments, await lettersOf(ctx, row.id));
  const clocks = await requestClocks(ctx, row, events);
  const reopenUntil = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
  return {
    id: row.id,
    protocol: row.protocol,
    serviceKey: pinned.key,
    labels: pinned.labels,
    versionNumber: pinned.number,
    desk: { key: desk?.key ?? '', name: desk?.name ?? '' },
    state: reopenUntil && ctx.clock.now() >= reopenUntil ? 'closed' : row.state,
    priority: row.priority,
    targetStatus: targetStatus(clocks, ctx.clock.now()),
    firstResponseDueOn: clocks?.enabled ? clocks.firstResponse : null,
    resolutionDueOn: clocks?.enabled ? clocks.resolution : null,
    rating: lead && row.resolvedAt ? await ratingOf(ctx, row) : null,
    holdReason: row.holdReason,
    resolutionCode: row.resolutionCode,
    newMessage: row.newMessage,
    origin: row.origin,
    dataClass: row.dataClass,
    restricted: row.restricted,
    requester: party(row.requesterPersonId, row.requesterRelationshipId)!,
    subject: party(row.subjectPersonId, row.subjectRelationshipId),
    openedBy: party(row.openedByPersonId, null),
    requesterSignsIn: signsIn,
    approvalCaseId: row.approvalCaseId,
    mergedInto: row.mergedInto,
    assignee: party(row.assigneePersonId, null),
    uncovered: row.uncovered,
    canClaim: active && me !== null && row.assigneePersonId === null,
    canAssign: lead && active,
    assignees: assignees.map(agent => party(agent.personId, null)!),
    submittedAt: row.submittedAt,
    resolvedAt: row.resolvedAt,
    answers: answersOf(pinned.form, row.answers, 'desk'),
    attachments: attachments.get(null) ?? [],
    messages: messages.map((message) => {
      const own = deliveries.filter(item => item.messageId === message.id);
      return {
        ...view(message),
        deliveries: own.map(item => deliveryView(item, names)),
        toTell: isToTell(message, own),
      };
    }),
    events: events.map(item => ({ kind: item.kind, at: item.at, actorName: item.actorPersonId ? names.get(item.actorPersonId) ?? null : null, toState: item.toState, holdReason: item.holdReason })),
    version: row.version,
  };
});

const deliveryView = (item: DeliveryRow, names: ReadonlyMap<Id, string>): DeliveryView => ({
  method: item.method,
  outcome: item.outcome,
  recordedAt: item.recordedAt,
  recordedByName: item.recordedByPersonId ? names.get(item.recordedByPersonId) ?? null : null,
});

/** A Reply from the Desk that the requester has not been given yet. */
export const isToTell = (message: MessageRow, deliveries: readonly DeliveryRow[]) => message.kind === 'reply' && message.authorKind !== 'requester' && waitsToTell(deliveries);

async function signsInNow(ctx: OperationContext, personId: Id): Promise<boolean> {
  return (await linkedUserOf(ctx, personId)) !== null;
}

/** The viewer's own Service Requests for My requests, newest first, at or before `until`. */
export const myServiceRequests = defineQuery('services.myServiceRequests', async (ctx, input: { scope: RequestScope; until: Instant | null; limit: number }): Promise<readonly RequestSourceRow[]> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const states: RequestState[] = input.scope === 'open' ? ['open', 'waiting_requester', 'on_hold'] : ['resolved', 'closed', 'cancelled'];
  const rows = await ctx.tx.select().from(servicesRequest)
    .where(and(
      eq(servicesRequest.organizationId, ctx.organization.id),
      inArray(servicesRequest.state, states),
      or(eq(servicesRequest.requesterPersonId, me), and(eq(servicesRequest.subjectPersonId, me), eq(servicesRequest.subjectSees, true))),
      ...(input.until ? [lte(servicesRequest.updatedAt, input.until)] : []),
    ))
    .orderBy(desc(servicesRequest.updatedAt), asc(servicesRequest.id))
    .limit(Math.max(1, Math.min(input.limit, 200)));
  const reach = await requesterReach(ctx, rows);
  const labels = await labelsOf(ctx, rows.map(row => row.serviceId));
  const locale = dataLocale(ctx);
  return rows.filter(row => reach.has(row.id)).map((row): RequestSourceRow => {
    const own = labels.get(row.serviceId) ?? {};
    const state: MyRequestsState = myRequestsState(row.state);
    return {
      id: row.id,
      reference: row.protocol,
      kind: 'service_request',
      title: own[locale] ?? own['pt-br'] ?? own.en ?? own.es ?? row.protocol,
      state,
      waitingForYou: row.state === 'waiting_requester' && row.requesterPersonId === me,
      restricted: row.restricted,
      to: myRequestPage(row.id),
      updatedAt: row.updatedAt,
    };
  });
});

export async function labelsOf(ctx: OperationContext, serviceIds: readonly Id[]): Promise<Map<Id, ServiceLabels>> {
  if (serviceIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: servicesDeskService.id, labels: servicesDeskService.labels }).from(servicesDeskService)
    .where(and(eq(servicesDeskService.organizationId, ctx.organization.id), inArray(servicesDeskService.id, [...new Set(serviceIds)])));
  return new Map(rows.map(row => [row.id, row.labels]));
}

export const DESK_VIEWS = ['open', 'to_tell'] as const;
export type DeskView = (typeof DESK_VIEWS)[number];

export interface DeskRequestRow {
  readonly id: Id;
  readonly protocol: string;
  readonly labels: ServiceLabels;
  readonly restricted: boolean;
  readonly state: RequestState;
  readonly holdReason: HoldReason | null;
  readonly newMessage: boolean;
  readonly requesterName: string;
  readonly deskName: string;
  readonly origin: RequestOrigin;
  /** Replies not yet given to the person. */
  readonly toTell: number;
  readonly submittedAt: Instant;
  readonly updatedAt: Instant;
}

/** The longest list `deskRequests` reads. */
export const DESK_LIST_LIMIT = 200;

/** The requests the viewer reads as a Desk Agent, newest first: every active one, or those with Replies to tell. */
export const deskRequests = defineQuery('services.deskRequests', async (ctx, input: { view?: DeskView }): Promise<{ readonly view: DeskView; readonly items: readonly DeskRequestRow[] }> => {
  const view: DeskView = input.view === 'to_tell' ? 'to_tell' : 'open';
  const states: RequestState[] = view === 'open' ? ['open', 'waiting_requester', 'on_hold'] : ['open', 'waiting_requester', 'on_hold', 'resolved'];
  const rows = await ctx.tx.select().from(servicesRequest)
    .where(and(eq(servicesRequest.organizationId, ctx.organization.id), inArray(servicesRequest.state, states)))
    .orderBy(desc(servicesRequest.updatedAt), asc(servicesRequest.id))
    .limit(DESK_LIST_LIMIT);
  const reach = await agentReach(ctx, rows);
  const readable = rows.filter(row => reach.has(row.id));
  if (readable.length === 0) return { view, items: [] };
  const ids = readable.map(row => row.id);
  const replies = await ctx.tx.select().from(servicesMessage)
    .where(and(eq(servicesMessage.organizationId, ctx.organization.id), inArray(servicesMessage.requestId, ids), eq(servicesMessage.kind, 'reply')));
  const deliveries = replies.length === 0
    ? []
    : await ctx.tx.select().from(servicesMessageDelivery)
        .where(and(eq(servicesMessageDelivery.organizationId, ctx.organization.id), inArray(servicesMessageDelivery.requestId, ids)));
  const toTell = new Map<Id, number>();
  for (const message of replies) {
    if (isToTell(message, deliveries.filter(item => item.messageId === message.id))) toTell.set(message.requestId, (toTell.get(message.requestId) ?? 0) + 1);
  }
  const listed = view === 'to_tell' ? readable.filter(row => (toTell.get(row.id) ?? 0) > 0) : readable;
  const labels = await labelsOf(ctx, listed.map(row => row.serviceId));
  const names = await namesOf(ctx, listed.map(row => row.requesterPersonId));
  const desks = await desksByIds(ctx, listed.map(row => row.deskId));
  return {
    view,
    items: listed.map(row => ({
      id: row.id,
      protocol: row.protocol,
      labels: labels.get(row.serviceId) ?? {},
      restricted: row.restricted,
      state: row.state,
      holdReason: row.holdReason,
      newMessage: row.newMessage,
      requesterName: names.get(row.requesterPersonId) ?? '',
      deskName: desks.get(row.deskId)?.name ?? '',
      origin: row.origin,
      toTell: toTell.get(row.id) ?? 0,
      submittedAt: row.submittedAt,
      updatedAt: row.updatedAt,
    })),
  };
});
