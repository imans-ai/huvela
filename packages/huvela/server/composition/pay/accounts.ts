/**
 * Composition registration of operation group `accounts` of the `pay` area: the Brazil pack's
 * `pay.paymentSchemes` (the `generic` pack implements none: IBAN or a free reference), the group's
 * own registrations, the Request Type `pay.account_change` and the worker's notification
 * `pay.account_request`. Run at boot by `server/composition/pay.ts`, in the group order.
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerPortImplementation } from '../../kernel/country';
import { registerNotificationType } from '../../kernel/notifications';
import { accountRequestNotice, accountRequestType, registerPayAccounts } from '../../areas/pay';
import { brPaymentSchemes } from '../../packs/br/pay';

export function register(): void {
  registerPortImplementation(brPaymentSchemes);
  registerPayAccounts();
  registerRequestType(accountRequestType);
  registerNotificationType(accountRequestNotice);
}
