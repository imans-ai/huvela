/**
 * What the closing tells people: my Time Sheet was reopened (mandatory). That a statement is
 * available is the documents kernel's Acceptance request, which notifies the worker and is an Inbox
 * item; a second notification would repeat it.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { MY_STATEMENT_PAGE } from './kinds';

export const sheetReopenedType = defineNotificationType({
  key: 'worktime.sheet_reopened',
  labelKey: 'huvela.worktime.closing.notifications.sheet_reopened.label',
  titleKey: 'huvela.worktime.closing.notifications.sheet_reopened.title',
  bodyKey: 'huvela.worktime.closing.notifications.sheet_reopened.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { fromOn: null, toOn: null },
  link: ({ subject }) => `${MY_STATEMENT_PAGE}/${subject.id}`,
});
