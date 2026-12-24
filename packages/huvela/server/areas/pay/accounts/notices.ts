/**
 * The notification the worker gets about a payment account request: filed, approved or refused.
 * Mandatory, in the app only (the Host has no mail seam yet, so no out-of-band notice is claimed),
 * and never with a bank digit: it carries only the request's state.
 */
import { defineNotificationType } from '../../../kernel/notifications';

export const accountRequestNotice = defineNotificationType({
  key: 'pay.account_request',
  labelKey: 'huvela.pay.accounts.notifications.request.label',
  titleKey: 'huvela.pay.accounts.notifications.request.title',
  bodyKey: 'huvela.pay.accounts.notifications.request.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { state: null },
  link: () => '/huvela/me/pay',
});
