/**
 * The `intranet` area's Device Capabilities (ADR 0173), declared with the `devices` kernel: the
 * kiosk Read Confirmation (`intranet.read_confirmation`, fits a `kiosk`, identifies a worker with
 * their PIN) and the Notice Screen (`intranet.notice_screen`, fits a `notice_screen`, identifies
 * nobody). Run at boot from `./screens.ts`, the group that builds the device paths, so that the
 * area's per-group list stays as the layout wrote it.
 */
import { NOTICE_SCREEN_CAPABILITY, READ_CONFIRMATION_CAPABILITY } from '../../areas/intranet';
import { registerDeviceCapability } from '../../kernel/devices';

export function registerIntranetDevices(): void {
  registerDeviceCapability({ code: READ_CONFIRMATION_CAPABILITY, kinds: ['kiosk'], identifiesWorker: true });
  registerDeviceCapability({ code: NOTICE_SCREEN_CAPABILITY, kinds: ['notice_screen'], identifiesWorker: false });
}
