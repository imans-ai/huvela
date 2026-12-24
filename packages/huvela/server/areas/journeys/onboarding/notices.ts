/**
 * The Notifications of onboarding, emitted inside the command or the due work that causes them.
 * Parameters are dates only, never a note.
 *
 * - `journeys.brief_released`: to the newcomer, their First-day Brief is ready.
 * - `journeys.trial_review_due`: to the manager, a report's Trial Review is open and waits for a
 *   recommendation.
 * - `journeys.trial_review_escalated`: to HR over the relationship, nothing was decided three days
 *   before the trial term ends.
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { TRIAL_REVIEWS_PAGE } from './kinds';

const copy = (name: string) => ({
  labelKey: `huvela.journeys.onboarding.notifications.${name}.label`,
  descriptionKey: `huvela.journeys.onboarding.notifications.${name}.description`,
  titleKey: `huvela.journeys.onboarding.notifications.${name}.title`,
  bodyKey: `huvela.journeys.onboarding.notifications.${name}.body`,
});

export const briefReleasedType = defineNotificationType<'startOn'>({
  key: 'journeys.brief_released',
  ...copy('brief_released'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { startOn: null },
  link: () => '/huvela/me/journey',
});

export const trialReviewDueType = defineNotificationType<'termEndOn'>({
  key: 'journeys.trial_review_due',
  ...copy('trial_review_due'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { termEndOn: null },
  link: () => '/huvela/team/journeys',
});

export const trialReviewEscalatedType = defineNotificationType<'termEndOn'>({
  key: 'journeys.trial_review_escalated',
  ...copy('trial_review_escalated'),
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  params: { termEndOn: null },
  capability: 'huvela.journeys.view',
  link: () => TRIAL_REVIEWS_PAGE,
});

export const onboardingNotificationTypes = [briefReleasedType, trialReviewDueType, trialReviewEscalatedType] as const;
