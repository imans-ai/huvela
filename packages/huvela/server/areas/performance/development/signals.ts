/**
 * What the `development` group tells people and schedules. There is no outbox event for plans.
 *
 * - `performance.development_plan_to_accept` (mandatory): to the Person, when their manager drafts a
 *   plan for them; the Inbox item stays until they accept it.
 * - `performance.development_plan_started` (optional): to the manager today, when the Person starts
 *   their own plan or accepts the manager's.
 * - Due work `performance.developmentPlacementCheck`: on the day a relationship starts or the day
 *   after one ends, the Person's live plans move to a relationship in force, or are cancelled
 *   (`relationship_ended`) when none is left (the plan travels with the Person).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';
import { MY_PLAN_PAGE, TEAM_GROWTH_PAGE } from './common';

const CATEGORY = 'huvela.performance.development.notifications.category';

export const toAcceptType = defineNotificationType({
  key: 'performance.development_plan_to_accept',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  categoryKey: CATEGORY,
  labelKey: 'huvela.performance.development.notifications.to_accept.label',
  titleKey: 'huvela.performance.development.notifications.to_accept.title',
  bodyKey: 'huvela.performance.development.notifications.to_accept.body',
  params: { manager: 'directory' },
  link: () => MY_PLAN_PAGE,
});

export const startedType = defineNotificationType({
  key: 'performance.development_plan_started',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  categoryKey: CATEGORY,
  labelKey: 'huvela.performance.development.notifications.started.label',
  titleKey: 'huvela.performance.development.notifications.started.title',
  bodyKey: 'huvela.performance.development.notifications.started.body',
  params: { person: 'directory' },
  link: () => TEAM_GROWTH_PAGE,
});

export const NOTIFICATION_TYPES = [toAcceptType, startedType] as const;

/** A relationship of the Person started or ended: their live plans follow the relationships in force. */
export const placementCheck = defineWorkKind('performance.developmentPlacementCheck', z.object({ personId: Id.schema }));
