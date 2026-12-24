/**
 * Composition registration of operation group `cycles` of the `goals` area: the subject kind of
 * Goal Cycles. Run at boot by `server/composition/goals.ts`, in the group order.
 */
import { registerCycles } from '../../areas/goals';

export function register(): void {
  registerCycles();
}
