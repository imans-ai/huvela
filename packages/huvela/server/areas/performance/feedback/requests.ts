/**
 * Feedback Requests: anyone asks colleagues for feedback about themselves, and a manager about a
 * report; each invitee answers with an ordinary Feedback (`sendFeedback` with the invitation),
 * declines with a reason, or lets it expire.
 *
 * - `requestFeedback(ctx, { subjectPersonId?, subjectRelationshipId?, inviteePersonIds, prompt?,
 *   dueOn? })`: about oneself when no subject is given; about a report only by their manager today,
 *   on the relationship they manage. One to ten invitees in force, never the subject. Due in 14
 *   days unless a date up to 90 days ahead is chosen. Each invitee is told; the expiry is scheduled.
 * - `declineRequest(ctx, { invitationId, reason? })`: the invitee declines; the asker is told.
 * - `myRequests(ctx)`: the requests the viewer made (with each invitation's state as of today) and
 *   the invitations addressed to them.
 * - `expireRequest`: the due work of the day after the due date; idempotent.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type AuditSubject, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import type { EmploymentFacts } from '../../../kernel/people-port';
import { schedule } from '../../../kernel/scheduler';
import { type Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import { feedbackInvitationKind, feedbackRequestKind, notFound, refuse, requirePermission } from './common';
import {
  type AskedAs, DEFAULT_DUE_DAYS, type FeedbackVisibility, type InvitationState, MAX_INVITEES, NOTE_MAX, PROMPT_MAX, type RequestState, answerVisibility,
  invitationStateOn, requestStateOn,
} from './domain/visibility';
import { type PersonRef, closeIfAnswered } from './feedback';
import { activeRelationships, managerPersonOf, namesOf, todayOf, viewerPerson } from './people';
import { performanceFeedbackInvitation, performanceFeedbackRequest } from './schema';
import { declinedType, expiredType, requestExpiresWork, requestedType } from './signals';

/** The furthest a request may be due. */
const MAX_DUE_DAYS = 90;

type RequestRow = typeof performanceFeedbackRequest.$inferSelect;
type InvitationRow = typeof performanceFeedbackInvitation.$inferSelect;

export interface InvitationView {
  readonly id: Id;
  readonly version: number;
  readonly invitee: PersonRef;
  /** As of today: a pending invitation past its due date is `expired`. */
  readonly state: InvitationState;
  readonly declineReason: string | null;
  /** The Feedback that answered it (the asker reads it only as its visibility allows). */
  readonly feedbackId: Id | null;
}

/** A request the viewer made. */
export interface RequestView {
  readonly id: Id;
  readonly version: number;
  readonly askedAs: AskedAs;
  readonly subject: PersonRef & { readonly relationshipId: Id | null };
  readonly prompt: string | null;
  readonly dueOn: LocalDate;
  readonly state: RequestState;
  readonly createdAt: Instant;
  readonly invitations: readonly InvitationView[];
}

/** An invitation addressed to the viewer. */
export interface InvitedView {
  readonly id: Id;
  readonly version: number;
  readonly requestId: Id;
  readonly askedAs: AskedAs;
  readonly asker: PersonRef;
  readonly subject: PersonRef;
  readonly prompt: string | null;
  readonly dueOn: LocalDate;
  readonly state: InvitationState;
  /** The visibility an answer starts with: the recipient's alone when the subject asked, with their manager when the manager did. */
  readonly answerVisibility: FeedbackVisibility;
  readonly createdAt: Instant;
}

export interface MyRequests {
  readonly asked: readonly RequestView[];
  readonly invited: readonly InvitedView[];
}

export interface RequestFeedbackInput {
  /** The Person the feedback is about; none: the viewer. */
  readonly subjectPersonId?: Id | null;
  /** The subject's relationship; required when a manager asks about someone with several. */
  readonly subjectRelationshipId?: Id | null;
  readonly inviteePersonIds: readonly Id[];
  readonly prompt?: string | null;
  readonly dueOn?: LocalDate | null;
  /** For the demo; generated otherwise. */
  readonly newId?: Id;
}

const requestSubjectOf = (row: Pick<RequestRow, 'id' | 'subjectPersonId' | 'subjectRelationshipId' | 'legalEntityId'>): AuditSubject => ({
  kind: feedbackRequestKind,
  id: row.id,
  personId: row.subjectPersonId,
  ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
  ...(row.subjectRelationshipId ? { employmentRelationshipId: row.subjectRelationshipId } : {}),
});

function dueOnOf(value: unknown, on: LocalDate): LocalDate {
  if (value === null || value === undefined || value === '') return LocalDate.addDays(on, DEFAULT_DUE_DAYS);
  if (!LocalDate.is(value)) throw refuse('invalid_input', 'date_invalid', ['dueOn']);
  if (!LocalDate.isAfter(value, on) || LocalDate.isAfter(value, LocalDate.addDays(on, MAX_DUE_DAYS))) {
    throw refuse('invalid_input', 'due_out_of_range', ['dueOn'], { days: MAX_DUE_DAYS });
  }
  return value;
}

function textOf(value: unknown, max: number, field: string): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > max) throw refuse('invalid_input', 'text_too_long', [field], { max });
  return text.length === 0 ? null : text;
}

/** The subject and how the asker stands to them: themselves, or the manager today of the relationship asked about. */
async function subjectOf(ctx: CommandContext, asker: Id, input: RequestFeedbackInput) {
  const subjectPersonId = input.subjectPersonId ?? asker;
  const relationships = await activeRelationships(ctx, subjectPersonId);
  if (relationships.length === 0) throw refuse('domain_rule_violated', 'subject_not_active', ['subjectPersonId']);
  const given = input.subjectRelationshipId ? relationships.find(item => item.relationshipId === input.subjectRelationshipId) : undefined;
  if (input.subjectRelationshipId && !given) throw refuse('invalid_input', 'relationship_not_of_subject', ['subjectRelationshipId']);
  if (subjectPersonId === asker) {
    const relationship = given ?? (relationships.length === 1 ? relationships[0]! : null);
    await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject: { personId: asker }, classes: ['performance'], selfOnly: true });
    return { subjectPersonId, relationship, askedAs: 'self' as const };
  }
  const managed: EmploymentFacts[] = [];
  for (const relationship of given ? [given] : relationships) {
    if (await managerPersonOf(ctx, relationship.relationshipId) === asker) managed.push(relationship);
  }
  if (managed.length === 0) throw refuse('no_access', 'not_manager', ['subjectPersonId']);
  if (managed.length > 1) throw refuse('invalid_input', 'relationship_required', ['subjectRelationshipId']);
  const relationship = managed[0]!;
  await authorize(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subject: { personId: subjectPersonId, relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId },
    classes: ['performance'],
  });
  return { subjectPersonId, relationship, askedAs: 'manager' as const };
}

/** Asks one to ten colleagues for Feedback about the viewer or, as their manager, about a report (send an idempotency key). */
export const requestFeedback = defineCommand('performance.requestFeedback', async (ctx, input: RequestFeedbackInput): Promise<RequestView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const asker = await viewerPerson(ctx);
  const on = todayOf(ctx);
  const { subjectPersonId, relationship, askedAs } = await subjectOf(ctx, asker, input);
  const invitees = [...new Set(input.inviteePersonIds ?? [])];
  if (invitees.length === 0 || invitees.length > MAX_INVITEES) throw refuse('invalid_input', 'invitee_count', ['inviteePersonIds'], { max: MAX_INVITEES });
  if (invitees.includes(subjectPersonId)) throw refuse('invalid_input', 'subject_invited', ['inviteePersonIds']);
  for (const invitee of invitees) {
    if ((await activeRelationships(ctx, invitee)).length === 0) throw refuse('invalid_input', 'invitee_not_active', ['inviteePersonIds']);
  }
  const prompt = textOf(input.prompt, PROMPT_MAX, 'prompt');
  const dueOn = dueOnOf(input.dueOn, on);
  const [request] = await ctx.tx.insert(performanceFeedbackRequest).values({
    id: input.newId ?? newId(),
    organizationId: ctx.organization.id,
    askerPersonId: asker,
    subjectPersonId,
    subjectRelationshipId: relationship?.relationshipId ?? null,
    legalEntityId: relationship?.legalEntityId ?? null,
    askedAs,
    prompt,
    dueOn,
  }).returning() as [RequestRow];
  const invitations = await ctx.tx.insert(performanceFeedbackInvitation)
    .values(invitees.map(invitee => ({ organizationId: ctx.organization.id, requestId: request.id, inviteePersonId: invitee })))
    .returning() as InvitationRow[];
  await recordAuditEvent(ctx, {
    action: 'performance.feedback_request.made',
    subject: requestSubjectOf(request),
    changes: [
      { table: performanceFeedbackRequest, id: request.id, fields: [performanceFeedbackRequest.prompt, { column: performanceFeedbackRequest.dueOn, to: dueOn }, { column: performanceFeedbackRequest.askedAs, to: askedAs }] },
      ...invitations.map(item => ({ table: performanceFeedbackInvitation, id: item.id, fields: [{ column: performanceFeedbackInvitation.state, to: 'pending' }] })),
    ],
  });
  const names = await namesOf(ctx, [asker, subjectPersonId]);
  for (const invitation of invitations) {
    await emit(ctx, {
      type: requestedType,
      recipients: [{ personId: invitation.inviteePersonId }],
      subject: { kind: feedbackInvitationKind, id: invitation.id, personId: invitation.inviteePersonId },
      params: { asker: names.get(asker) ?? '—', subject: names.get(subjectPersonId) ?? '—', dueOn },
      key: `performance.feedback_requested:${invitation.id}`,
    });
  }
  await schedule(ctx, requestExpiresWork, {
    subject: { kind: feedbackRequestKind, id: request.id },
    key: `performance.feedback-request:${request.id}:expires`,
    due: { date: LocalDate.addDays(dueOn, 1), timeZone: TimeZone.utc },
    payload: { requestId: request.id },
  });
  return (await requestViews(ctx, [request], invitations))[0]!;
});

/** The viewer's invitation, locked, with its request; another's is not found. */
async function invitationOf(ctx: CommandContext, invitationId: Id, invitee: Id): Promise<{ invitation: InvitationRow; request: RequestRow }> {
  const [invitation] = await ctx.tx.select().from(performanceFeedbackInvitation)
    .where(and(eq(performanceFeedbackInvitation.organizationId, ctx.organization.id), eq(performanceFeedbackInvitation.id, invitationId)))
    .for('update');
  if (!invitation || invitation.inviteePersonId !== invitee) throw notFound('performance_feedback_invitation');
  const [request] = await ctx.tx.select().from(performanceFeedbackRequest)
    .where(and(eq(performanceFeedbackRequest.organizationId, ctx.organization.id), eq(performanceFeedbackRequest.id, invitation.requestId)));
  if (!request) throw notFound('performance_feedback_invitation');
  return { invitation, request };
}

/** The invitee declines an invitation still pending, with an optional reason the asker reads. */
export const declineRequest = defineCommand('performance.declineRequest', async (ctx, input: { invitationId: Id; reason?: string | null }): Promise<InvitedView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const invitee = await viewerPerson(ctx);
  const { invitation, request } = await invitationOf(ctx, input.invitationId, invitee);
  if (invitationStateOn(invitation.state, request.dueOn, todayOf(ctx)) !== 'pending') throw refuse('domain_rule_violated', 'invitation_closed');
  await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject: { personId: invitee }, classes: ['performance'], selfOnly: true });
  const reason = textOf(input.reason, NOTE_MAX, 'reason');
  const [updated] = await ctx.tx.update(performanceFeedbackInvitation)
    .set({ state: 'declined', declineReason: reason, decidedAt: ctx.clock.now(), version: invitation.version + 1 })
    .where(eq(performanceFeedbackInvitation.id, invitation.id))
    .returning() as [InvitationRow];
  await closeIfAnswered(ctx, request.id);
  await recordAuditEvent(ctx, {
    action: 'performance.feedback_request.declined',
    subject: requestSubjectOf(request),
    changes: [{ table: performanceFeedbackInvitation, id: invitation.id, fields: [{ column: performanceFeedbackInvitation.state, from: 'pending', to: 'declined' }, performanceFeedbackInvitation.declineReason] }],
  });
  const names = await namesOf(ctx, [invitee]);
  await emit(ctx, {
    type: declinedType,
    recipients: [{ personId: request.askerPersonId }],
    subject: { kind: feedbackRequestKind, id: request.id, personId: request.askerPersonId },
    params: { invitee: names.get(invitee) ?? '—', askedAs: request.askedAs },
    key: `performance.feedback_declined:${invitation.id}`,
  });
  return (await invitedViews(ctx, [{ invitation: updated, request }]))[0]!;
});

/**
 * The due work of the day after a request's due date: its pending invitations become `expired`,
 * the request closes and the asker is told once. Nothing to do when none is pending.
 */
export async function expireRequest(ctx: CommandContext, requestId: Id): Promise<void> {
  const [request] = await ctx.tx.select().from(performanceFeedbackRequest)
    .where(and(eq(performanceFeedbackRequest.organizationId, ctx.organization.id), eq(performanceFeedbackRequest.id, requestId)));
  if (!request || !LocalDate.isAfter(todayOf(ctx), request.dueOn)) return;
  const expired = await ctx.tx.update(performanceFeedbackInvitation)
    .set({ state: 'expired', decidedAt: ctx.clock.now() })
    .where(and(
      eq(performanceFeedbackInvitation.organizationId, ctx.organization.id),
      eq(performanceFeedbackInvitation.requestId, request.id),
      eq(performanceFeedbackInvitation.state, 'pending'),
    ))
    .returning({ id: performanceFeedbackInvitation.id });
  if (expired.length === 0) return;
  await closeIfAnswered(ctx, request.id);
  await recordAuditEvent(ctx, {
    action: 'performance.feedback_request.expired',
    subject: requestSubjectOf(request),
    changes: expired.map(item => ({ table: performanceFeedbackInvitation, id: item.id, fields: [{ column: performanceFeedbackInvitation.state, from: 'pending', to: 'expired' }] })),
  });
  await emit(ctx, {
    type: expiredType,
    recipients: [{ personId: request.askerPersonId }],
    subject: { kind: feedbackRequestKind, id: request.id, personId: request.askerPersonId },
    params: { count: expired.length, askedAs: request.askedAs },
    key: `performance.feedback_expired:${request.id}`,
  });
}

async function requestViews(ctx: OperationContext, requests: readonly RequestRow[], invitations: readonly InvitationRow[]): Promise<RequestView[]> {
  const on = todayOf(ctx);
  const names = await namesOf(ctx, [...requests.map(row => row.subjectPersonId), ...invitations.map(row => row.inviteePersonId)]);
  return requests.map((request) => {
    const own = invitations.filter(item => item.requestId === request.id);
    return {
      id: request.id,
      version: request.version,
      askedAs: request.askedAs,
      subject: { personId: request.subjectPersonId, name: names.get(request.subjectPersonId) ?? null, relationshipId: request.subjectRelationshipId },
      prompt: request.prompt,
      dueOn: request.dueOn,
      state: request.state === 'closed' ? 'closed' : requestStateOn(own.map(item => item.state), request.dueOn, on),
      createdAt: request.createdAt,
      invitations: own.map(item => ({
        id: item.id,
        version: item.version,
        invitee: { personId: item.inviteePersonId, name: names.get(item.inviteePersonId) ?? null },
        state: invitationStateOn(item.state, request.dueOn, on),
        declineReason: item.declineReason,
        feedbackId: item.feedbackId,
      })),
    };
  });
}

async function invitedViews(ctx: OperationContext, entries: readonly { invitation: InvitationRow; request: RequestRow }[]): Promise<InvitedView[]> {
  const on = todayOf(ctx);
  const names = await namesOf(ctx, entries.flatMap(entry => [entry.request.askerPersonId, entry.request.subjectPersonId]));
  return entries.map(({ invitation, request }) => ({
    id: invitation.id,
    version: invitation.version,
    requestId: request.id,
    askedAs: request.askedAs,
    asker: { personId: request.askerPersonId, name: names.get(request.askerPersonId) ?? null },
    subject: { personId: request.subjectPersonId, name: names.get(request.subjectPersonId) ?? null },
    prompt: request.prompt,
    dueOn: request.dueOn,
    state: invitationStateOn(invitation.state, request.dueOn, on),
    answerVisibility: answerVisibility(request.askedAs),
    createdAt: invitation.createdAt,
  }));
}

/**
 * The requests the viewer made, newest first, and the invitations addressed to them (pending first),
 * each read under the self rule: a request is its asker's, an invitation its invitee's.
 */
export const myRequests = defineQuery('performance.myRequests', async (ctx, _input: Record<string, never>): Promise<MyRequests> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return { asked: [], invited: [] };
  const asked = (await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: feedbackRequestKind,
    subject: { person: performanceFeedbackRequest.askerPersonId },
    tables: [performanceFeedbackRequest],
    fields: { row: ['performance', 'directory'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceFeedbackRequest, ...select }).from(performanceFeedbackRequest)
        .where(and(eq(performanceFeedbackRequest.organizationId, ctx.organization.id), eq(performanceFeedbackRequest.askerPersonId, viewer), where))
        .orderBy(desc(performanceFeedbackRequest.createdAt), desc(performanceFeedbackRequest.id));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  })).filter(entry => entry.allowedBy.rule === 'self' && entry.row).map(entry => entry.row!);
  const invitations = asked.length === 0
    ? []
    : await ctx.tx.select().from(performanceFeedbackInvitation)
        .where(and(eq(performanceFeedbackInvitation.organizationId, ctx.organization.id), inArray(performanceFeedbackInvitation.requestId, asked.map(row => row.id))))
        .orderBy(asc(performanceFeedbackInvitation.createdAt), asc(performanceFeedbackInvitation.id));
  const invited = (await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: feedbackInvitationKind,
    subject: { person: performanceFeedbackInvitation.inviteePersonId },
    tables: [performanceFeedbackInvitation, performanceFeedbackRequest],
    fields: { invitation: ['performance', 'directory'], request: ['performance', 'directory'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ invitation: performanceFeedbackInvitation, request: performanceFeedbackRequest, ...select }).from(performanceFeedbackInvitation)
        .innerJoin(performanceFeedbackRequest, and(
          eq(performanceFeedbackRequest.organizationId, performanceFeedbackInvitation.organizationId),
          eq(performanceFeedbackRequest.id, performanceFeedbackInvitation.requestId),
        ))
        .where(and(eq(performanceFeedbackInvitation.organizationId, ctx.organization.id), eq(performanceFeedbackInvitation.inviteePersonId, viewer), where))
        .orderBy(desc(performanceFeedbackInvitation.createdAt), desc(performanceFeedbackInvitation.id));
      return found.map(entry => ({ id: entry.invitation.id, invitation: entry.invitation, request: entry.request, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  })).filter(entry => entry.allowedBy.rule === 'self' && entry.invitation && entry.request)
    .map(entry => ({ invitation: entry.invitation!, request: entry.request! }));
  const views = await invitedViews(ctx, invited);
  return {
    asked: await requestViews(ctx, asked, invitations),
    invited: [...views.filter(item => item.state === 'pending'), ...views.filter(item => item.state !== 'pending')],
  };
});
