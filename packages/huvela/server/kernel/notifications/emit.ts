/**
 * Emitting a Notification: `emit(ctx, { type, recipients, subject, params })`, inside the caller's
 * command, in its transaction. One row per recipient; nothing is written if the caller's
 * transaction rolls back.
 *
 * Hidden here: resolving a recipient Person to the Host User linked to them (for their
 * preferences), the channel selection from the type's defaults, the Organization's setting and the
 * personal preference, the parameters checked against what the type declares, the duplicate check
 * of an emitter that runs twice, batching (a type's `batchKey`: one unread row per key and
 * recipient, with a count), the Contact Window's decision recorded for the external channels (an
 * `urgent` type breaks it), and external delivery queued through the outbox.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { linkedUserOf } from '../access';
import { HuvelaError } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import { Id, type SubjectKind, subjectKinds } from '../ids';
import { publish } from '../outbox';
import { Instant } from '../time';
import { decideContact } from './contact-window';
import { type Channel, type OrganizationSetting, type PersonalPreference, channelsFor, isExternalChannel } from './domain/channels';
import { notificationEmitted } from './events';
import { notificationKind } from './kinds';
import { type NotificationType, notificationType } from './ports';
import { type ParamValue, notification, notificationBatchEvent, notificationDelivery, notificationPreference, notificationSetting } from './schema';

/** Whom a Notification is for: a Person (it follows their link to a Host User) or a Host User. */
export type Recipient = { readonly personId: Id } | { readonly userId: string };

/** The record a Notification is about, with the anchors that let access be checked again on read. */
export interface NotificationSubject {
  readonly kind: SubjectKind | string;
  readonly id: Id;
  /** The Person the subject is about, when it is about one. */
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
}

export interface EmitInput<P extends string = string> {
  readonly type: NotificationType<P>;
  readonly recipients: readonly Recipient[];
  readonly subject: NotificationSubject;
  /** Exactly the parameters the type declares. */
  readonly params?: Readonly<Record<P, ParamValue>>;
  /** The emitter's key for this occurrence (an outbox event's id): emitting it again notifies nobody twice. */
  readonly key?: string;
  /** Alternate type keys for the same occurrence, when a recipient can be reached by different routes. */
  readonly dedupeWith?: readonly string[];
  /** When it happened, if not now. */
  readonly occurredAt?: Instant;
}

export interface EmitResult {
  /** The rows written or, for a batched type, counted into, one per recipient who gets it on some channel. */
  readonly ids: readonly Id[];
}

const LONGEST_TEXT = 200;
const LONGEST_KEY = 200;

function assertInCommand(ctx: OperationContext): asserts ctx is CommandContext {
  if (typeof (ctx as Partial<CommandContext>).expectVersion !== 'function') {
    throw new TypeError('A notification is emitted inside a command, in its transaction');
  }
}

function invalid(rule: string, params: Record<string, string>): HuvelaError {
  return new HuvelaError('invalid_input', { message: `notifications: ${rule} ${JSON.stringify(params)}`, details: { rule: `notifications.${rule}`, ...params } });
}

/** The parameters as stored: exactly the declared names, short texts or finite numbers. */
function checkParams(type: NotificationType, given: Readonly<Record<string, ParamValue>> | undefined): Record<string, ParamValue> {
  const declared = Object.keys(type.params ?? {});
  const params: Record<string, ParamValue> = {};
  for (const name of Object.keys(given ?? {})) {
    if (!declared.includes(name)) throw invalid('unknown_param', { type: type.key, param: name });
  }
  for (const name of declared) {
    const value = given?.[name];
    if (typeof value === 'number' && Number.isFinite(value)) params[name] = value;
    else if (typeof value === 'string' && value.trim() !== '' && value.length <= LONGEST_TEXT) params[name] = value.trim();
    else throw invalid('param_value', { type: type.key, param: name });
  }
  return params;
}

/** A batched type's key for these parameters. */
function batchKeyOf(type: NotificationType, params: Readonly<Record<string, ParamValue>>): string | null {
  if (!type.batchKey) return null;
  const key = type.batchKey(params).trim();
  if (key === '' || key.length > LONGEST_KEY) throw invalid('batch_key', { type: type.key });
  return key;
}

interface Resolved {
  readonly key: string;
  readonly personId: Id | null;
  readonly userId: string | null;
  /** Whose preferences apply: the user, or the user linked to the Person now. */
  readonly preferencesOf: string | null;
}

async function resolve(ctx: OperationContext, recipients: readonly Recipient[]): Promise<Resolved[]> {
  const seen = new Map<string, Resolved>();
  for (const recipient of recipients) {
    if ('personId' in recipient) {
      const personId = Id.parse(recipient.personId);
      const key = `person:${personId}`;
      if (!seen.has(key)) seen.set(key, { key, personId, userId: null, preferencesOf: await linkedUserOf(ctx, personId) });
    }
    else {
      const userId = recipient.userId.trim();
      if (userId === '') throw invalid('recipient', {});
      const key = `user:${userId}`;
      if (!seen.has(key)) seen.set(key, { key, personId: null, userId, preferencesOf: userId });
    }
  }
  return [...seen.values()];
}

/** The Organization's setting for a type, or `null` while the defaults apply. */
export async function settingOf(ctx: OperationContext, typeKey: string): Promise<OrganizationSetting | null> {
  const [row] = await ctx.tx.select({ enabled: notificationSetting.enabled, channels: notificationSetting.channels }).from(notificationSetting)
    .where(and(eq(notificationSetting.organizationId, ctx.organization.id), eq(notificationSetting.type, typeKey)));
  return row ?? null;
}

async function preferencesOf(ctx: OperationContext, typeKey: string, userIds: readonly string[]): Promise<Map<string, PersonalPreference>> {
  if (userIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ userId: notificationPreference.hostUserId, muted: notificationPreference.muted }).from(notificationPreference)
    .where(and(
      eq(notificationPreference.organizationId, ctx.organization.id),
      eq(notificationPreference.type, typeKey),
      inArray(notificationPreference.hostUserId, [...new Set(userIds)]),
    ));
  return new Map(rows.map(row => [row.userId, { muted: row.muted }]));
}

/**
 * Emits a Notification of a registered type to its recipients, in the caller's transaction.
 * Recipients who get it on no channel (an optional type switched off or muted) get no row. A
 * repeated `key` notifies nobody twice. Parameters other than the declared ones, or a missing or
 * malformed one, are refused (`invalid_input`). External channels are delivered after the commit.
 */
export async function emit<P extends string>(ctx: CommandContext, input: EmitInput<P>): Promise<EmitResult> {
  assertInCommand(ctx);
  const type = notificationType(input.type.key);
  if (!type) throw new TypeError(`Notification type ${input.type.key} is not registered`);
  const params = checkParams(type, input.params as Readonly<Record<string, ParamValue>> | undefined);
  const subjectKind = subjectKinds.parse(input.subject.kind);
  const key = input.key?.trim() || null;
  if (key !== null && key.length > LONGEST_KEY) throw invalid('key', {});
  const recipients = await resolve(ctx, input.recipients);
  if (recipients.length === 0) return { ids: [] };

  const setting = await settingOf(ctx, type.key);
  const preferences = await preferencesOf(ctx, type.key, recipients.flatMap(item => (item.preferencesOf ? [item.preferencesOf] : [])));
  const occurredAt = input.occurredAt === undefined ? ctx.clock.now() : Instant.parse(input.occurredAt);
  const ids: Id[] = [];

  const batchKey = batchKeyOf(type, params);

  for (const recipient of recipients) {
    if (key !== null && input.dedupeWith?.length) {
      const [earlier] = await ctx.tx.select({ id: notification.id }).from(notification).where(and(
        eq(notification.organizationId, ctx.organization.id),
        inArray(notification.type, [...input.dedupeWith]),
        eq(notification.dedupeKey, key),
        eq(notification.recipientKey, recipient.key),
      )).limit(1);
      if (earlier) continue;
    }
    const channels: Channel[] = channelsFor(type, setting, recipient.preferencesOf ? preferences.get(recipient.preferencesOf) ?? null : null);
    if (channels.length === 0) continue;
    if (batchKey !== null) {
      const counted = await countIntoBatch(ctx, { type, recipient, batchKey, key, params, occurredAt, inApp: channels.includes('in_app') });
      if (counted === 'already_counted') continue;
      if (counted !== null) {
        ids.push(counted);
        continue;
      }
    }
    const external = channels.filter(isExternalChannel);
    const contact = external.length === 0
      ? { contact: null, contactFrom: null }
      : await decideContact(ctx, { personId: recipient.personId, at: occurredAt, urgent: type.urgent === true });
    const [row] = await ctx.tx.insert(notification).values({
      organizationId: ctx.organization.id,
      type: type.key,
      recipientKey: recipient.key,
      recipientPersonId: recipient.personId,
      recipientUserId: recipient.userId,
      subjectKind,
      subjectId: Id.parse(input.subject.id),
      personId: input.subject.personId ?? null,
      employmentRelationshipId: input.subject.relationshipId ?? null,
      legalEntityId: input.subject.legalEntityId ?? null,
      params,
      inApp: channels.includes('in_app'),
      dedupeKey: batchKey === null ? key : null,
      occurredAt,
      batchKey,
      ...contact,
    }).onConflictDoNothing().returning({ id: notification.id });
    if (!row) continue; // already notified for this key
    ids.push(row.id);
    if (external.length === 0) continue;
    await ctx.tx.insert(notificationDelivery).values(external.map(channel => ({
      organizationId: ctx.organization.id, notificationId: row.id, channel, state: 'pending' as const,
    })));
    await publish(ctx, notificationEmitted, { subject: { kind: notificationKind, id: row.id }, data: { notificationId: row.id }, occurredAt });
  }
  return { ids };
}

/**
 * Counts an event of a batched type into the recipient's unread row of its key: the count goes up,
 * the parameters and the moment become the latest event's. An emitter key already counted counts
 * nothing. `null` when there is no unread row yet (the caller writes one); the row's external
 * channels were decided when it was written, and a counted event sends nothing more.
 */
async function countIntoBatch(ctx: CommandContext, input: {
  type: NotificationType;
  recipient: Resolved;
  batchKey: string;
  key: string | null;
  params: Readonly<Record<string, ParamValue>>;
  occurredAt: Instant;
  inApp: boolean;
}): Promise<Id | 'already_counted' | null> {
  if (input.key !== null) {
    const [counted] = await ctx.tx.insert(notificationBatchEvent)
      .values({ organizationId: ctx.organization.id, type: input.type.key, recipientKey: input.recipient.key, eventKey: input.key })
      .onConflictDoNothing()
      .returning({ id: notificationBatchEvent.id });
    if (!counted) return 'already_counted';
  }
  const [open] = await ctx.tx.select({ id: notification.id, occurredAt: notification.occurredAt }).from(notification)
    .where(and(
      eq(notification.organizationId, ctx.organization.id),
      eq(notification.type, input.type.key),
      eq(notification.recipientKey, input.recipient.key),
      eq(notification.batchKey, input.batchKey),
      isNull(notification.readAt),
    ))
    .for('update');
  if (!open) return null;
  const latest = Instant.isAfter(input.occurredAt, open.occurredAt);
  await ctx.tx.update(notification)
    .set({
      batchCount: sql`${notification.batchCount} + 1`,
      ...(latest ? { params: input.params, occurredAt: input.occurredAt } : {}),
      ...(input.inApp ? { inApp: true } : {}),
    })
    .where(eq(notification.id, open.id));
  return open.id;
}
