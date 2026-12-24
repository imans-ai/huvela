/**
 * What the Read Confirmation tells people and schedules. No per-person outbox event leaves the
 * area, and the Follow-up List has none at all.
 *
 * - `intranet.confirmation_requested` (mandatory), in two wordings: the notice that the manager
 *   and the publishing team see whether the person opened and confirmed it (`open_state_shared`),
 *   or only whether they confirmed it. One notice when an announcement is both important and
 *   confirmation-required.
 * - `intranet.confirmation_reminder`: the two automatic reminders and the one manual reminder, in
 *   the same words for everyone; never "you opened this". Its link opens the notice first.
 * - `intranet.attestation_recorded`: a supervisor recorded that the person was told in person.
 * - `intranet.safety_alert` (urgent): sent under `huvela.intranet.alert` with a recorded reason.
 * - Due work: the reminders, the readership checkpoints, the purge of first opens 90 days after
 *   expiry, and a person's enrolment again on the day a Movement takes effect.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';
import { MY_CONFIRMATIONS_PAGE, noticedPage } from './kinds';
import { CHECKPOINTS } from './domain/readership';

const KEY = 'huvela.intranet.announcements.notifications';
const announcementPage = (id: string) => `/huvela/feed/${id}`;

export const confirmationRequestedType = defineNotificationType({
  key: 'intranet.confirmation_requested',
  labelKey: `${KEY}.requested.label`,
  titleKey: `${KEY}.requested.title`,
  bodyKey: `${KEY}.requested.body_shared`,
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { title: 'internal_content', issuer: null, dueOn: null },
  link: ({ subject }) => noticedPage(subject.id),
});

export const confirmationRequestedQuietType = defineNotificationType({
  key: 'intranet.confirmation_requested_quiet',
  labelKey: `${KEY}.requested.label_quiet`,
  titleKey: `${KEY}.requested.title`,
  bodyKey: `${KEY}.requested.body_confirmed_only`,
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { title: 'internal_content', issuer: null, dueOn: null },
  link: ({ subject }) => noticedPage(subject.id),
});

export const confirmationReminderType = defineNotificationType({
  key: 'intranet.confirmation_reminder',
  labelKey: `${KEY}.reminder.label`,
  titleKey: `${KEY}.reminder.title`,
  bodyKey: `${KEY}.reminder.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { title: 'internal_content', dueOn: null },
  link: ({ subject }) => announcementPage(subject.id),
});

export const attestationRecordedType = defineNotificationType({
  key: 'intranet.attestation_recorded',
  labelKey: `${KEY}.attestation.label`,
  titleKey: `${KEY}.attestation.title`,
  bodyKey: `${KEY}.attestation.body`,
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { title: 'internal_content', heldOn: null },
  link: () => MY_CONFIRMATIONS_PAGE,
});

export const safetyAlertType = defineNotificationType({
  key: 'intranet.safety_alert',
  labelKey: `${KEY}.safety_alert.label`,
  titleKey: `${KEY}.safety_alert.title`,
  bodyKey: `${KEY}.safety_alert.body`,
  channels: ['in_app', 'email'],
  mandatory: true,
  urgent: true,
  sensitivity: 'normal',
  params: { title: 'internal_content', issuer: null },
  link: ({ subject }) => noticedPage(subject.id),
});

export const confirmationReminderWork = defineWorkKind('intranet.confirmationReminder', z.object({ requestId: Id.schema, round: z.number().int().min(1).max(2) }));

export const readershipCheckpointWork = defineWorkKind('intranet.readershipCheckpoint', z.object({ publicationId: Id.schema, versionId: Id.schema, checkpoint: z.enum(CHECKPOINTS) }));

export const openPurgeWork = defineWorkKind('intranet.openPurge', z.object({ publicationId: Id.schema }));

export const reconcileWork = defineWorkKind('intranet.reconcileConfirmations', z.object({ personId: Id.schema }));
