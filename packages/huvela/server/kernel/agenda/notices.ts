/**
 * The Notifications of the agenda module, emitted by the daily digest:
 *
 * - `agenda.digest`: one a day per responsible person and Legal Entity, with how many items they
 *   answer for are due soon and overdue there. Optional.
 * - `agenda.statutory_overdue`: a statutory deadline they answer for is overdue. Mandatory (a legal
 *   deadline you own), sent once per occurrence.
 *
 * Both link to the DP calendar and carry counts and dates only; the reader needs `huvela.agenda.view`
 * to open them. An external party named in the matrix is never told.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { type Recipient, defineNotificationType, emit } from '../notifications';
import type { LocalDate } from '../time';
import { AGENDA_PAGE, AGENDA_VIEW, agendaDigestKind, agendaItemKind } from './kinds';

const copy = (name: string) => ({
  labelKey: `huvela.agenda.notifications.${name}.label`,
  titleKey: `huvela.agenda.notifications.${name}.title`,
  bodyKey: `huvela.agenda.notifications.${name}.body`,
  descriptionKey: `huvela.agenda.notifications.${name}.description`,
});

export const digestType = defineNotificationType({
  key: 'agenda.digest',
  ...copy('digest'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { dueSoon: null, overdue: null, legalEntity: null, digestOn: null },
  capability: AGENDA_VIEW,
  link: () => `${AGENDA_PAGE}?responsible=me`,
});

export const statutoryOverdueType = defineNotificationType({
  key: 'agenda.statutory_overdue',
  ...copy('statutory_overdue'),
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  params: { legalEntity: null, dueOn: null },
  capability: AGENDA_VIEW,
  link: () => `${AGENDA_PAGE}?timing=overdue`,
});

export async function notifyDigest(ctx: CommandContext, input: { legalEntityId: Id; legalEntityName: string; on: LocalDate; recipient: Recipient; dueSoon: number; overdue: number }): Promise<void> {
  const who = 'personId' in input.recipient ? `p:${input.recipient.personId}` : `u:${input.recipient.userId}`;
  await emit(ctx, {
    type: digestType,
    recipients: [input.recipient],
    subject: { kind: agendaDigestKind, id: input.legalEntityId, legalEntityId: input.legalEntityId },
    params: { dueSoon: input.dueSoon, overdue: input.overdue, legalEntity: input.legalEntityName, digestOn: input.on },
    key: `agenda:digest:${input.legalEntityId}:${input.on}:${who}`,
  });
}

export async function notifyStatutoryOverdue(ctx: CommandContext, input: { itemId: Id; legalEntityId: Id; legalEntityName: string; due: LocalDate; recipients: readonly Recipient[] }): Promise<void> {
  if (input.recipients.length === 0) return;
  await emit(ctx, {
    type: statutoryOverdueType,
    recipients: input.recipients,
    subject: { kind: agendaItemKind, id: input.itemId, legalEntityId: input.legalEntityId },
    params: { legalEntity: input.legalEntityName, dueOn: input.due },
    key: `agenda:statutory-overdue:${input.itemId}`,
  });
}
