/**
 * Composition registration of operation group `screens` of the `intranet` area: the Notice
 * Screen's subject kind and the area's Device Capabilities (`./devices.ts`). Run at boot by
 * `server/composition/intranet.ts`, in the group order.
 */
import { registerScreens } from '../../areas/intranet';
import { registerIntranetDevices } from './devices';

export function register(): void {
  registerScreens();
  registerIntranetDevices();
}
