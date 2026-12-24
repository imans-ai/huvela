/**
 * What the `updates` group of the `goals` area declares: the subject kind of a Goal Update, its
 * notification types, its due work and its Inbox Acknowledgement key. Registered by the group's
 * composition file.
 *
 * - `goals.updates_due` (optional, on by default): one per person and slot, counts only, never a
 *   goal's title or figures.
 * - `goals.update_recorded_for_you` (optional, on by default): to the owner when a manager or a Goals
 *   Steward recorded an update for them.
 * - Due work `goals.updateSlot` (person, slot start; across cycles): the reminder of one slot.
 * - Inbox Acknowledgement `goals.handover_note`: the owner and the new manager are asked to see the
 *   hand-over note a previous manager left.
 */
import { z } from 'zod';
import { HuvelaError } from '../../../kernel/errors';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';
import { GOALS_USE } from '../cycles/kinds';

export const goalUpdateKind = defineSubjectKind('goal_update');

/** The page where a person posts their updates. */
export const MY_GOALS_PAGE = '/huvela/me/goals';
/** The shared detail of a goal. */
export const goalPage = (goalId: Id): string => `/huvela/goals/${goalId}`;

/** How many days a previous manager may leave a hand-over note after the change. */
export const HANDOVER_DAYS = 30;

const copy = (name: string) => ({
  labelKey: `huvela.goals.updates.notifications.${name}.label`,
  titleKey: `huvela.goals.updates.notifications.${name}.title`,
  bodyKey: `huvela.goals.updates.notifications.${name}.body`,
  descriptionKey: `huvela.goals.updates.notifications.${name}.description`,
});

export const updatesDueType = defineNotificationType({
  key: 'goals.updates_due',
  ...copy('updates_due'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { count: null },
  capability: GOALS_USE,
  link: () => MY_GOALS_PAGE,
});

export const recordedForYouType = defineNotificationType({
  key: 'goals.update_recorded_for_you',
  ...copy('update_recorded_for_you'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { dateOn: null },
  capability: GOALS_USE,
  link: ({ subject }) => goalPage(subject.id),
});

/** The reminder of one slot: everything the person owes in it, in every cycle. */
export const updateSlotWork = defineWorkKind('goals.updateSlot', z.object({ personId: Id.schema, slotStart: LocalDate.schema }));

/** The Inbox Acknowledgement of a hand-over note. */
export const HANDOVER_ACKNOWLEDGEMENT = 'goals.handover_note';

export function updateNotFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'goal_update' }, message: 'goals: no goal_update' });
}
