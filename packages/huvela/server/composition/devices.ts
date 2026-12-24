/**
 * Composition registration of the `devices` kernel module (ADR 0173): its subject kinds, the reach
 * of `huvela.devices.manage`, the bearer resolver of device credentials and how its Person ids move
 * on a merge; and the Worker Directory, answered by the people area, which finds the relationship a
 * Registration Number names at a kiosk. Areas register their Device Capabilities from their own
 * composition files. Run once at boot by the composition root, in a fixed order.
 */
import { relationshipByNumber } from '../areas/people';
import { registerDevices, registerWorkerDirectory } from '../kernel/devices';
import { LocalDate } from '../kernel/time';

export function register(): void {
  registerDevices();
  registerWorkerDirectory({
    async find(ctx, input) {
      const found = await relationshipByNumber(ctx, { legalEntityId: input.legalEntityId, registrationNumber: input.identifier, reader: 'organization' });
      if (!found) return null;
      if (LocalDate.isAfter(found.start, input.on)) return null;
      if (found.end !== null && LocalDate.isBefore(found.end, input.on)) return null;
      return { personId: found.personId, relationshipId: found.id };
    },
  });
}
