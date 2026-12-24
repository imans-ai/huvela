/**
 * The Notification of offboarding, emitted inside the command that causes it:
 * `journeys.offboarding_need_to_know`, to a person added to a case's Need-to-know List. It names
 * nobody and carries no parameter ("a confidential employment case"): the member opens the case to
 * read whom it is about, and nobody outside the list is told anything. The manager of a leaving
 * report is told by the people area when the termination is applied, at the Communication.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { OFFBOARDING_PAGE } from './kinds';

export const needToKnowType = defineNotificationType<never>({
  key: 'journeys.offboarding_need_to_know',
  labelKey: 'huvela.journeys.offboarding.notifications.need_to_know.label',
  descriptionKey: 'huvela.journeys.offboarding.notifications.need_to_know.description',
  titleKey: 'huvela.journeys.offboarding.notifications.need_to_know.title',
  bodyKey: 'huvela.journeys.offboarding.notifications.need_to_know.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: {},
  link: () => OFFBOARDING_PAGE,
});

export const offboardingNotificationTypes = [needToKnowType] as const;
