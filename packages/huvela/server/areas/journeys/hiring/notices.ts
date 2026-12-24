/**
 * The Notification of hiring, emitted inside the command that causes it:
 * `journeys.hiring_section_returned`, to the hire, a section came back. Its only parameter is the
 * first day, never a section's values or the reason for the return (the hire reads it on My
 * hiring). HR finds what waits for it in the Hiring Cases list.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { MY_HIRING_PAGE } from './kinds';

export const sectionReturnedType = defineNotificationType<'startOn'>({
  key: 'journeys.hiring_section_returned',
  labelKey: 'huvela.journeys.hiring.notifications.section_returned.label',
  descriptionKey: 'huvela.journeys.hiring.notifications.section_returned.description',
  titleKey: 'huvela.journeys.hiring.notifications.section_returned.title',
  bodyKey: 'huvela.journeys.hiring.notifications.section_returned.body',
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { startOn: null },
  link: () => MY_HIRING_PAGE,
});

export const hiringNotificationTypes = [sectionReturnedType] as const;
