/**
 * The Inbox's own acknowledgement source: an Inbox Acknowledgement asks a Person
 * only to see something ("seen": not an approval, not an Acceptance, no evidence of a text). An area
 * that needs nothing more than that (a goal set by a manager, a changed rule of the house) asks with
 * `requestAcknowledgement` inside its own command, after its own access check; the Person clears the
 * item from their Inbox, and the area hears `inbox.acknowledgement.seen.v1`. An area with its own
 * record of what was seen registers its own acknowledgement source instead (`sources.ts`).
 */
import { and, desc, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf } from '../access';
import { type AuditSubject, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand } from '../http';
import { Id, defineSubjectKind, subjectKinds } from '../ids';
import { defineEventType, publish } from '../outbox';
import { Instant } from '../time';
import { inboxAcknowledgement } from './schema';
import type { InboxParams, InboxSource, InboxSourceHistoryItem, InboxSourceHistoryPage, InboxSourceItem } from './sources';

export const acknowledgementKind = defineSubjectKind('inbox_acknowledgement');

/** The key of the Inbox's own acknowledgement source. */
export const ACKNOWLEDGEMENTS_SOURCE = 'inbox.acknowledgements';

/** Published when a Person said they saw an Inbox Acknowledgement. */
export const acknowledgementSeen = defineEventType('inbox.acknowledgement.seen.v1', z.object({
  acknowledgementId: Id.schema,
  key: z.string(),
  subjectKind: z.string(),
  subjectId: Id.schema,
  personId: Id.schema,
}));

const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const MAX_TITLE = 300;
const MAX_LINK = 500;

export interface RequestAcknowledgementInput {
  /** The asking module's key for this kind of notice, `<module folder>.<snake_case>`. */
  readonly key: string;
  /** What the Person is asked to see, with its anchors (as an audit subject names them). */
  readonly subject: {
    readonly kind: string;
    readonly id: Id;
    readonly legalEntityId?: Id | null;
    readonly personId?: Id | null;
    readonly relationshipId?: Id | null;
  };
  /** The Persons asked; each sees and clears their own item. */
  readonly recipients: readonly Id[];
  /** Text the asking module's user wrote, or a copy key of the asking module (with `params`). */
  readonly title?: string | null;
  readonly titleKey?: string | null;
  readonly params?: InboxParams;
  /** Where the thing to see is shown, a Huvela path. */
  readonly link?: string | null;
}

export interface RequestedAcknowledgements {
  /** The ids of the items asked for now; a Person already asked is not asked again. */
  readonly created: readonly Id[];
}

function refuse(rule: string, field: string): HuvelaError {
  const i18nKey = `huvela.inbox.errors.${rule}`;
  return new HuvelaError('invalid_input', {
    i18nKey,
    message: `inbox: ${rule}`,
    details: { rule: `inbox.${rule}`, issues: [{ path: field.split('.'), code: rule, message: i18nKey }] },
  });
}

/** An audit subject with only the anchors that are known. */
function auditSubject(subject: { kind: string; id: Id; legalEntityId: Id | null; personId: Id | null; employmentRelationshipId: Id | null }): AuditSubject {
  return {
    kind: subject.kind,
    id: subject.id,
    ...(subject.legalEntityId ? { legalEntityId: subject.legalEntityId } : {}),
    ...(subject.personId ? { personId: subject.personId } : {}),
    ...(subject.employmentRelationshipId ? { employmentRelationshipId: subject.employmentRelationshipId } : {}),
  };
}

function checked(input: RequestAcknowledgementInput) {
  if (!KEY.test(input.key)) throw refuse('acknowledgement_key_invalid', 'key');
  const title = input.title?.trim() || null;
  const titleKey = input.titleKey?.trim() || null;
  if (!title && !titleKey) throw refuse('acknowledgement_title_missing', 'title');
  if (title && title.length > MAX_TITLE) throw refuse('acknowledgement_title_too_long', 'title');
  const link = input.link?.trim() || null;
  if (link && (!link.startsWith('/huvela/') || link.length > MAX_LINK)) throw refuse('acknowledgement_link_invalid', 'link');
  if (input.recipients.length === 0) throw refuse('acknowledgement_recipients_missing', 'recipients');
  return { title, titleKey, link, kind: subjectKinds.parse(input.subject.kind) };
}

/**
 * Asks each recipient to see something, as one Inbox Acknowledgement each. Called by the asking
 * module inside its own command, which has decided who may be told; asking a Person again under the
 * same key and subject changes nothing, whether they saw the first one or not.
 */
export const requestAcknowledgement = defineCommand('inbox.requestAcknowledgement', async (ctx, input: RequestAcknowledgementInput): Promise<RequestedAcknowledgements> => {
  const { title, titleKey, link, kind } = checked(input);
  const now = ctx.clock.now();
  const recipients = [...new Set(input.recipients)];
  const created = await ctx.tx.insert(inboxAcknowledgement)
    .values(recipients.map(recipient => ({
      organizationId: ctx.organization.id,
      key: input.key,
      subjectKind: kind,
      subjectId: input.subject.id,
      legalEntityId: input.subject.legalEntityId ?? null,
      personId: input.subject.personId ?? null,
      employmentRelationshipId: input.subject.relationshipId ?? null,
      recipientPersonId: recipient,
      title,
      titleKey,
      params: { ...input.params },
      link,
      requestedAt: now,
    })))
    .onConflictDoNothing()
    .returning({ id: inboxAcknowledgement.id, recipientPersonId: inboxAcknowledgement.recipientPersonId });
  await recordAuditEvent(ctx, {
    action: 'inbox.acknowledgement.requested',
    subject: auditSubject({
      kind,
      id: input.subject.id,
      legalEntityId: input.subject.legalEntityId ?? null,
      personId: input.subject.personId ?? null,
      employmentRelationshipId: input.subject.relationshipId ?? null,
    }),
    changes: created.map(row => ({
      table: inboxAcknowledgement,
      id: row.id,
      fields: [{ column: inboxAcknowledgement.key, to: input.key }, { column: inboxAcknowledgement.recipientPersonId, to: row.recipientPersonId }],
    })),
  });
  return { created: created.map(row => row.id) };
});

/** The viewer's own items still waiting. */
function waitingFor(ctx: OperationContext, personId: Id) {
  return and(
    eq(inboxAcknowledgement.organizationId, ctx.organization.id),
    eq(inboxAcknowledgement.recipientPersonId, personId),
    isNull(inboxAcknowledgement.seenAt),
  );
}

async function pending(ctx: OperationContext): Promise<InboxSourceItem[]> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const rows = await ctx.tx.select().from(inboxAcknowledgement)
    .where(waitingFor(ctx, personId))
    .orderBy(inboxAcknowledgement.requestedAt);
  return rows.map(row => ({
    id: row.id,
    title: row.title,
    titleKey: row.titleKey,
    params: row.params,
    since: row.requestedAt,
    link: row.link,
    version: row.version,
  }));
}

async function count(ctx: OperationContext): Promise<{ total: number; overdue: number }> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { total: 0, overdue: 0 };
  const [row] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(inboxAcknowledgement)
    .where(waitingFor(ctx, personId));
  return { total: row?.count ?? 0, overdue: 0 };
}

/** Records that the viewer saw one of their own waiting items; `false` when it is not one. */
async function acknowledge(ctx: CommandContext, item: { readonly id: string }): Promise<boolean> {
  const actor = ctx.actor;
  const parsed = Id.schema.safeParse(item.id);
  if (!parsed.success || actor.kind !== 'user') return false;
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return false;
  const [row] = await ctx.tx.select().from(inboxAcknowledgement)
    .where(and(waitingFor(ctx, personId), eq(inboxAcknowledgement.id, parsed.data)))
    .for('update');
  if (!row) return false;
  const seenAt = ctx.clock.now();
  await ctx.tx.update(inboxAcknowledgement)
    .set({ seenAt, seenBy: actor.userId, version: sql`${inboxAcknowledgement.version} + 1` })
    .where(eq(inboxAcknowledgement.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'inbox.acknowledgement.seen',
    subject: auditSubject({ kind: acknowledgementKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.recipientPersonId, employmentRelationshipId: null }),
    changes: [{ table: inboxAcknowledgement, id: row.id, fields: [{ column: inboxAcknowledgement.seenAt, from: null, to: seenAt }] }],
  });
  await publish(ctx, acknowledgementSeen, {
    subject: { kind: acknowledgementKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { acknowledgementId: row.id, key: row.key, subjectKind: row.subjectKind, subjectId: row.subjectId, personId: row.recipientPersonId },
  });
  return true;
}

/** What the viewer saw, newest first, every item at the last instant included. */
async function history(ctx: OperationContext, page: InboxSourceHistoryPage): Promise<InboxSourceHistoryItem[]> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const mine = and(eq(inboxAcknowledgement.organizationId, ctx.organization.id), eq(inboxAcknowledgement.recipientPersonId, personId), isNotNull(inboxAcknowledgement.seenAt));
  const rows = await ctx.tx.select().from(inboxAcknowledgement)
    .where(and(mine, page.before ? lte(inboxAcknowledgement.seenAt, Instant.parse(page.before)) : undefined))
    .orderBy(desc(inboxAcknowledgement.seenAt), desc(inboxAcknowledgement.id))
    .limit(Math.max(1, page.limit));
  const last = rows[rows.length - 1]?.seenAt;
  const ties = last && rows.length >= page.limit ? await ctx.tx.select().from(inboxAcknowledgement).where(and(mine, eq(inboxAcknowledgement.seenAt, last))) : [];
  const byId = new Map([...rows, ...ties].map(row => [row.id, row]));
  return [...byId.values()].flatMap(row => (row.seenAt
    ? [{ id: row.id, title: row.title, titleKey: row.titleKey, params: row.params, decidedAt: row.seenAt, outcome: 'seen' as const, link: row.link }]
    : []));
}

/** The Inbox's own acknowledgement source, registered by `registerInbox`. */
export const acknowledgementSource: InboxSource = {
  key: ACKNOWLEDGEMENTS_SOURCE,
  kind: 'acknowledgement',
  pending,
  count,
  acknowledge,
  history,
};
