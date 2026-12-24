/**
 * The group's Notification types. One rule decides wording: a vacation is never a health type, so
 * its texts may name it; nothing carries an amount. Dates are passed as local dates (`…On`),
 * formatted for the reader by the client.
 *
 * - `time-off.vacation_programmed` (mandatory): the employer programmed, changed or cancelled your
 *   vacation.
 * - `time-off.vacation_acceptance`: your agreement to a split, selling days or a short notice is
 *   asked (the Acceptance itself is the documents kernel's mandatory notice; this one says why).
 * - `time-off.vacation_proposal_decided`: your proposal was decided.
 * - `time-off.vacation_risk_hr` (mandatory, a legal deadline you own): a lot in your scope reached an
 *   alert lead before its latest notice date.
 * - `time-off.vacation_risk_manager`: propose dates for a report whose vacation must be programmed.
 * - `time-off.vacation_must_start`: your vacation must start by a date.
 */
import type { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { programmingKind } from './kinds';

const KEY = 'huvela.time_off_programming.notifications';

export const vacationProgrammedType = defineNotificationType({
  key: 'time-off.vacation_programmed',
  labelKey: `${KEY}.programmed.label`,
  titleKey: `${KEY}.programmed.title`,
  bodyKey: `${KEY}.programmed.body`,
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  params: { startsOn: 'time', change: null },
  link: () => '/huvela/me/time-off/vacation',
});

export const vacationAcceptanceType = defineNotificationType({
  key: 'time-off.vacation_acceptance',
  labelKey: `${KEY}.acceptance.label`,
  titleKey: `${KEY}.acceptance.title`,
  bodyKey: `${KEY}.acceptance.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { startsOn: 'time' },
  link: () => '/huvela/me/time-off/vacation',
});

export const vacationProposalDecidedType = defineNotificationType({
  key: 'time-off.vacation_proposal_decided',
  labelKey: `${KEY}.decided.label`,
  titleKey: `${KEY}.decided.title`,
  bodyKey: `${KEY}.decided.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { outcome: null },
  link: () => '/huvela/me/time-off/vacation',
});

export const vacationRiskHrType = defineNotificationType({
  key: 'time-off.vacation_risk_hr',
  labelKey: `${KEY}.risk_hr.label`,
  titleKey: `${KEY}.risk_hr.title`,
  bodyKey: `${KEY}.risk_hr.body`,
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  params: { latestNoticeOn: 'time', useByOn: 'time' },
  capability: 'huvela.time_off.view',
  link: () => '/huvela/time-off/vacation',
});

export const vacationRiskManagerType = defineNotificationType({
  key: 'time-off.vacation_risk_manager',
  labelKey: `${KEY}.risk_manager.label`,
  titleKey: `${KEY}.risk_manager.title`,
  bodyKey: `${KEY}.risk_manager.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { latestNoticeOn: 'time' },
  capability: 'huvela.team.use',
  link: () => '/huvela/team/vacation',
});

export const vacationMustStartType = defineNotificationType({
  key: 'time-off.vacation_must_start',
  labelKey: `${KEY}.must_start.label`,
  titleKey: `${KEY}.must_start.title`,
  bodyKey: `${KEY}.must_start.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { latestStartOn: 'time' },
  link: () => '/huvela/me/time-off/vacation',
});

export const programmingNotificationTypes = [
  vacationProgrammedType, vacationAcceptanceType, vacationProposalDecidedType, vacationRiskHrType, vacationRiskManagerType, vacationMustStartType,
] as const;

/** The subject every notice of a programming carries. */
export const programmingSubject = (row: { readonly id: Id; readonly personId: Id; readonly relationshipId: Id; readonly legalEntityId: Id }) => ({
  kind: programmingKind,
  id: row.id,
  personId: row.personId,
  relationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});
