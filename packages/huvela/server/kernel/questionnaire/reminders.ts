/**
 * Reminders: the engine sends the opening area's notification to every admission of an
 * open collection that is not answered yet, and returns only how many it reached. The area never
 * learns who has not answered a survey; a rater group's area may also read each admission's status
 * (`admissionStatus`).
 *
 * The engine sits below the notifications kernel, so it hands the reminder to a sender the
 * composition root registers (`registerReminderSender`), which emits it as a Notification.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand } from '../http';
import type { Id, SubjectKind } from '../ids';
import { findCollection } from './collections';
import { collectionKind } from './kinds';
import { participation } from './schema';

/** The notification an area reminds with: a type it registered, its parameters, and a key for this round of reminders. */
export interface Reminder {
  /** A notification type the area registered with the notifications kernel. */
  readonly type: { readonly key: string };
  readonly params?: Readonly<Record<string, string | number>>;
  /** The same key never reminds the same person twice. */
  readonly key?: string;
}

/** One round of reminders, as the engine hands it to the sender. */
export interface ReminderDelivery {
  readonly notification: Reminder;
  /** The Host User an admission names, else its Person. */
  readonly recipients: readonly ({ readonly userId: string } | { readonly personId: Id })[];
  readonly subject: { readonly kind: SubjectKind; readonly id: Id };
}

export type ReminderSender = (ctx: CommandContext, delivery: ReminderDelivery) => Promise<void>;

let sender: ReminderSender | null = null;

/** Registers who delivers the engine's reminders; called once from the composition root. */
export function registerReminderSender(next: ReminderSender): void {
  sender = next;
}

/**
 * Sends `notification` to each Respondent of an open collection whose admission is not answered
 * (not withdrawn), through the Host User the admission names, else its Person. Returns how many
 * admissions were reminded; never who.
 */
export const notifyUnanswered = defineCommand('questionnaire.notifyUnanswered', async (ctx, input: {
  collectionId: Id;
  notification: Reminder;
}): Promise<{ readonly reminded: number }> => {
  const target = await findCollection(ctx, input.collectionId, { lock: 'share' });
  if (target.state !== 'open') {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.questionnaire.errors.collection_closed', message: 'The collection is closed' });
  }
  if (sender === null) throw new HuvelaError('unsupported', { message: 'questionnaire: no reminder sender is registered' });
  const waiting = await ctx.tx.select({ hostUserId: participation.hostUserId, personId: participation.personId }).from(participation)
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.collectionId, target.id), eq(participation.state, 'admitted')));
  const recipients = waiting.flatMap((row): ReminderDelivery['recipients'][number][] => {
    if (row.hostUserId !== null) return [{ userId: row.hostUserId }];
    return row.personId !== null ? [{ personId: row.personId }] : [];
  });
  if (recipients.length > 0) await sender(ctx, { notification: input.notification, recipients, subject: { kind: collectionKind, id: target.id } });
  await recordAuditEvent(ctx, { action: 'questionnaire.collection.reminded', subject: { kind: collectionKind, id: target.id } });
  return { reminded: recipients.length };
});
