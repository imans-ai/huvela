/**
 * What the bank tells people: a lot expiring (optional, to the worker on the plan's warning days)
 * and a manual entry decided (to the requester).
 */
import { defineNotificationType } from '../../../kernel/notifications';
import { BANK_PAGE, MY_BANK_PAGE } from './kinds';

export const lotExpiringType = defineNotificationType({
  key: 'worktime.lot_expiring',
  labelKey: 'huvela.worktime.bank.notifications.lot_expiring.label',
  titleKey: 'huvela.worktime.bank.notifications.lot_expiring.title',
  bodyKey: 'huvela.worktime.bank.notifications.lot_expiring.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { expiresOn: null, minutes: null },
  link: () => MY_BANK_PAGE,
});

export const manualEntryDecidedType = defineNotificationType({
  key: 'worktime.manual_entry_decided',
  labelKey: 'huvela.worktime.bank.notifications.manual_decided.label',
  titleKey: 'huvela.worktime.bank.notifications.manual_decided.title',
  bodyKey: 'huvela.worktime.bank.notifications.manual_decided.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { outcome: null },
  capability: 'huvela.time.view',
  link: () => BANK_PAGE,
});
