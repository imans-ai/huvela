/**
 * Composition registration of the `issuance` area: wires its registries, handlers, subscribers and
 * due work. Run once at boot by the composition root, in a fixed order.
 */
import { counterReminder, registerIssuanceMerge, workerReminder } from '../areas/issuance';
import { registerCapability } from '../kernel/access';
import { subjectKinds } from '../kernel/ids';
import { registerNotificationType } from '../kernel/notifications';
import { register as registerDevices } from './issuance/devices';
import { register as registerSafetySource } from './safety/issuance';

export function register(): void {
  registerIssuanceMerge();
  subjectKinds.register('issuance', 'issuance');
  for (const capability of ['huvela.issuance.perform', 'huvela.issuance.pending_view', 'huvela.issuance.confirm_on_behalf']) {
    registerCapability(capability, { owner: 'issuance', self: 'none', manager: 'none' });
  }
  registerNotificationType(workerReminder);
  registerNotificationType(counterReminder);
  registerSafetySource();
  registerDevices();
}
