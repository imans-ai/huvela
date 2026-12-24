import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';
import { INTRANET_VIEW } from '../publications/kinds';
import { subjectOf } from '../publications/visibility';
import { type EventRow, eventPage, eventSubject, loadEvent, seesEvent } from './records';

function notice(name: 'event_invited' | 'event_reminder' | 'event_changed' | 'waitlist_promoted') {
  const key = `huvela.intranet.events.notifications.${name}`;
  return defineNotificationType({
    key: `intranet.${name}`, labelKey: `${key}.title`, titleKey: `${key}.title`, bodyKey: `${key}.body`,
    channels: ['in_app'], mandatory: false, sensitivity: 'normal', params: {}, capability: INTRANET_VIEW,
    link: ({ subject }) => eventPage(subject.id),
  });
}

export const invitedNotice = notice('event_invited');
export const reminderNotice = notice('event_reminder');
export const changedNotice = notice('event_changed');
export const promotedNotice = notice('waitlist_promoted');
export const eventReminder = defineWorkKind('intranet.eventReminder', z.object({ id: Id.schema, forStart: z.string(), version: z.number().int() }));

/** Text is intentionally generic; the link rechecks Publication visibility rather than carrying content. */
export async function notifyEvent(ctx: CommandContext, row: EventRow, type: ReturnType<typeof notice>, ids: readonly Id[], key: string) {
  const { publication } = await loadEvent(ctx, row.publicationId);
  const recipients: { personId: Id }[] = [];
  for (const personId of new Set(ids)) {
    if (await seesEvent(ctx, await subjectOf(ctx, personId), publication)) recipients.push({ personId });
  }
  if (recipients.length > 0) await emit(ctx, { type, recipients, subject: eventSubject(row), params: {}, key: `${row.id}:${key}` });
}
