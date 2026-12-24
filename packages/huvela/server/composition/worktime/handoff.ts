/**
 * Composition registration of operation group `handoff` of the `worktime` area: its subject kinds.
 * Run at boot by `server/composition/worktime.ts`, in the group order.
 */
import { registerHandoff } from '../../areas/worktime';

export function register(): void {
  registerHandoff();
}
