/**
 * The group's notifications. They are neutral: they carry the Protocol Number only, never the body,
 * an answer or (for a restricted request, and so for every request, to keep one rule) the Service's
 * name. A Service Request's notifications go to the requester only, as the requester lens decides;
 * nothing is sent to a person with no Host User (the Reply waits in To tell).
 *
 * - `services.reply_posted` (mandatory): an agent posted a Reply.
 * - `services.waiting_for_you` (mandatory): an agent asked the requester for something.
 * - `services.request_resolved` (mandatory): the request was resolved.
 * - `services.request_received` (optional): the request was received, as a confirmation.
 */
import type { CommandContext } from '../../../kernel/http';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { REQUESTS_KEY, myRequestPage, requestKind } from './kinds';
import type { RequestRow } from './schema';

const copy = (name: string) => ({
  labelKey: `${REQUESTS_KEY}.notifications.${name}.label`,
  titleKey: `${REQUESTS_KEY}.notifications.${name}.title`,
  bodyKey: `${REQUESTS_KEY}.notifications.${name}.body`,
  descriptionKey: `${REQUESTS_KEY}.notifications.${name}.description`,
  categoryKey: `${REQUESTS_KEY}.notifications.category`,
});

const common = {
  channels: ['in_app', 'email'] as const,
  sensitivity: 'normal' as const,
  params: { protocol: null },
  link: ({ subject }: { subject: { id: string } }) => myRequestPage(subject.id),
};

export const replyPostedType = defineNotificationType({ key: 'services.reply_posted', ...copy('reply_posted'), ...common, mandatory: true });
export const waitingForYouType = defineNotificationType({ key: 'services.waiting_for_you', ...copy('waiting_for_you'), ...common, mandatory: true });
export const requestResolvedType = defineNotificationType({ key: 'services.request_resolved', ...copy('request_resolved'), ...common, mandatory: true });
export const requestReceivedType = defineNotificationType({ key: 'services.request_received', ...copy('request_received'), ...common, mandatory: false });

export const REQUEST_NOTIFICATION_TYPES = [replyPostedType, waitingForYouType, requestResolvedType, requestReceivedType] as const;

type Notice = 'reply_posted' | 'waiting_for_you' | 'request_resolved' | 'request_received';

const TYPES = {
  reply_posted: replyPostedType,
  waiting_for_you: waitingForYouType,
  request_resolved: requestResolvedType,
  request_received: requestReceivedType,
} as const;

/** Tells the requester, once per event (`key`). */
export async function notifyRequester(ctx: CommandContext, row: RequestRow, notice: Notice, key: string): Promise<void> {
  await emit(ctx, {
    type: TYPES[notice],
    recipients: [{ personId: row.requesterPersonId }],
    subject: { kind: requestKind, id: row.id },
    params: { protocol: row.protocol },
    key: `services:${notice}:${row.id}:${key}`,
  });
}
