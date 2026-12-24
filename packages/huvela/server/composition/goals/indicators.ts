/**
 * Composition registration of operation group `indicators` of the `goals` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/goals.ts`, in the group order.
 */
import { registerIndicators } from '../../areas/goals';

export function register(): void {
  registerIndicators();
}
