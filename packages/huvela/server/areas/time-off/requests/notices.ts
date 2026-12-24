/**
 * The group's notifications. The wording is always neutral ("An update on your time off"): no type,
 * no reason, so a lock screen or an e-mail subject never names a health type. The outcome code is a
 * parameter; the dates are `On` params the client formats for the reader.
 *
 * - `time-off.request_decided` (optional): to the worker when a request is approved, rejected or
 *   returned.
 * - `time-off.request_for_you` (optional): to the worker when a manager or HR asked on their behalf.
 * - `time-off.team_member_away` (optional): to the line manager when a report gives notice of a
 *   protected absence (dates only).
 *
 * The approver's own "a step waits for you" is the approvals kernel's and is not repeated here.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import type { LocalDate } from '../../../kernel/time';
import { TEAM_PAGE, myRequestPage, requestKind } from './kinds';

const copy = (name: string) => ({
  labelKey: `huvela.time_off_requests.notifications.${name}.label`,
  titleKey: `huvela.time_off_requests.notifications.${name}.title`,
  bodyKey: `huvela.time_off_requests.notifications.${name}.body`,
  descriptionKey: `huvela.time_off_requests.notifications.${name}.description`,
});

export const requestDecidedType = defineNotificationType({
  key: 'time-off.request_decided',
  ...copy('request_decided'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { outcome: null, startsOn: null, endsOn: null },
  capability: 'huvela.time_off.request',
  link: ({ subject }) => myRequestPage(subject.id),
});

export const requestForYouType = defineNotificationType({
  key: 'time-off.request_for_you',
  ...copy('request_for_you'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { startsOn: null, endsOn: null },
  capability: 'huvela.time_off.request',
  link: ({ subject }) => myRequestPage(subject.id),
});

export const teamMemberAwayType = defineNotificationType({
  key: 'time-off.team_member_away',
  ...copy('team_member_away'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { startsOn: null, endsOn: null },
  capability: 'huvela.time_off.request',
  link: () => TEAM_PAGE,
});

interface About {
  readonly requestId: Id;
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
}

const subjectOf = (about: About) => ({ kind: requestKind, id: about.requestId, personId: about.personId, relationshipId: about.relationshipId, legalEntityId: about.legalEntityId });

export async function notifyDecided(ctx: CommandContext, about: About, input: { outcome: 'approved' | 'rejected' | 'returned'; startsOn: LocalDate; endsOn: LocalDate; revision: number }): Promise<void> {
  await emit(ctx, {
    type: requestDecidedType,
    recipients: [{ personId: about.personId }],
    subject: subjectOf(about),
    params: { outcome: input.outcome, startsOn: input.startsOn, endsOn: input.endsOn },
    key: `request-decided:${about.requestId}:${input.revision}:${input.outcome}`,
  });
}

export async function notifyForYou(ctx: CommandContext, about: About, input: { startsOn: LocalDate; endsOn: LocalDate; revision: number }): Promise<void> {
  await emit(ctx, {
    type: requestForYouType,
    recipients: [{ personId: about.personId }],
    subject: subjectOf(about),
    params: { startsOn: input.startsOn, endsOn: input.endsOn },
    key: `request-for-you:${about.requestId}:${input.revision}`,
  });
}

export async function notifyManagerOfNotice(ctx: CommandContext, about: About, managerPersonId: Id, input: { startsOn: LocalDate; endsOn: LocalDate }): Promise<void> {
  await emit(ctx, {
    type: teamMemberAwayType,
    recipients: [{ personId: managerPersonId }],
    subject: subjectOf(about),
    params: { startsOn: input.startsOn, endsOn: input.endsOn },
    key: `team-member-away:${about.requestId}`,
  });
}
