/**
 * What the worker is told: a treatment by someone else applied to their day (mandatory), the
 * decision on their own request, and the answer to their Contest (mandatory). No parameter carries
 * a value of the record: only the day.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { MY_REQUESTS_PAGE } from './kinds';

export const treatmentByOtherType = defineNotificationType({
  key: 'worktime.treatment_by_other',
  labelKey: 'huvela.worktime.treatment.notifications.by_other.label',
  titleKey: 'huvela.worktime.treatment.notifications.by_other.title',
  bodyKey: 'huvela.worktime.treatment.notifications.by_other.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { dayOn: null },
  link: () => MY_REQUESTS_PAGE,
});

export const treatmentDecidedType = defineNotificationType({
  key: 'worktime.treatment_decided',
  labelKey: 'huvela.worktime.treatment.notifications.decided.label',
  titleKey: 'huvela.worktime.treatment.notifications.decided.title',
  bodyKey: 'huvela.worktime.treatment.notifications.decided.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { dayOn: null },
  link: () => MY_REQUESTS_PAGE,
});

export const contestAnsweredType = defineNotificationType({
  key: 'worktime.contest_answered',
  labelKey: 'huvela.worktime.treatment.notifications.contest_answered.label',
  titleKey: 'huvela.worktime.treatment.notifications.contest_answered.title',
  bodyKey: 'huvela.worktime.treatment.notifications.contest_answered.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: () => MY_REQUESTS_PAGE,
});
