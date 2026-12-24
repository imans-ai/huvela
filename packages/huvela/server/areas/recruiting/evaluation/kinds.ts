/**
 * What the evaluation group declares: the subject kinds of its records (an evaluation round is the
 * About Subject of the scorecards' admissions, ADR 0074), its notification types, and the pages
 * they link to.
 */
import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';

export const interviewKitKind = defineSubjectKind('recruiting_interview_kit');
export const interviewKind = defineSubjectKind('recruiting_interview');
export const evaluationRoundKind = defineSubjectKind('recruiting_evaluation_round');
export const scorecardKind = defineSubjectKind('recruiting_scorecard');
export const decisionKind = defineSubjectKind('recruiting_decision');

/** The Questionnaire key prefix of Interview Kits (`<module>.<name>`). */
export const KIT_KEY_PREFIX = 'recruiting.kit_';

export const MY_INTERVIEWS_PAGE = '/huvela/me/interviews';
export const SCORECARD_PAGE = '/huvela/me/interviews/scorecards';

const CATEGORY = 'huvela.recruiting.evaluation.notifications.category';
const common = { channels: ['in_app'], mandatory: false, sensitivity: 'normal', categoryKey: CATEGORY } as const;

/** No candidate's name travels in a notification: the Opening's title, the stage and the time only. */
export const interviewScheduledType = defineNotificationType({
  ...common,
  key: 'recruiting.interview_scheduled',
  labelKey: 'huvela.recruiting.evaluation.notifications.scheduled.label',
  titleKey: 'huvela.recruiting.evaluation.notifications.scheduled.title',
  bodyKey: 'huvela.recruiting.evaluation.notifications.scheduled.body',
  params: { opening: null, startsAt: null },
  link: () => MY_INTERVIEWS_PAGE,
});

export const interviewChangedType = defineNotificationType({
  ...common,
  key: 'recruiting.interview_changed',
  labelKey: 'huvela.recruiting.evaluation.notifications.changed.label',
  titleKey: 'huvela.recruiting.evaluation.notifications.changed.title',
  bodyKey: 'huvela.recruiting.evaluation.notifications.changed.body',
  params: { opening: null, startsAt: null },
  link: () => MY_INTERVIEWS_PAGE,
});

export const interviewCancelledType = defineNotificationType({
  ...common,
  key: 'recruiting.interview_cancelled',
  labelKey: 'huvela.recruiting.evaluation.notifications.cancelled.label',
  titleKey: 'huvela.recruiting.evaluation.notifications.cancelled.title',
  bodyKey: 'huvela.recruiting.evaluation.notifications.cancelled.body',
  params: { opening: null, startsAt: null },
  link: () => MY_INTERVIEWS_PAGE,
});

export const interviewReminder = defineWorkKind('recruiting.interviewReminder', z.object({ id: Id.schema, sequence: z.number().int().nonnegative() }));

export const interviewReminderType = defineNotificationType({
  ...common,
  key: 'recruiting.interview_reminder',
  labelKey: 'huvela.recruiting.evaluation.notifications.reminder.label',
  titleKey: 'huvela.recruiting.evaluation.notifications.reminder.title',
  bodyKey: 'huvela.recruiting.evaluation.notifications.reminder.body',
  params: { opening: null, startsAt: null },
  link: () => MY_INTERVIEWS_PAGE,
});

export const scorecardRequestedType = defineNotificationType({
  ...common,
  key: 'recruiting.scorecard_requested',
  labelKey: 'huvela.recruiting.evaluation.notifications.requested.label',
  titleKey: 'huvela.recruiting.evaluation.notifications.requested.title',
  bodyKey: 'huvela.recruiting.evaluation.notifications.requested.body',
  params: { opening: null, dueOn: null },
  link: ({ subject }) => `${SCORECARD_PAGE}/${subject.id}`,
});

export const NOTIFICATION_TYPES = [interviewScheduledType, interviewChangedType, interviewCancelledType, interviewReminderType, scorecardRequestedType] as const;
