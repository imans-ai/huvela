import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerItemClock } from '../../../kernel/privacy';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { reconcileEventPerson, reconcileWork, sendEventReminder } from './maintenance';
import { eventResponseClock, eventResponseKind } from './privacy';
import { changedNotice, eventReminder, invitedNotice, promotedNotice, reminderNotice } from './signals';

export function registerEventWork() {
  subjectKinds.register(eventResponseKind, 'intranet');
  registerItemClock(eventResponseClock);
  for (const type of [invitedNotice, reminderNotice, changedNotice, promotedNotice]) registerNotificationType(type);
  registerWorkHandler(eventReminder, (ctx, { payload }) => sendEventReminder(ctx, payload));
  registerWorkHandler(reconcileWork, (ctx, { payload }) => reconcileEventPerson(ctx, payload.personId));
}
