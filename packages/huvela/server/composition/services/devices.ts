import { SELF_SERVICE_CAPABILITY } from '../../areas/services';
import { registerDeviceCapability } from '../../kernel/devices';

export function register(): void {
  registerDeviceCapability({ code: SELF_SERVICE_CAPABILITY, kinds: ['kiosk'], identifiesWorker: true });
}
