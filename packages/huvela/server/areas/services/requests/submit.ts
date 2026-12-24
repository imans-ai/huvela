/**
 * Opening a Service Request (ADR 0091, ADR 0093).
 *
 * `submit(ctx, { serviceKey, relationshipId?, answers, subjectRelationshipId?,
 * onBehalfOfRelationshipId?, channel? })` → `{ id, protocol, expectedBy, state }`, in one
 * transaction: it pins the Service's current version, checks who may open it (the Actor Stage,
 * the Audience, the version's openers), captures the answers in the version's identified
 * Collection, routes the request to a Desk (the Service's routing rules, else its default Desk; a
 * request nobody there could read is flagged as a routing gap), allocates the Protocol Number
 * and, when the version asks for approval before work, opens the Approval Case. Send an
 * `Idempotency-Key`.
 *
 * Who opens it is the operation, never a field (ADR 0093):
 *
 * - **The person, for themself** (`portal`): the Service opens to `self`; `relationshipId` is one of
 *   their own relationships (absent: their only one in force; a former worker's last one).
 * - **A manager about a report** (`subjectRelationshipId`, `portal`): the Service opens to
 *   `manager_about` and the report is a current direct report. The manager is the requester; the
 *   report is the subject and data subject, and sees it only when the version says so.
 * - **A manager for a report** (`onBehalfOfRelationshipId`, `manager`): the Service opens to
 *   `manager_on_behalf` (never a restricted one) and the report is a current direct report. The
 *   report is the requester; the manager is recorded as the opener.
 * - **A Desk Agent for a person** (`onBehalfOfRelationshipId` with `channel`: `counter`, `phone`,
 *   `paper`): the Service opens to `agent_on_behalf` or `agent_only`, and the agent's Grant covers
 *   the person for the Service's Data Class. The answers are recorded on the person's behalf, with
 *   the means. Works for a person with no Host User: everything is keyed to the Person.
 *
 * `saveDraft(ctx, { serviceKey, relationshipId?, answers })` keeps the person's unsent form on the
 * server for seven days (never in the browser); `serviceForm(ctx, { key })` is the form with the
 * draft, for the person's page.
 *
 * `expectedBy` is the resolution aim of the request's service levels, `null` when they are off or
 * the aim has passed (`requesterAim`).
 */
import { and, eq, lt } from 'drizzle-orm';
import { accessContext, authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { nextNumber } from '../../../kernel/numbering';
import { publish } from '../../../kernel/outbox';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { type AnswerValue, admitRespondent, submitAnswers, submitOnBehalf } from '../../../kernel/questionnaire';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate } from '../../../kernel/time';
import { SERVICES_HANDLE } from '../desk/kinds';
import { viewerOf } from '../offer/catalog';
import { type DeskServiceRow, type ServiceVersionRow, deskServiceEntries, findDeskService, findVersion } from '../offer/desk-services';
import type { ServiceLabels } from '../offer/domain/catalog';
import { type DeskOpener, type FormItem, MAX_ANSWER_TEXT } from '../offer/domain/desk-service';
import { SERVICES_FOR_ME, servicesToday } from '../offer/kinds';
import { servicesDeskService } from '../offer/schema';
import { eventData, openServiceApproval } from './approval';
import { type RequestAttachmentInput, storeAttachments } from './attachments';
import { tryAutomaticLetter } from './letters';
import { requestClocks, requesterAim, reopenCutoff } from './clocks';
import { writeEvent } from './common';
import { reached } from './handling';
import { ASSISTED_CHANNELS, type AssistedChannel, type RequestOrigin, type RequestState } from './domain/lifecycle';
import { noPermission, notFound, refuse } from './errors';
import { requestSubmitted } from './events';
import { eligibleAgents } from './keys';
import { DRAFT_DAYS, protocolSeries, requestKind } from './kinds';
import { closeRequest, refreshLevels } from './level-work';
import { notifyRequester } from './notices';
import { routeRequest } from './routing';
import { type DraftRow, type RequestRow, type StoredAnswer, servicesRequest, servicesRequestDraft, servicesRequestEvent } from './schema';
import { scheduleDraftExpiry } from './draft-work';

export interface SubmitInput {
  readonly attachments?: readonly RequestAttachmentInput[] | undefined;
  readonly serviceKey: string;
  /** The requester's own relationship, when they open it for themself. */
  readonly relationshipId?: Id | null;
  readonly answers: Readonly<Record<string, unknown>>;
  /** A manager's request about a current report. */
  readonly subjectRelationshipId?: Id | null;
  /** A request taken for someone else, by a manager or a Desk Agent. */
  readonly onBehalfOfRelationshipId?: Id | null;
  /** How a Desk Agent took it: at the counter (default), by phone, or from paper. */
  readonly channel?: AssistedChannel | null;
}

export interface SubmitResult {
  readonly id: Id;
  readonly protocol: string;
  /** The expected date the requester reads; `null` until service levels exist. */
  readonly expectedBy: LocalDate | null;
  readonly state: RequestState;
}

/** Who asks, about whom, typed by whom, and how the answers are recorded. */
export interface RequestPlan {
  readonly requester: EmploymentFacts;
  readonly subject: EmploymentFacts | null;
  readonly openedByPersonId: Id | null;
  readonly origin: RequestOrigin;
  readonly capture:
    | { readonly mode: 'respondent'; readonly personId: Id; readonly userId: string | null }
    | { readonly mode: 'on_behalf'; readonly means: 'in_person' | 'phone' | 'paper' }
    | { readonly mode: 'kiosk' };
}

const MEANS = { counter: 'in_person', phone: 'phone', paper: 'paper' } as const;

/** A published Desk Service and the version a new request pins. */
export async function publishedService(ctx: OperationContext, key: string): Promise<{ service: DeskServiceRow; version: ServiceVersionRow }> {
  const service = await findDeskService(ctx, key);
  if (!service || service.state !== 'published' || !service.currentVersionId) throw notFound('service');
  return { service, version: await findVersion(ctx, service.currentVersionId) };
}

async function employmentOf(ctx: OperationContext, relationshipId: Id): Promise<EmploymentFacts> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts) throw notFound('relationship');
  return facts;
}

/** The viewer's own relationship: the one named, their only one in force, or a former worker's last one. */
async function ownRelationship(ctx: OperationContext, personId: Id, relationshipId: Id | null | undefined, on: LocalDate): Promise<EmploymentFacts> {
  if (relationshipId) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts || facts.personId !== personId) throw notFound('relationship');
    return facts;
  }
  const active = await people(ctx).relationshipsOf(ctx, { personId, on });
  if (active.length > 1) throw refuse('invalid_input', 'relationship_required', ['relationshipId']);
  if (active[0]) return active[0];
  const history = [...await people(ctx).relationshipHistory(ctx, { personId })].sort((a, b) => LocalDate.compare(b.end ?? b.start, a.end ?? a.start));
  if (!history[0]) throw refuse('invalid_input', 'no_relationship', ['relationshipId']);
  return history[0];
}

/** Whether one of the viewer's relationships is the direct manager of `relationshipId` today. */
async function managesDirectly(ctx: OperationContext, managerRelationshipIds: readonly Id[], relationshipId: Id, on: LocalDate): Promise<Id | null> {
  const manager = await people(ctx).managerOf(ctx, { relationshipId, on });
  return manager.relationshipId && managerRelationshipIds.includes(manager.relationshipId) ? manager.relationshipId : null;
}

const allows = (version: ServiceVersionRow, opener: DeskOpener) => version.terms.openers.includes(opener);

/**
 * Whether the catalogue offers the Service to the viewer (their Actor Stage, an opener they are,
 * its Audience), as `not_found` when it does not; returns whether they manage someone today.
 */
async function openToViewer(ctx: OperationContext, service: DeskServiceRow, relationshipId: Id | null): Promise<{ readonly manages: boolean }> {
  const viewer = await viewerOf(ctx, relationshipId);
  if (viewer.personId === null || !ctx.can(SERVICES_FOR_ME)) throw notFound('service');
  const entries = await deskServiceEntries(ctx, { personId: viewer.personId, stage: viewer.stage, manages: viewer.manages, asked: viewer.asked, on: viewer.on });
  if (!entries.some(entry => entry.row.id === service.id)) throw notFound('service');
  return { manages: viewer.manages };
}

/** Decides who is opening the request and checks they may; throws the reason when they may not. */
async function planOf(ctx: CommandContext, input: SubmitInput, service: DeskServiceRow, version: ServiceVersionRow): Promise<RequestPlan> {
  const access = await accessContext(ctx);
  const me = access.personId;
  const on = servicesToday(ctx);
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : null;
  if (input.subjectRelationshipId && input.onBehalfOfRelationshipId) throw refuse('invalid_input', 'about_or_for', ['subjectRelationshipId']);

  if (input.onBehalfOfRelationshipId) {
    const target = await employmentOf(ctx, input.onBehalfOfRelationshipId);
    if (input.channel === null || input.channel === undefined) {
      if (me === null || !allows(version, 'manager_on_behalf') || version.restricted) throw refuse('domain_rule_violated', 'opener_not_allowed');
      await openToViewer(ctx, service, null);
      if (await managesDirectly(ctx, access.relationshipIds, target.relationshipId, on) === null) throw notFound('relationship');
      return { requester: target, subject: null, openedByPersonId: me, origin: 'manager', capture: { mode: 'respondent', personId: me, userId } };
    }
    if (!(ASSISTED_CHANNELS as readonly string[]).includes(input.channel)) throw refuse('invalid_input', 'unknown_channel', ['channel']);
    if (!ctx.can(SERVICES_HANDLE)) throw refuse('domain_rule_violated', 'opener_not_allowed');
    if (!allows(version, 'agent_on_behalf') && !allows(version, 'agent_only')) throw refuse('domain_rule_violated', 'opener_not_allowed');
    if (me !== null && target.personId === me) throw refuse('domain_rule_violated', 'not_for_yourself');
    await authorize(ctx, {
      capability: SERVICES_HANDLE,
      subject: { personId: target.personId, relationshipId: target.relationshipId, legalEntityId: target.legalEntityId },
      classes: [version.dataClass],
    });
    return { requester: target, subject: null, openedByPersonId: me, origin: input.channel, capture: { mode: 'on_behalf', means: MEANS[input.channel] } };
  }

  if (me === null) throw refuse('invalid_input', 'no_linked_person');
  await openToViewer(ctx, service, input.relationshipId ?? null);

  if (input.subjectRelationshipId) {
    if (!allows(version, 'manager_about') || access.stage !== 'worker') throw refuse('domain_rule_violated', 'opener_not_allowed');
    const subject = await employmentOf(ctx, input.subjectRelationshipId);
    const managing = await managesDirectly(ctx, access.relationshipIds, subject.relationshipId, on);
    if (managing === null) throw notFound('relationship');
    return { requester: await employmentOf(ctx, managing), subject, openedByPersonId: null, origin: 'portal', capture: { mode: 'respondent', personId: me, userId } };
  }

  if (!allows(version, 'self')) throw refuse('domain_rule_violated', 'opener_not_allowed');
  const requester = await ownRelationship(ctx, me, input.relationshipId, on);
  await authorize(ctx, {
    capability: SERVICES_FOR_ME,
    subject: { personId: me, relationshipId: requester.relationshipId, legalEntityId: requester.legalEntityId },
    classes: ['employment'],
    selfOnly: true,
  });
  return { requester, subject: null, openedByPersonId: null, origin: 'portal', capture: { mode: 'respondent', personId: me, userId } };
}

/** The answers as given, kept for both lenses: only the form's items, as text or option ids. */
function storedAnswers(form: readonly FormItem[], answers: Readonly<Record<string, unknown>>): Record<string, StoredAnswer> {
  const out: Record<string, StoredAnswer> = {};
  for (const item of form) {
    const value = answers[item.id];
    if (typeof value === 'string' && value.trim() !== '') out[item.id] = value.trim();
    else if (Array.isArray(value) && value.every(entry => typeof entry === 'string') && value.length > 0) out[item.id] = [...value as string[]];
  }
  return out;
}

/** Kiosk intake has no Host respondent. Validate the pinned form before storing its answers. */
function kioskAnswers(form: readonly FormItem[], answers: Readonly<Record<string, unknown>>): Record<string, StoredAnswer> {
  const allowed = new Set(form.map(item => item.id));
  if (Object.keys(answers).some(id => !allowed.has(id))) throw refuse('invalid_input', 'kiosk_answer', ['answers']);
  for (const item of form) {
    const raw = Object.hasOwn(answers, item.id) ? answers[item.id] : undefined;
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
      if (item.required === false) continue;
    }
    else if (item.type === 'text' && typeof value === 'string' && [...value].length <= (item.maxLength ?? MAX_ANSWER_TEXT)) continue;
    else if (item.type === 'single_choice' && item.options?.some(option => option.id === value)) continue;
    else if (item.type === 'multi_choice' && Array.isArray(value) && new Set(value).size === value.length
      && value.every(entry => item.options?.some(option => option.id === entry))) continue;
    throw refuse('invalid_input', 'kiosk_answer', ['answers', item.id]);
  }
  return storedAnswers(form, answers);
}

/**
 * Files a request under a plan: the row, the answers in the questionnaire, the Protocol Number, the
 * Approval Case and the first event, its audit event, its outbox event and the requester's notice.
 * `respondent` is the context that answers when the plan records the answers as the respondent's
 * own (the command's own; the demo's acting as the person).
 */
export async function fileRequest(ctx: CommandContext, input: {
  service: DeskServiceRow;
  version: ServiceVersionRow;
  plan: RequestPlan;
  answers: Readonly<Record<string, unknown>>;
  id?: Id | null;
  respondent?: CommandContext;
  followUpOf?: Id;
  attachments?: readonly RequestAttachmentInput[];
}): Promise<RequestRow> {
  const { service, version, plan } = input;
  const { desk, rule } = await routeRequest(ctx, { service, relationship: plan.requester });
  const dataSubject = plan.subject ?? plan.requester;
  const on = servicesToday(ctx);
  const protocol = await nextNumber(ctx, protocolSeries, { year: LocalDate.parts(on).year });
  const now = ctx.clock.now();
  const id = input.id ?? newId();
  const answers = plan.capture.mode === 'kiosk' ? kioskAnswers(version.terms.form, input.answers) : storedAnswers(version.terms.form, input.answers);
  const [inserted] = await ctx.tx.insert(servicesRequest).values({
    id,
    organizationId: ctx.organization.id,
    protocol,
    serviceId: service.id,
    serviceVersionId: version.id,
    requesterPersonId: plan.requester.personId,
    requesterRelationshipId: plan.requester.relationshipId,
    subjectPersonId: plan.subject?.personId ?? null,
    subjectRelationshipId: plan.subject?.relationshipId ?? null,
    dataSubjectPersonId: dataSubject.personId,
    dataSubjectRelationshipId: dataSubject.relationshipId,
    openedByPersonId: plan.openedByPersonId,
    openedByUserId: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    origin: plan.origin,
    legalEntityId: dataSubject.legalEntityId,
    deskId: desk.id,
    followUpOf: input.followUpOf,
    state: 'open',
    dataClass: version.dataClass,
    restricted: version.restricted,
    subjectSees: plan.subject ? version.terms.subjectSees : true,
    managerSees: version.terms.managerSees,
    answers,
    submittedAt: now,
    updatedAt: now,
  }).returning();
  let row = inserted!;
  // A request nobody on the routed Desk could read is a routing gap: flagged, never widened.
  const uncovered = (await eligibleAgents(ctx, row, desk)).length === 0;

  const about = { kind: requestKind, id: row.id };
  const given = input.answers as Readonly<Record<string, AnswerValue>>;
  if (plan.capture.mode === 'on_behalf') {
    const admission = await admitRespondent(ctx, { collectionId: version.collectionId, respondent: { personId: plan.requester.personId, userId: null }, about });
    const recorded = await submitOnBehalf(ctx, {
      admissionId: admission.id,
      answers: given,
      means: plan.capture.means,
      subject: { personId: dataSubject.personId, relationshipId: dataSubject.relationshipId, legalEntityId: dataSubject.legalEntityId },
    });
    row = { ...row, admissionId: admission.id, responseId: recorded.responseId };
  }
  else if (plan.capture.mode === 'respondent') {
    const admission = await admitRespondent(ctx, { collectionId: version.collectionId, respondent: { personId: plan.capture.personId, userId: plan.capture.userId }, about });
    await submitAnswers(input.respondent ?? ctx, { admissionId: admission.id, answers: given });
    row = { ...row, admissionId: admission.id };
  }

  const caseId = await openServiceApproval(ctx, row, service, version, desk.key, '1');
  const [updated] = await ctx.tx.update(servicesRequest)
    .set({
      admissionId: row.admissionId,
      responseId: row.responseId,
      approvalCaseId: caseId,
      uncovered,
      ...(caseId ? { state: 'on_hold' as const, holdReason: 'approval' as const } : {}),
    })
    .where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, row.id)))
    .returning();
  row = updated!;
  await storeAttachments(ctx, row, input.attachments, null);
  const actor = plan.openedByPersonId ?? (plan.capture.mode === 'respondent' ? plan.capture.personId : plan.capture.mode === 'kiosk' ? plan.requester.personId : null);
  const submittedEvent = await writeEvent(ctx, { requestId: row.id, kind: 'submitted', actorPersonId: actor, fromState: null, toState: 'open', detail: { origin: plan.origin, rule, uncovered } });
  if (caseId) await writeEvent(ctx, { requestId: row.id, kind: 'approval_started', actorPersonId: null, fromState: 'open', toState: 'on_hold', holdReason: 'approval' });
  await recordAuditEvent(ctx, {
    action: 'services.request.submitted',
    subject: { kind: requestKind, id: row.id, personId: row.dataSubjectPersonId, legalEntityId: row.legalEntityId, ...(row.dataSubjectRelationshipId ? { employmentRelationshipId: row.dataSubjectRelationshipId } : {}) },
    changes: [{
      table: servicesRequest,
      id: row.id,
      fields: [servicesRequest.protocol, servicesRequest.serviceVersionId, servicesRequest.requesterPersonId, servicesRequest.origin, servicesRequest.deskId, servicesRequest.state, servicesRequest.uncovered],
    }, {
      table: servicesRequestEvent,
      id: submittedEvent,
      fields: [servicesRequestEvent.kind, servicesRequestEvent.toState],
    }],
  });
  await publish(ctx, requestSubmitted, { subject: about, legalEntityId: row.legalEntityId, data: eventData(row, service.key) });
  await notifyRequester(ctx, row, 'request_received', 'submitted');
  if (plan.capture.mode !== 'kiosk') await ctx.tx.delete(servicesRequestDraft).where(and(
    eq(servicesRequestDraft.organizationId, ctx.organization.id),
    eq(servicesRequestDraft.personId, plan.requester.personId),
    eq(servicesRequestDraft.serviceId, service.id),
  ));
  return refreshLevels(ctx, await tryAutomaticLetter(ctx, row, version.terms));
}

/** Opens a Service Request. */
export const submit = defineCommand('services.submit', async (ctx, input: SubmitInput): Promise<SubmitResult> => {
  const { service, version } = await publishedService(ctx, input.serviceKey);
  const plan = await planOf(ctx, input, service, version);
  const row = await fileRequest(ctx, { service, version, plan, answers: input.answers ?? {}, ...(input.attachments ? { attachments: input.attachments } : {}) });
  return submitResult(ctx, row);
});

export async function submitResult(ctx: OperationContext, row: RequestRow): Promise<SubmitResult> {
  return { id: row.id, protocol: row.protocol, expectedBy: requesterAim(await requestClocks(ctx, row), ctx.clock.now()).expectedBy, state: row.state };
}

export const followUp = defineCommand('services.followUp', async (ctx, input: {
  id: Id; answers: Readonly<Record<string, unknown>>; relationshipId?: Id | null;
}): Promise<SubmitResult> => {
  const { row } = await reached(ctx, input.id, 'requester');
  if (row.state !== 'closed') {
    const cutoff = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
    if (!cutoff || ctx.clock.now() < cutoff) throw refuse('domain_rule_violated', 'follow_up_requires_closed');
    await closeRequest(ctx, row, cutoff);
  }
  const [previous] = await ctx.tx.select({ key: servicesDeskService.key }).from(servicesDeskService)
    .where(and(eq(servicesDeskService.organizationId, ctx.organization.id), eq(servicesDeskService.id, row.serviceId)));
  if (!previous) throw notFound('service');
  const { service, version } = await publishedService(ctx, previous.key);
  if (row.restricted && !version.restricted) throw refuse('domain_rule_violated', 'follow_up_restricted');
  const plan = await planOf(ctx, { serviceKey: previous.key, answers: input.answers,
    relationshipId: input.relationshipId ?? row.requesterRelationshipId, subjectRelationshipId: row.subjectRelationshipId,
  }, service, version);
  return submitResult(ctx, await fileRequest(ctx, { service, version, plan, answers: input.answers, followUpOf: row.id }));
});

export interface DraftInput {
  readonly serviceKey: string;
  readonly relationshipId?: Id | null;
  readonly answers: Readonly<Record<string, unknown>>;
}

export interface DraftView {
  readonly serviceKey: string;
  readonly relationshipId: Id | null;
  readonly answers: Readonly<Record<string, StoredAnswer>>;
  readonly expiresAt: Instant;
  readonly version: number;
}

/** Keeps the viewer's unsent form for a Service on the server, for seven days. */
export const saveDraft = defineCommand('services.saveDraft', async (ctx, input: DraftInput): Promise<DraftView> => {
  const { service, version } = await publishedService(ctx, input.serviceKey);
  const access = await accessContext(ctx);
  const me = access.personId;
  if (me === null) throw refuse('invalid_input', 'no_linked_person');
  await openToViewer(ctx, service, null);
  const on = servicesToday(ctx);
  const relationship = input.relationshipId ? await ownRelationship(ctx, me, input.relationshipId, on) : null;
  await authorize(ctx, { capability: SERVICES_FOR_ME, subject: { personId: me }, classes: ['employment'], selfOnly: true });
  const answers = storedAnswers(version.terms.form, input.answers ?? {});
  const now = ctx.clock.now();
  const expiresAt = Instant.plus(now, Duration.hours(DRAFT_DAYS * 24));
  const table = servicesRequestDraft;
  await ctx.tx.delete(table).where(and(eq(table.organizationId, ctx.organization.id), lt(table.expiresAt, now)));
  const [existing] = await ctx.tx.select().from(table)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, me), eq(table.serviceId, service.id)))
    .for('update');
  let row: DraftRow | undefined;
  if (existing) {
    ctx.expectVersion(existing.version);
    [row] = await ctx.tx.update(table)
      .set({ answers, relationshipId: relationship?.relationshipId ?? null, expiresAt, updatedAt: now, version: existing.version + 1 })
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, existing.id)))
      .returning();
  }
  else {
    [row] = await ctx.tx.insert(table).values({
      organizationId: ctx.organization.id,
      serviceId: service.id,
      personId: me,
      relationshipId: relationship?.relationshipId ?? null,
      answers,
      expiresAt,
      updatedAt: now,
    }).returning();
  }
  await recordAuditEvent(ctx, {
    action: 'services.request_draft.saved',
    subject: { kind: requestKind, id: row!.id, personId: me },
    changes: [{ table, id: row!.id, fields: [table.answers] }],
  });
  await scheduleDraftExpiry(ctx, row!);
  return { serviceKey: service.key, relationshipId: row!.relationshipId, answers: row!.answers, expiresAt: row!.expiresAt, version: row!.version };
});

/** A Desk Service's form as the viewer opens it from the catalogue, with their saved draft. */
export interface ServiceFormView {
  readonly key: string;
  readonly labels: ServiceLabels;
  readonly summaries: ServiceLabels;
  readonly restricted: boolean;
  readonly form: readonly FormItem[];
  /** What the viewer may do: for themself, and as a manager about or for a report. */
  readonly openers: readonly DeskOpener[];
  readonly relationships: readonly { readonly relationshipId: Id; readonly legalEntityId: Id }[];
  readonly draft: DraftView | null;
}

export const serviceForm = defineQuery('services.serviceForm', async (ctx, input: { key: string }): Promise<ServiceFormView> => {
  const { service, version } = await publishedService(ctx, input.key);
  const access = await accessContext(ctx);
  const me = access.personId;
  if (me === null) throw notFound('service');
  const { manages } = await openToViewer(ctx, service, null);
  const on = servicesToday(ctx);
  const [draft] = await ctx.tx.select().from(servicesRequestDraft)
    .where(and(eq(servicesRequestDraft.organizationId, ctx.organization.id), eq(servicesRequestDraft.personId, me), eq(servicesRequestDraft.serviceId, service.id)));
  const live = draft && Instant.compare(draft.expiresAt, ctx.clock.now()) > 0 ? draft : null;
  const relationships = (await people(ctx).relationshipsOf(ctx, { personId: me, on })).map(item => ({ relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }));
  return {
    key: service.key,
    labels: service.labels,
    summaries: service.summaries,
    restricted: version.restricted,
    form: version.terms.form,
    openers: version.terms.openers.filter(item => item === 'self' || ((item === 'manager_about' || item === 'manager_on_behalf') && manages)),
    relationships,
    draft: live ? { serviceKey: service.key, relationshipId: live.relationshipId, answers: live.answers, expiresAt: live.expiresAt, version: live.version } : null,
  };
});

/** A Desk Service an agent may take a request for, with its form, for assisted intake. */
export interface IntakeServiceView {
  readonly key: string;
  readonly labels: ServiceLabels;
  readonly restricted: boolean;
  readonly form: readonly FormItem[];
}

/** The published Desk Services that open to Desk Agents (`agent_on_behalf`, `agent_only`), "Talk to HR" last. */
export const intakeServices = defineQuery('services.intakeServices', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly IntakeServiceView[] }> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const rows = await ctx.tx.select().from(servicesDeskService)
    .where(and(eq(servicesDeskService.organizationId, ctx.organization.id), eq(servicesDeskService.state, 'published')))
    .orderBy(servicesDeskService.last, servicesDeskService.key);
  const items: IntakeServiceView[] = [];
  for (const row of rows) {
    if (!row.currentVersionId) continue;
    const version = await findVersion(ctx, row.currentVersionId);
    if (!allows(version, 'agent_on_behalf') && !allows(version, 'agent_only')) continue;
    items.push({ key: row.key, labels: row.labels, restricted: version.restricted, form: version.terms.form });
  }
  return { items };
});
