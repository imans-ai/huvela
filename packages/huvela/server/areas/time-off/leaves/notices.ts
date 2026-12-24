/**
 * What the person is told about their leave: one neutral notification, "An update on your time
 * off", when a certificate they sent is reviewed or a decision about their leave is recorded. It
 * never names a type, a reason or a diagnosis, on any channel, and links to their own time-off
 * page.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { MY_TIME_OFF_PAGE } from './kinds';

export const leaveUpdateType = defineNotificationType({
  key: 'time-off.leave_update',
  labelKey: 'huvela.time_off.leaves.notifications.update.label',
  titleKey: 'huvela.time_off.leaves.notifications.update.title',
  bodyKey: 'huvela.time_off.leaves.notifications.update.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => MY_TIME_OFF_PAGE,
});
