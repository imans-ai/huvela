/**
 * Composition registration of operation group `configuration` of the `recruiting` area: its
 * subject kinds and capability. Run at boot by `server/composition/recruiting.ts`, in the group
 * order.
 */
import { registerConfiguration } from '../../areas/recruiting';

export function register(): void {
  registerConfiguration();
}
