/**
 * The notifications of the `statements` group, registered from its composition file. To the worker:
 * a statement was published (mandatory and generic: never an amount, a figure or a period on the
 * notice), a question was answered (the answer is read on the statement, never in the
 * notification). A notification never satisfies a duty to deliver the document.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { myStatementPage } from './kinds';

export const statementPublishedType = defineNotificationType({
  key: 'payroll.statement_published',
  labelKey: 'huvela.payroll.statements.notifications.published.label',
  titleKey: 'huvela.payroll.statements.notifications.published.title',
  bodyKey: 'huvela.payroll.statements.notifications.published.body',
  categoryKey: 'huvela.payroll.statements.notifications.category',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: ({ subject }) => myStatementPage(subject.id),
});

export const questionAnsweredType = defineNotificationType({
  key: 'payroll.question_answered',
  labelKey: 'huvela.payroll.statements.notifications.answered.label',
  titleKey: 'huvela.payroll.statements.notifications.answered.title',
  bodyKey: 'huvela.payroll.statements.notifications.answered.body',
  categoryKey: 'huvela.payroll.statements.notifications.category',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  /** Its subject is the statement the question is about. */
  link: ({ subject }) => myStatementPage(subject.id),
});
