/**
 * Feedback: send, edit within the edit lock, withdraw, open and archive, and the read of one
 * Person's Feedback as the viewer may see it.
 *
 * - `sendFeedback`: the viewer (a linked Person; never someone without a user account) writes to a
 *   colleague with a framework (`none`, `sbi`, `start_stop_continue`), optionally citing a
 *   Competency and a goal, and a visibility: `recipient` (default) or `recipient_and_manager`. With
 *   the manager included and a recipient holding several relationships, the relationship is
 *   required. An answer to a Feedback Request names its invitation and goes to the request's
 *   subject, with the default visibility of who asked.
 * - `editFeedback`: the author, until the recipient first opens it (`openFeedback`); then only
 *   `withdrawFeedback` is left, which hides it from everyone.
 * - `archiveFeedback`: the recipient puts it aside (or back).
 * - `feedbackFor(ctx, { personId, from?, to? })`: about oneself, what one received and gave; about
 *   a report, what was sent to them `recipient_and_manager` on the relationship the viewer manages
 *   today. No profile or Grant reads anyone's Feedback: rows are taken only under the self and
 *   reporting-line rules.
 * - `feedbackRecipient`: before sending, the recipient's relationships in force and who manages each
 *   today (the manager is shown by name before sending); `feedbackOptions`: the frameworks and the
 *   Competencies one may cite.
 */
import { type SQL, and, desc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { authorize, linkedPersonOf, linkedUserOf, readWithAccess } from '../../../kernel/access';
import { type AuditSubject, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { declarations, trackItem } from '../../../kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { catalogue } from '../../competencies';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import { feedbackKind, notFound, refuse, requirePermission } from './common';
import {
  FEEDBACK_FRAMEWORKS, FEEDBACK_VISIBILITIES, FRAMEWORK_PARTS, type FeedbackBody, type FeedbackFramework, type FeedbackReader, type FeedbackState,
  type FeedbackVisibility, answerVisibility, checkBody, editable, invitationStateOn, readerOf, showsBody,
} from './domain/visibility';
import { activeRelationships, managedWhere, managerPersonOf, namesOf, todayOf, viewerPerson } from './people';
import { performanceFeedback, performanceFeedbackInvitation, performanceFeedbackReport, performanceFeedbackRequest } from './schema';
import { FEEDBACK_ACTIVITY, receivedType, withdrawnClock } from './signals';

export type FeedbackRow = typeof performanceFeedback.$inferSelect;

export interface PersonRef {
  readonly personId: Id;
  readonly name: string | null;
}

/** One Feedback as its reader sees it. */
export interface FeedbackItem {
  readonly id: Id;
  readonly version: number;
  readonly reader: FeedbackReader;
  readonly author: PersonRef;
  readonly recipient: PersonRef & { readonly relationshipId: Id | null };
  readonly framework: FeedbackFramework;
  /** The text; `null` for a redacted item and, for its recipient, until they open it. */
  readonly body: FeedbackBody | null;
  readonly visibility: FeedbackVisibility;
  /** `sent` or `redacted` (a withdrawn item is read by nobody). */
  readonly state: Exclude<FeedbackState, 'withdrawn'>;
  /** For the recipient: whether they opened it. */
  readonly opened: boolean;
  /** For the author: whether they may still edit it (the edit lock). */
  readonly editable: boolean;
  /** For the recipient: whether they put it aside. */
  readonly archived: boolean;
  readonly competency: { readonly versionId: Id; readonly name: Readonly<Record<string, string>> } | null;
  readonly goalId: Id | null;
  /** Whether it answered a Feedback Request. */
  readonly answersRequest: boolean;
  /** Whether the viewer reported it and the report is still open. */
  readonly reportedByViewer: boolean;
  readonly sentAt: Instant;
  readonly editedAt: Instant | null;
}

export interface FeedbackView {
  readonly personId: Id;
  /** `self`: the viewer's own Feedback; `manager`: what the viewer reads as the Person's manager today. */
  readonly lens: 'self' | 'manager';
  readonly received: readonly FeedbackItem[];
  readonly given: readonly FeedbackItem[];
}

/** The viewer's own Feedback; `linked` is false (and the lists empty) for a viewer linked to no Person. */
export type MyFeedback = Omit<FeedbackView, 'personId'> & { readonly linked: boolean; readonly personId: Id | null };

const recipientSubject = {
  person: performanceFeedback.recipientPersonId,
  relationship: performanceFeedback.recipientRelationshipId,
  legalEntity: performanceFeedback.legalEntityId,
};

type ReadPath = 'received' | 'given' | 'managed';

/**
 * Feedback rows under one path, through the access module: the self rule for what the viewer
 * received or gave, the reporting-line rule for what a report received. A row reached any other way
 * (a Grant) is not taken.
 */
async function readFeedback(ctx: OperationContext, path: ReadPath, conditions: readonly SQL[]): Promise<FeedbackRow[]> {
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: feedbackKind,
    subject: path === 'given' ? { person: performanceFeedback.authorPersonId } : recipientSubject,
    tables: [performanceFeedback],
    fields: { row: ['performance', 'directory'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceFeedback, ...select }).from(performanceFeedback)
        .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), ne(performanceFeedback.state, 'withdrawn'), ...conditions, where))
        .orderBy(desc(performanceFeedback.sentAt), desc(performanceFeedback.id));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  });
  const rule = path === 'managed' ? 'reporting_line' : 'self';
  return rows.filter(entry => entry.allowedBy.rule === rule && entry.row !== undefined).map(entry => entry.row!);
}

/** The views of some rows for one viewer, who reads each of them as `reader`. */
export async function viewsOf(ctx: OperationContext, rows: readonly FeedbackRow[], viewerPersonId: Id | null, reader: (row: FeedbackRow) => FeedbackReader): Promise<FeedbackItem[]> {
  if (rows.length === 0) return [];
  const names = await namesOf(ctx, rows.flatMap(row => [row.authorPersonId, row.recipientPersonId]));
  const reported = viewerPersonId === null
    ? new Set<Id>()
    : new Set((await ctx.tx.select({ feedbackId: performanceFeedbackReport.feedbackId }).from(performanceFeedbackReport)
        .where(and(
          eq(performanceFeedbackReport.organizationId, ctx.organization.id),
          eq(performanceFeedbackReport.reporterPersonId, viewerPersonId),
          eq(performanceFeedbackReport.state, 'open'),
          inArray(performanceFeedbackReport.feedbackId, rows.map(row => row.id)),
        ))).map(entry => entry.feedbackId));
  return rows.map((row) => {
    const as = reader(row);
    const lock = { state: row.state, firstOpenedAt: row.firstOpenedAt };
    return {
      id: row.id,
      version: row.version,
      reader: as,
      author: { personId: row.authorPersonId, name: names.get(row.authorPersonId) ?? null },
      recipient: { personId: row.recipientPersonId, name: names.get(row.recipientPersonId) ?? null, relationshipId: row.recipientRelationshipId },
      framework: row.framework,
      body: showsBody(as, lock) ? row.body : null,
      visibility: row.visibility,
      state: row.state === 'redacted' ? 'redacted' : 'sent',
      opened: row.firstOpenedAt !== null,
      editable: as === 'author' && editable(lock),
      archived: as === 'recipient' && row.archivedAt !== null,
      competency: row.competencyVersionId ? { versionId: row.competencyVersionId, name: row.competencyName ?? {} } : null,
      goalId: row.goalId,
      answersRequest: row.invitationId !== null,
      reportedByViewer: reported.has(row.id),
      sentAt: row.sentAt,
      editedAt: row.editedAt,
    };
  });
}

function periodOf(input: { from?: LocalDate | null; to?: LocalDate | null }): SQL[] {
  const conditions: SQL[] = [];
  if (input.from) conditions.push(gte(performanceFeedback.sentAt, Instant.startOfDay(input.from, TimeZone.utc)));
  if (input.to) conditions.push(lt(performanceFeedback.sentAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)));
  return conditions;
}

/**
 * The Feedback about one Person the viewer may read, newest first: their own received and given
 * items, or, about a report, the items sent `recipient_and_manager` on the relationship the viewer
 * manages today. Anyone else reads nothing.
 */
export const feedbackFor = defineQuery('performance.feedbackFor', async (ctx, input: { personId: Id; from?: LocalDate | null; to?: LocalDate | null }): Promise<FeedbackView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const viewer = await linkedPersonOf(ctx);
  const period = periodOf(input);
  if (viewer !== null && viewer === input.personId) {
    const received = await readFeedback(ctx, 'received', [eq(performanceFeedback.recipientPersonId, viewer), ...period]);
    const given = await readFeedback(ctx, 'given', [eq(performanceFeedback.authorPersonId, viewer), ...period]);
    return {
      personId: input.personId,
      lens: 'self',
      received: await viewsOf(ctx, received, viewer, () => 'recipient'),
      given: await viewsOf(ctx, given.filter(row => row.recipientPersonId !== viewer), viewer, () => 'author'),
    };
  }
  const empty: FeedbackView = { personId: input.personId, lens: 'manager', received: [], given: [] };
  if (viewer === null) return empty;
  const managed = await managedWhere(ctx, viewer, performanceFeedback.recipientRelationshipId);
  if (managed === null) return empty;
  const rows = await readFeedback(ctx, 'managed', [
    eq(performanceFeedback.recipientPersonId, input.personId),
    eq(performanceFeedback.visibility, 'recipient_and_manager'),
    managed,
    ...period,
  ]);
  return { ...empty, received: await viewsOf(ctx, rows, viewer, row => (row.authorPersonId === viewer ? 'author' : 'manager')) };
});

/** The viewer's own Feedback (`feedbackFor` about the viewer's Person); nothing for a viewer linked to none. */
export const myFeedback = defineQuery('performance.myFeedback', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null }): Promise<MyFeedback> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return { linked: false, personId: null, lens: 'self', received: [], given: [] };
  return { linked: true, ...await feedbackFor(ctx, { personId: viewer, from: input.from ?? null, to: input.to ?? null }) };
});

export interface RecipientView {
  readonly personId: Id;
  readonly name: string | null;
  /** Whether they have a user account: without one, they see it once they get access. */
  readonly hasAccount: boolean;
  /** Their relationships in force today, each with who manages it today. */
  readonly relationships: readonly { readonly relationshipId: Id; readonly legalEntityId: Id; readonly manager: PersonRef | null }[];
  /** Whether the relationship must be chosen to include the manager. */
  readonly relationshipRequired: boolean;
}

/** Who a Feedback would reach: the recipient's relationships today and their managers, by name. */
export const feedbackRecipient = defineQuery('performance.feedbackRecipient', async (ctx, input: { personId: Id }): Promise<RecipientView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const relationships = await activeRelationships(ctx, input.personId);
  if (relationships.length === 0) throw notFound('performance_feedback');
  const managers = new Map<Id, Id | null>();
  for (const relationship of relationships) managers.set(relationship.relationshipId, await managerPersonOf(ctx, relationship.relationshipId));
  const names = await namesOf(ctx, [input.personId, ...[...managers.values()].filter((id): id is Id => id !== null)]);
  return {
    personId: input.personId,
    name: names.get(input.personId) ?? null,
    hasAccount: (await linkedUserOf(ctx, input.personId)) !== null,
    relationships: relationships.map((relationship) => {
      const manager = managers.get(relationship.relationshipId) ?? null;
      return { relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId, manager: manager ? { personId: manager, name: names.get(manager) ?? null } : null };
    }),
    relationshipRequired: relationships.length > 1,
  };
});

export interface FeedbackOptions {
  readonly frameworks: readonly { readonly code: FeedbackFramework; readonly parts: readonly string[] }[];
  readonly visibilities: readonly FeedbackVisibility[];
  /** The Competencies one may cite, by their current version. */
  readonly competencies: readonly { readonly versionId: Id; readonly code: string; readonly name: Readonly<Record<string, string>> }[];
}

/** What the composer offers: the frameworks with their parts, the visibilities and the Competencies. */
export const feedbackOptions = defineQuery('performance.feedbackOptions', async (ctx, _input: Record<string, never>): Promise<FeedbackOptions> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const competencies = await catalogue(ctx, {});
  return {
    frameworks: FEEDBACK_FRAMEWORKS.map(code => ({ code, parts: FRAMEWORK_PARTS[code] })),
    visibilities: FEEDBACK_VISIBILITIES,
    competencies: competencies.map(entry => ({ versionId: entry.versionId, code: entry.code, name: entry.name })),
  };
});

export interface SendFeedbackInput {
  /** The recipient; for an answer, the request's subject (may be left out). */
  readonly recipientPersonId?: Id | null;
  /** The recipient relationship it is about; required with the manager included when they hold several. */
  readonly recipientRelationshipId?: Id | null;
  readonly framework: FeedbackFramework;
  readonly body: Readonly<Record<string, string | null | undefined>>;
  /** Default `recipient`, or for an answer the default of who asked. */
  readonly visibility?: FeedbackVisibility | null;
  readonly competencyVersionId?: Id | null;
  readonly goalId?: Id | null;
  /** The invitation this Feedback answers. */
  readonly invitationId?: Id | null;
  /** For the demo; generated otherwise. */
  readonly newId?: Id;
}

export const auditSubjectOf = (row: Pick<FeedbackRow, 'id' | 'recipientPersonId' | 'recipientRelationshipId' | 'legalEntityId'>): AuditSubject => ({
  kind: feedbackKind,
  id: row.id,
  personId: row.recipientPersonId,
  ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
  ...(row.recipientRelationshipId ? { employmentRelationshipId: row.recipientRelationshipId } : {}),
});

function frameworkOf(value: unknown): FeedbackFramework {
  const found = FEEDBACK_FRAMEWORKS.find(code => code === value);
  if (!found) throw refuse('invalid_input', 'unknown_framework', ['framework']);
  return found;
}

function visibilityOf(value: unknown, fallback: FeedbackVisibility): FeedbackVisibility {
  if (value === null || value === undefined) return fallback;
  const found = FEEDBACK_VISIBILITIES.find(code => code === value);
  if (!found) throw refuse('invalid_input', 'unknown_visibility', ['visibility']);
  return found;
}

function bodyOf(framework: FeedbackFramework, parts: SendFeedbackInput['body']): FeedbackBody {
  const checked = checkBody(framework, parts ?? {});
  if ('problem' in checked) throw refuse('invalid_input', checked.problem.rule, checked.problem.field);
  return checked.body;
}

/** The relationship a Feedback is about: the one given, the only one in force, or none when the manager is not included. */
async function recipientRelationship(ctx: OperationContext, recipientPersonId: Id, given: Id | null | undefined, visibility: FeedbackVisibility) {
  const relationships = await activeRelationships(ctx, recipientPersonId);
  if (relationships.length === 0) throw refuse('domain_rule_violated', 'recipient_not_active', ['recipientPersonId']);
  if (given) {
    const found = relationships.find(item => item.relationshipId === given);
    if (!found) throw refuse('invalid_input', 'relationship_not_of_recipient', ['recipientRelationshipId']);
    return found;
  }
  if (relationships.length === 1) return relationships[0]!;
  if (visibility === 'recipient_and_manager') throw refuse('invalid_input', 'relationship_required', ['recipientRelationshipId']);
  return null;
}

async function competencyOf(ctx: OperationContext, versionId: Id | null | undefined): Promise<{ versionId: Id; name: Readonly<Record<string, string>> } | null> {
  if (!versionId) return null;
  const found = (await catalogue(ctx, {})).find(entry => entry.versionId === versionId);
  if (!found) throw refuse('invalid_input', 'unknown_competency', ['competencyVersionId']);
  return { versionId: found.versionId, name: found.name };
}

/** The author's own write: the self rule, as for anything one writes oneself. */
async function authorizeAuthor(ctx: CommandContext, authorPersonId: Id): Promise<void> {
  await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject: { personId: authorPersonId }, classes: ['performance'], selfOnly: true });
}

/** The recipient's own write (opening, archiving, reporting): the self rule. */
export async function authorizeRecipient(ctx: CommandContext, row: FeedbackRow): Promise<void> {
  await authorize(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subject: { personId: row.recipientPersonId, relationshipId: row.recipientRelationshipId, legalEntityId: row.legalEntityId },
    classes: ['performance'],
    selfOnly: true,
  });
}

/** The invitation an answer names, locked: the viewer's, still pending today, with its request. */
async function pendingInvitation(ctx: CommandContext, invitationId: Id, inviteePersonId: Id) {
  const [invitation] = await ctx.tx.select().from(performanceFeedbackInvitation)
    .where(and(eq(performanceFeedbackInvitation.organizationId, ctx.organization.id), eq(performanceFeedbackInvitation.id, invitationId)))
    .for('update');
  if (!invitation || invitation.inviteePersonId !== inviteePersonId) throw notFound('performance_feedback_invitation');
  const [request] = await ctx.tx.select().from(performanceFeedbackRequest)
    .where(and(eq(performanceFeedbackRequest.organizationId, ctx.organization.id), eq(performanceFeedbackRequest.id, invitation.requestId)));
  if (!request) throw notFound('performance_feedback_invitation');
  if (invitationStateOn(invitation.state, request.dueOn, todayOf(ctx)) !== 'pending') throw refuse('domain_rule_violated', 'invitation_closed');
  return { invitation, request };
}

/** Closes a request once none of its invitations is pending; returns whether it did. */
export async function closeIfAnswered(ctx: CommandContext, requestId: Id): Promise<boolean> {
  const states = await ctx.tx.select({ state: performanceFeedbackInvitation.state }).from(performanceFeedbackInvitation)
    .where(and(eq(performanceFeedbackInvitation.organizationId, ctx.organization.id), eq(performanceFeedbackInvitation.requestId, requestId)));
  if (states.some(entry => entry.state === 'pending')) return false;
  const closed = await ctx.tx.update(performanceFeedbackRequest)
    .set({ state: 'closed' })
    .where(and(eq(performanceFeedbackRequest.organizationId, ctx.organization.id), eq(performanceFeedbackRequest.id, requestId), eq(performanceFeedbackRequest.state, 'open')))
    .returning({ id: performanceFeedbackRequest.id });
  return closed.length > 0;
}

/** Sends a Feedback from the viewer, or the viewer's answer to an invitation (send an idempotency key). */
export const sendFeedback = defineCommand('performance.sendFeedback', async (ctx, input: SendFeedbackInput): Promise<FeedbackItem> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const author = await viewerPerson(ctx);
  await authorizeAuthor(ctx, author);
  const framework = frameworkOf(input.framework);
  const body = bodyOf(framework, input.body);
  const answering = input.invitationId ? await pendingInvitation(ctx, input.invitationId, author) : null;
  const recipientPersonId = answering ? answering.request.subjectPersonId : input.recipientPersonId;
  if (!recipientPersonId) throw refuse('invalid_input', 'recipient_required', ['recipientPersonId']);
  if (answering && input.recipientPersonId && input.recipientPersonId !== recipientPersonId) throw refuse('invalid_input', 'recipient_not_subject', ['recipientPersonId']);
  if (recipientPersonId === author) throw refuse('invalid_input', 'own_feedback', ['recipientPersonId']);
  const visibility = visibilityOf(input.visibility, answering ? answerVisibility(answering.request.askedAs) : 'recipient');
  const relationship = await recipientRelationship(ctx, recipientPersonId, input.recipientRelationshipId ?? answering?.request.subjectRelationshipId, visibility);
  const competency = await competencyOf(ctx, input.competencyVersionId);
  const now = ctx.clock.now();
  const [row] = await ctx.tx.insert(performanceFeedback).values({
    id: input.newId ?? newId(),
    organizationId: ctx.organization.id,
    authorPersonId: author,
    recipientPersonId,
    recipientRelationshipId: relationship?.relationshipId ?? null,
    legalEntityId: relationship?.legalEntityId ?? null,
    invitationId: answering?.invitation.id ?? null,
    competencyVersionId: competency?.versionId ?? null,
    competencyName: competency?.name ?? null,
    goalId: input.goalId ?? null,
    framework,
    body,
    visibility,
    sentAt: now,
  }).returning() as [FeedbackRow];
  const changes = [{
    table: performanceFeedback,
    id: row.id,
    fields: [performanceFeedback.body, { column: performanceFeedback.framework, to: framework }, { column: performanceFeedback.visibility, to: visibility }],
  }];
  if (answering) {
    await ctx.tx.update(performanceFeedbackInvitation)
      .set({ state: 'answered', feedbackId: row.id, decidedAt: now, version: answering.invitation.version + 1 })
      .where(eq(performanceFeedbackInvitation.id, answering.invitation.id));
    await closeIfAnswered(ctx, answering.request.id);
  }
  await recordAuditEvent(ctx, {
    action: answering ? 'performance.feedback.answered' : 'performance.feedback.sent',
    subject: auditSubjectOf(row),
    changes: answering
      ? [...changes, { table: performanceFeedbackInvitation, id: answering.invitation.id, fields: [{ column: performanceFeedbackInvitation.state, from: 'pending', to: 'answered' }] }]
      : changes,
  });
  const names = await namesOf(ctx, [author]);
  await emit(ctx, {
    type: receivedType,
    recipients: [{ personId: recipientPersonId }],
    subject: { kind: feedbackKind, id: row.id, personId: recipientPersonId },
    params: { author: names.get(author) ?? '—' },
    key: `performance.feedback_received:${row.id}`,
  });
  return (await viewsOf(ctx, [row], author, () => 'author'))[0]!;
});

/** The row of one Feedback the viewer wrote, locked. */
async function authoredRow(ctx: CommandContext, feedbackId: Id, author: Id): Promise<FeedbackRow> {
  const [row] = await ctx.tx.select().from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), eq(performanceFeedback.id, feedbackId)))
    .for('update');
  if (!row || row.authorPersonId !== author || row.state === 'withdrawn') throw notFound('performance_feedback');
  return row;
}

/** The row of one Feedback the viewer received, locked. */
async function receivedRow(ctx: CommandContext, feedbackId: Id, recipient: Id): Promise<FeedbackRow> {
  const [row] = await ctx.tx.select().from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), eq(performanceFeedback.id, feedbackId)))
    .for('update');
  if (!row || row.recipientPersonId !== recipient || row.state === 'withdrawn') throw notFound('performance_feedback');
  return row;
}

export interface EditFeedbackInput {
  readonly feedbackId: Id;
  readonly framework?: FeedbackFramework | null;
  readonly body?: Readonly<Record<string, string | null | undefined>> | null;
  readonly visibility?: FeedbackVisibility | null;
  readonly recipientRelationshipId?: Id | null;
  /** `null` removes the citation; absent keeps it. */
  readonly competencyVersionId?: Id | null;
}

/** The author edits a Feedback the recipient has not opened yet (send the version read). */
export const editFeedback = defineCommand('performance.editFeedback', async (ctx, input: EditFeedbackInput): Promise<FeedbackItem> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const author = await viewerPerson(ctx);
  const row = await authoredRow(ctx, input.feedbackId, author);
  ctx.expectVersion(row.version);
  if (!editable(row)) throw refuse('domain_rule_violated', row.state === 'sent' ? 'already_opened' : 'not_editable');
  await authorizeAuthor(ctx, author);
  const framework = input.framework ? frameworkOf(input.framework) : row.framework;
  const body = input.body || framework !== row.framework ? bodyOf(framework, input.body ?? {}) : row.body!;
  const visibility = visibilityOf(input.visibility, row.visibility);
  const relationship = await recipientRelationship(ctx, row.recipientPersonId, input.recipientRelationshipId ?? row.recipientRelationshipId, visibility);
  const competency = input.competencyVersionId === undefined
    ? (row.competencyVersionId ? { versionId: row.competencyVersionId, name: row.competencyName ?? {} } : null)
    : await competencyOf(ctx, input.competencyVersionId);
  const [updated] = await ctx.tx.update(performanceFeedback)
    .set({
      framework,
      body,
      visibility,
      recipientRelationshipId: relationship?.relationshipId ?? null,
      legalEntityId: relationship?.legalEntityId ?? null,
      competencyVersionId: competency?.versionId ?? null,
      competencyName: competency?.name ?? null,
      editedAt: ctx.clock.now(),
      version: row.version + 1,
    })
    .where(eq(performanceFeedback.id, row.id))
    .returning() as [FeedbackRow];
  await recordAuditEvent(ctx, {
    action: 'performance.feedback.edited',
    subject: auditSubjectOf(updated),
    changes: [{
      table: performanceFeedback,
      id: row.id,
      fields: [performanceFeedback.body, { column: performanceFeedback.framework, from: row.framework, to: framework }, { column: performanceFeedback.visibility, from: row.visibility, to: visibility }],
    }],
  });
  return (await viewsOf(ctx, [updated], author, () => 'author'))[0]!;
});

/** Whether the Processing Registry declares the withdrawn-feedback clock's activity (a test context may declare none). */
const clockDeclared = (): boolean => declarations().some(entry => entry.declaration.activity === FEEDBACK_ACTIVITY);

/** Hides a Feedback from everyone and starts its 90 days; the author's command and moderation come here. */
export async function writeWithdrawal(ctx: CommandContext, row: FeedbackRow): Promise<FeedbackRow> {
  const now = ctx.clock.now();
  const [updated] = await ctx.tx.update(performanceFeedback)
    .set({ state: 'withdrawn', withdrawnAt: now, version: row.version + 1 })
    .where(eq(performanceFeedback.id, row.id))
    .returning() as [FeedbackRow];
  if (clockDeclared()) {
    await trackItem(ctx, {
      clock: withdrawnClock,
      item: { kind: feedbackKind, id: row.id },
      legalEntityId: row.legalEntityId,
      personIds: [row.authorPersonId, row.recipientPersonId],
      fields: { withdrawnOn: todayOf(ctx) },
    });
  }
  return updated;
}

/** The author withdraws a Feedback: hidden from everyone, kept 90 days restricted (send the version read). */
export const withdrawFeedback = defineCommand('performance.withdrawFeedback', async (ctx, input: { feedbackId: Id }): Promise<{ readonly id: Id; readonly state: 'withdrawn' }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const author = await viewerPerson(ctx);
  const row = await authoredRow(ctx, input.feedbackId, author);
  ctx.expectVersion(row.version);
  await authorizeAuthor(ctx, author);
  await writeWithdrawal(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'performance.feedback.withdrawn',
    subject: auditSubjectOf(row),
    changes: [{ table: performanceFeedback, id: row.id, fields: [{ column: performanceFeedback.state, from: row.state, to: 'withdrawn' }] }],
  });
  return { id: row.id, state: 'withdrawn' };
});

/** The recipient opens a Feedback: the first opening ends the author's edit window. */
export const openFeedback = defineCommand('performance.openFeedback', async (ctx, input: { feedbackId: Id }): Promise<FeedbackItem> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const recipient = await viewerPerson(ctx);
  const row = await receivedRow(ctx, input.feedbackId, recipient);
  await authorizeRecipient(ctx, row);
  let current = row;
  if (row.firstOpenedAt === null) {
    [current] = await ctx.tx.update(performanceFeedback)
      .set({ firstOpenedAt: ctx.clock.now(), version: row.version + 1 })
      .where(eq(performanceFeedback.id, row.id))
      .returning() as [FeedbackRow];
  }
  await recordAuditEvent(ctx, {
    action: 'performance.feedback.opened',
    subject: auditSubjectOf(row),
    changes: row.firstOpenedAt === null ? [{ table: performanceFeedback, id: row.id, fields: [performanceFeedback.firstOpenedAt] }] : [],
  });
  return (await viewsOf(ctx, [current], recipient, () => 'recipient'))[0]!;
});

/** The recipient puts a Feedback aside, or back with `archived: false`. */
export const archiveFeedback = defineCommand('performance.archiveFeedback', async (ctx, input: { feedbackId: Id; archived?: boolean | null }): Promise<FeedbackItem> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const recipient = await viewerPerson(ctx);
  const row = await receivedRow(ctx, input.feedbackId, recipient);
  await authorizeRecipient(ctx, row);
  const archived = input.archived !== false;
  const [updated] = await ctx.tx.update(performanceFeedback)
    .set({ archivedAt: archived ? row.archivedAt ?? ctx.clock.now() : null, firstOpenedAt: row.firstOpenedAt ?? ctx.clock.now(), version: row.version + 1 })
    .where(eq(performanceFeedback.id, row.id))
    .returning() as [FeedbackRow];
  await recordAuditEvent(ctx, {
    action: archived ? 'performance.feedback.archived' : 'performance.feedback.unarchived',
    subject: auditSubjectOf(row),
    changes: [{ table: performanceFeedback, id: row.id, fields: [performanceFeedback.archivedAt] }],
  });
  return (await viewsOf(ctx, [updated], recipient, () => 'recipient'))[0]!;
});

/**
 * How the viewer reads one Feedback today (`readerOf` over the stored row and whether they manage
 * its recipient relationship now), or `null`.
 */
export async function readerToday(ctx: OperationContext, row: FeedbackRow, viewerPersonId: Id): Promise<FeedbackReader | null> {
  const managesRecipient = row.recipientRelationshipId !== null && row.visibility === 'recipient_and_manager'
    && (await managerPersonOf(ctx, row.recipientRelationshipId)) === viewerPersonId;
  return readerOf(row, { personId: viewerPersonId, managesRecipient });
}

/** The manager's write about a report's Feedback (a report to moderators): the reporting-line rule. */
export async function authorizeManager(ctx: CommandContext, row: FeedbackRow): Promise<void> {
  await authorize(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subject: { personId: row.recipientPersonId, relationshipId: row.recipientRelationshipId, legalEntityId: row.legalEntityId },
    classes: ['performance'],
  });
}
