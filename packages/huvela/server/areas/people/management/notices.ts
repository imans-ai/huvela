/**
 * The Notifications of the group, all to a manager, emitted inside the command or reaction that
 * causes them:
 *
 * - `people.report_incoming` / `people.report_leaving`: someone starts or stops reporting to you on a
 *   date (today or later; a change recorded for the past notifies nobody);
 * - `people.acting_started` / `people.acting_ending`: an acting appointment of yours starts, or its
 *   last day comes near (from due work).
 *
 * The subject is the report's relationship (or the appointment) without a Person anchor, and no
 * type carries a capability: an incoming report is outside the manager's population until its first
 * day and a leaving one after its last, and the notice must still read. The only personal parameter
 * is the report's everyday name (`directory`).
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import type { LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../relationships/core/kinds';
import { appointmentKind } from './kinds';

/** The page of one report. */
export const reportPage = (relationshipId: Id | string) => `/huvela/team/${relationshipId}`;

export const TEAM_PAGE = '/huvela/team';

const copy = (name: string) => ({
  labelKey: `huvela.people.management.notifications.${name}.label`,
  titleKey: `huvela.people.management.notifications.${name}.title`,
  bodyKey: `huvela.people.management.notifications.${name}.body`,
  descriptionKey: `huvela.people.management.notifications.${name}.description`,
});

export const reportIncomingType = defineNotificationType({
  key: 'people.report_incoming',
  ...copy('report_incoming'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { name: 'directory', startsOn: null },
  link: ({ subject }) => reportPage(subject.id),
});

export const reportLeavingType = defineNotificationType({
  key: 'people.report_leaving',
  ...copy('report_leaving'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { name: 'directory', endsOn: null },
  link: () => TEAM_PAGE,
});

export const actingStartedType = defineNotificationType({
  key: 'people.acting_started',
  ...copy('acting_started'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { fromOn: null, untilOn: null },
  link: () => TEAM_PAGE,
});

export const actingEndingType = defineNotificationType({
  key: 'people.acting_ending',
  ...copy('acting_ending'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { untilOn: null },
  link: () => TEAM_PAGE,
});

export const managementNotificationTypes = [reportIncomingType, reportLeavingType, actingStartedType, actingEndingType] as const;

export async function notifyIncoming(ctx: CommandContext, input: { managerPersonId: Id; reportRelationshipId: Id; name: string; on: LocalDate }): Promise<void> {
  await emit(ctx, {
    type: reportIncomingType,
    recipients: [{ personId: input.managerPersonId }],
    subject: { kind: relationshipKind, id: input.reportRelationshipId },
    params: { name: input.name, startsOn: input.on },
    key: `incoming:${input.reportRelationshipId}:${input.managerPersonId}:${input.on}`,
  });
}

/** `lastDay` is the last day the report reports to the manager. */
export async function notifyLeaving(ctx: CommandContext, input: { managerPersonId: Id; reportRelationshipId: Id; name: string; lastDay: LocalDate }): Promise<void> {
  await emit(ctx, {
    type: reportLeavingType,
    recipients: [{ personId: input.managerPersonId }],
    subject: { kind: relationshipKind, id: input.reportRelationshipId },
    params: { name: input.name, endsOn: input.lastDay },
    key: `leaving:${input.reportRelationshipId}:${input.managerPersonId}:${input.lastDay}`,
  });
}

export async function notifyActingStarted(ctx: CommandContext, input: { appointmentId: Id; personId: Id; from: LocalDate; until: LocalDate }): Promise<void> {
  await emit(ctx, {
    type: actingStartedType,
    recipients: [{ personId: input.personId }],
    subject: { kind: appointmentKind, id: input.appointmentId },
    params: { fromOn: input.from, untilOn: input.until },
    key: `acting-started:${input.appointmentId}`,
  });
}

export async function notifyActingEnding(ctx: CommandContext, input: { appointmentId: Id; personId: Id; until: LocalDate }): Promise<void> {
  await emit(ctx, {
    type: actingEndingType,
    recipients: [{ personId: input.personId }],
    subject: { kind: appointmentKind, id: input.appointmentId },
    params: { untilOn: input.until },
    key: `acting-ending:${input.appointmentId}:${input.until}`,
  });
}
