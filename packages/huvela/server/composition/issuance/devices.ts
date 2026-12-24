import { CONFIRM_RECEIPT_CAPABILITY } from '../../areas/issuance';
import { registerDeviceCapability } from '../../kernel/devices';

export function register(): void {
  registerDeviceCapability({ code: CONFIRM_RECEIPT_CAPABILITY, kinds: ['kiosk'], identifiesWorker: true });
}
