/**
 * Messages to candidates before the Host can send mail: a recruiter prepares a Message about a
 * Candidacy from a template version (merge fields filled) or as free text, sends it from their own
 * channel (the screen opens a `mailto:` or messaging link, or copies the text) and records it as
 * sent, a staff assertion that says so. A rejected Candidacy with no rejection Message recorded is
 * "not informed" until one is recorded or someone marks it as one that cannot be informed, with a
 * reason.
 *
 * - `prepareMessage`, `recordMessageSent`, `markCannotBeInformed`: `huvela.recruiting.manage` over
 *   the Candidacy's Opening.
 * - `messagesOf` (recruiters), `notInformed` (the worklist, per Opening or across the actor's).
 *
 * Hidden: the merge values, the rendering, which Candidacies count as not informed, the recipient's
 * contacts read for the recruiter only.
 */
import { type SQL, and, asc, desc, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant } from '../../../kernel/time';
import { actorId, groupErrors, text } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_VIEW } from '../configuration/kinds';
import { findOpening } from '../openings/openings';
import { type CandidacyRow, managedCandidacy, reachedCandidacies, reachedCandidacy } from '../candidacies/access';
import { candidacyKind } from '../candidacies/kinds';
import { type CandidateContacts, candidateContacts } from '../candidacies/ports';
import { recruitingCandidacy } from '../candidacies/schema';
import { MAX_TEXT } from '../candidacies/domain/model';
import { MESSAGE_CHANNELS, MESSAGE_KINDS, MESSAGE_LIMITS, type MessageChannel, type MessageKind, type MessageState, type MergeValues, render, unknownFields } from './domain/render';
import { messageKind } from './kinds';
import { recruitingMessage, recruitingMessageTemplate, recruitingMessageTemplateVersion } from './schema';

const { refuse, notFound, noPermission } = groupErrors('messages');

export interface PrepareMessageInput {
  readonly candidacyId: Id;
  /** A template: its newest version is rendered. Absent: `kind`, `subject` and `body` are written freely. */
  readonly templateId?: Id | null;
  readonly kind?: MessageKind | null;
  readonly subject?: string | null;
  readonly body?: string | null;
  readonly channel: MessageChannel;
  readonly expectsReply?: boolean;
}

export interface MessageView {
  readonly id: Id;
  readonly candidacyId: Id;
  readonly kind: MessageKind;
  readonly subject: string;
  readonly body: string;
  readonly channel: MessageChannel;
  readonly state: MessageState;
  readonly expectsReply: boolean;
  readonly fromTemplate: boolean;
  readonly sentAt: Instant | null;
  /** A recorded Message is the recruiter's statement that they sent it. */
  readonly recordedByStaff: boolean;
  readonly evidenceDocumentId: Id | null;
  readonly preparedAt: Instant;
  readonly version: number;
}

/** A prepared Message with where to send it (the recruiter's view). */
export interface PreparedMessage extends MessageView {
  readonly recipient: CandidateContacts;
}

type MessageRow = typeof recruitingMessage.$inferSelect;

const viewOf = (row: MessageRow): MessageView => ({
  id: row.id,
  candidacyId: row.candidacyId,
  kind: row.kind,
  subject: row.subject,
  body: row.body,
  channel: row.channel,
  state: row.state,
  expectsReply: row.expectsReply,
  fromTemplate: row.templateVersionId !== null,
  sentAt: row.sentAt,
  recordedByStaff: row.state === 'recorded_sent',
  evidenceDocumentId: row.evidenceDocumentId,
  preparedAt: row.createdAt,
  version: row.version,
});

const subjectOf = (row: Pick<MessageRow, 'id' | 'personId' | 'legalEntityId'>) => ({ kind: messageKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId });

/**
 * The condition over Candidacy rows of those not informed: rejected, no rejection Message recorded
 * as sent, not marked as one that cannot be informed.
 */
export function notInformedWhere(ctx: OperationContext): SQL {
  return and(
    eq(recruitingCandidacy.state, 'closed'),
    eq(recruitingCandidacy.outcome, 'rejected'),
    isNull(recruitingCandidacy.cannotInformReason),
    notExists(ctx.tx.select({ one: sql`1` }).from(recruitingMessage).where(and(
      eq(recruitingMessage.organizationId, ctx.organization.id),
      eq(recruitingMessage.candidacyId, recruitingCandidacy.id),
      eq(recruitingMessage.kind, 'rejection'),
      eq(recruitingMessage.state, 'recorded_sent'),
    ))),
  )!;
}

/** The values of the merge fields for one Candidacy, as the recruiter sends it. */
async function mergeValues(ctx: OperationContext, candidacy: CandidacyRow): Promise<MergeValues> {
  const opening = await findOpening(ctx, candidacy.openingId);
  const entity = await getLegalEntity(ctx, { id: candidacy.legalEntityId });
  const me = await linkedPersonOf(ctx);
  const names = await people(ctx).displayNames(ctx, { personIds: me ? [candidacy.personId, me] : [candidacy.personId], purpose: 'everyday' });
  return {
    person_name: names.get(candidacy.personId) ?? '',
    opening_title: opening.title,
    legal_entity: entity.tradeName ?? entity.legalName,
    recruiter_name: me ? names.get(me) ?? '' : '',
  };
}

/** Writes a draft Message with its audit event; the command and the demo come here. */
export async function writeMessage(ctx: CommandContext, candidacy: CandidacyRow, input: Omit<PrepareMessageInput, 'candidacyId'>): Promise<MessageRow> {
  if (!(MESSAGE_CHANNELS as readonly string[]).includes(input.channel)) throw refuse('invalid_input', 'channel_required', ['channel']);
  let kind: MessageKind;
  let subject: string;
  let body: string;
  let templateVersionId: Id | null = null;
  if (input.templateId) {
    const [template] = await ctx.tx.select().from(recruitingMessageTemplate)
      .where(and(eq(recruitingMessageTemplate.organizationId, ctx.organization.id), eq(recruitingMessageTemplate.id, input.templateId)));
    if (!template) throw notFound('message_template');
    if (!template.active) throw refuse('domain_rule_violated', 'template_inactive', ['templateId']);
    const [version] = await ctx.tx.select().from(recruitingMessageTemplateVersion)
      .where(and(eq(recruitingMessageTemplateVersion.organizationId, ctx.organization.id), eq(recruitingMessageTemplateVersion.templateId, template.id)))
      .orderBy(desc(recruitingMessageTemplateVersion.number)).limit(1);
    const values = await mergeValues(ctx, candidacy);
    kind = template.kind;
    subject = render(version!.subject, values);
    body = render(text(input.body) ?? version!.body, values);
    templateVersionId = version!.id;
  }
  else {
    if (!input.kind || !(MESSAGE_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'kind_required', ['kind']);
    const free = { subject: text(input.subject), body: text(input.body) };
    if (free.subject === null) throw refuse('invalid_input', 'subject_required', ['subject']);
    if (free.body === null) throw refuse('invalid_input', 'body_required', ['body']);
    kind = input.kind;
    const values = await mergeValues(ctx, candidacy);
    for (const [field, value] of [['subject', free.subject], ['body', free.body]] as const) {
      const unknown = unknownFields(value);
      if (unknown.length > 0) throw refuse('invalid_input', 'unknown_merge_field', [field], { field: unknown[0]! });
    }
    subject = render(free.subject, values);
    body = render(free.body, values);
  }
  if (subject.length > MESSAGE_LIMITS.subject) throw refuse('invalid_input', 'subject_too_long', ['subject']);
  if (body.length > MESSAGE_LIMITS.body) throw refuse('invalid_input', 'body_too_long', ['body']);
  const [row] = await ctx.tx.insert(recruitingMessage).values({
    organizationId: ctx.organization.id,
    candidacyId: candidacy.id,
    personId: candidacy.personId,
    legalEntityId: candidacy.legalEntityId,
    kind,
    templateVersionId,
    subject,
    body,
    channel: input.channel,
    expectsReply: input.expectsReply ?? false,
    preparedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.message.prepared',
    subject: subjectOf(row!),
    changes: [{ table: recruitingMessage, id: row!.id, fields: [{ column: recruitingMessage.kind, to: kind }, { column: recruitingMessage.channel, to: input.channel }, recruitingMessage.body] }],
  });
  return row!;
}

/** Prepares a Message about a Candidacy for the recruiter to send from their own channel. */
export const prepareMessage = defineCommand('recruiting.prepareMessage', async (ctx, input: PrepareMessageInput): Promise<PreparedMessage> => {
  const candidacy = await managedCandidacy(ctx, input.candidacyId, { expectVersion: false });
  const row = await writeMessage(ctx, candidacy, input);
  const recipient = (await candidateContacts(ctx, [candidacy.personId])).get(candidacy.personId) ?? { emails: [], phones: [] };
  return { ...viewOf(row), recipient };
});

/** Records a Message as sent outside Huvela (send the version last read); the instant defaults to now and is never in the future. */
export async function writeSent(ctx: CommandContext, row: MessageRow, input: { sentAt?: Instant | null; channel?: MessageChannel | null; evidenceDocumentId?: Id | null }): Promise<MessageRow> {
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'message_already_recorded');
  const now = ctx.clock.now();
  const sentAt = input.sentAt ?? now;
  if (Instant.isAfter(sentAt, now)) throw refuse('invalid_input', 'sent_in_future', ['sentAt']);
  if (input.channel && !(MESSAGE_CHANNELS as readonly string[]).includes(input.channel)) throw refuse('invalid_input', 'channel_required', ['channel']);
  const [updated] = await ctx.tx.update(recruitingMessage).set({
    state: 'recorded_sent',
    sentAt,
    channel: input.channel ?? row.channel,
    recordedBy: actorId(ctx),
    evidenceDocumentId: input.evidenceDocumentId ?? null,
    version: row.version + 1,
  }).where(and(eq(recruitingMessage.organizationId, ctx.organization.id), eq(recruitingMessage.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.message.recorded_sent',
    subject: subjectOf(row),
    changes: [{ table: recruitingMessage, id: row.id, fields: [{ column: recruitingMessage.state, from: 'draft', to: 'recorded_sent' }, recruitingMessage.sentAt] }],
  });
  return updated!;
}

export const recordMessageSent = defineCommand('recruiting.recordMessageSent', async (ctx, input: { id: Id; sentAt?: Instant | null; channel?: MessageChannel | null; evidenceDocumentId?: Id | null }): Promise<MessageView> => {
  const [row] = await ctx.tx.select().from(recruitingMessage)
    .where(and(eq(recruitingMessage.organizationId, ctx.organization.id), eq(recruitingMessage.id, input.id))).for('update');
  if (!row) throw notFound('message');
  await managedCandidacy(ctx, row.candidacyId, { expectVersion: false });
  ctx.expectVersion(row.version);
  return viewOf(await writeSent(ctx, row, input));
});

/** Marks a closed Candidacy as one that cannot be informed (no contact works), with a reason (send the Candidacy's version). */
export async function writeCannotBeInformed(ctx: CommandContext, candidacy: CandidacyRow, reason: string | null): Promise<CandidacyRow> {
  const why = text(reason);
  if (why === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (why.length > MAX_TEXT) throw refuse('invalid_input', 'reason_too_long', ['reason']);
  if (candidacy.state !== 'closed') throw refuse('domain_rule_violated', 'candidacy_not_closed');
  if (candidacy.cannotInformReason !== null) throw refuse('domain_rule_violated', 'already_marked');
  const [updated] = await ctx.tx.update(recruitingCandidacy).set({ cannotInformReason: why, cannotInformAt: ctx.clock.now(), version: candidacy.version + 1 })
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, candidacy.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.cannot_be_informed',
    subject: { kind: candidacyKind, id: candidacy.id, personId: candidacy.personId, legalEntityId: candidacy.legalEntityId },
    changes: [{ table: recruitingCandidacy, id: candidacy.id, fields: [recruitingCandidacy.cannotInformReason] }],
  });
  return updated!;
}

export const markCannotBeInformed = defineCommand('recruiting.markCannotBeInformed', async (ctx, input: { candidacyId: Id; reason: string }): Promise<{ id: Id; version: number }> => {
  const candidacy = await managedCandidacy(ctx, input.candidacyId);
  const updated = await writeCannotBeInformed(ctx, candidacy, input.reason);
  return { id: updated.id, version: updated.version };
});

/** The Messages of Candidacies, oldest first (for the record and the export). */
export async function messageRows(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<MessageRow[]> {
  if (candidacyIds.length === 0) return [];
  return ctx.tx.select().from(recruitingMessage)
    .where(and(eq(recruitingMessage.organizationId, ctx.organization.id), inArray(recruitingMessage.candidacyId, [...candidacyIds])))
    .orderBy(asc(recruitingMessage.createdAt));
}

export const messageViews = (rows: readonly MessageRow[]): MessageView[] => rows.map(viewOf);

/** The Messages of one Candidacy, for its recruiters; `no_access` for the rest of its team. */
export const messagesOf = defineQuery('recruiting.messagesOf', async (ctx, input: { candidacyId: Id }): Promise<MessageView[]> => {
  const reached = await reachedCandidacy(ctx, input.candidacyId);
  if (reached.role !== 'recruiter') throw refuse('no_access', 'messages_recruiters_only');
  return messageViews(await messageRows(ctx, [reached.row.id]));
});

export interface NotInformedLine {
  readonly candidacyId: Id;
  readonly openingId: Id;
  readonly openingTitle: string;
  readonly number: number;
  readonly name: string | null;
  readonly closedAt: Instant | null;
}

export interface NotInformedView {
  readonly count: number;
  readonly lines: readonly NotInformedLine[];
}

/** The rejected Candidacies nobody informed, for the recruiters who reach them; one Opening's or all of theirs. */
export const notInformed = defineQuery('recruiting.notInformed', async (ctx, input: { openingId?: Id | null }): Promise<NotInformedView> => {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(RECRUITING_VIEW);
  const reached = (await reachedCandidacies(ctx, and(notInformedWhere(ctx), input.openingId ? eq(recruitingCandidacy.openingId, input.openingId) : undefined)))
    .filter(item => item.role === 'recruiter');
  const rows = reached.map(item => item.row).sort((a, b) => String(a.closedAt).localeCompare(String(b.closedAt)));
  const names = await people(ctx).displayNames(ctx, { personIds: rows.map(row => row.personId), purpose: 'everyday' });
  const titles = new Map<Id, string>();
  for (const openingId of new Set(rows.map(row => row.openingId))) titles.set(openingId, (await findOpening(ctx, openingId)).title);
  return {
    count: rows.length,
    lines: rows.map(row => ({ candidacyId: row.id, openingId: row.openingId, openingTitle: titles.get(row.openingId) ?? '', number: row.number, name: names.get(row.personId) ?? null, closedAt: row.closedAt })),
  };
});
