/**
 * The group's notification: "balance changed", optional, to the worker, when a lot is created or
 * expires. Its text is neutral: no type is named, since a type's label may be a parameter only when
 * its visibility is `category`, and the group does not know who else reads a lock screen.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import type { LocalDate } from '../../../kernel/time';
import { lotKind } from './kinds';

export const MY_TIME_OFF_PAGE = '/huvela/me/time-off';

export const balanceChangedType = defineNotificationType({
  key: 'time-off.balance_changed',
  labelKey: 'huvela.time_off_entitlements.notifications.balance_changed.label',
  descriptionKey: 'huvela.time_off_entitlements.notifications.balance_changed.description',
  titleKey: 'huvela.time_off_entitlements.notifications.balance_changed.title',
  bodyKey: 'huvela.time_off_entitlements.notifications.balance_changed.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { effectiveOn: null },
  capability: 'huvela.time_off.request',
  link: () => MY_TIME_OFF_PAGE,
});

/** Tells the worker that a lot was created or expired; once per lot and change. */
export async function notifyBalanceChanged(ctx: CommandContext, lot: { id: Id; personId: Id; relationshipId: Id; legalEntityId: Id }, change: string, effectiveOn: LocalDate): Promise<void> {
  await emit(ctx, {
    type: balanceChangedType,
    recipients: [{ personId: lot.personId }],
    subject: { kind: lotKind, id: lot.id, personId: lot.personId, relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId },
    params: { effectiveOn },
    key: `balance-changed:${lot.id}:${change}`,
  });
}
