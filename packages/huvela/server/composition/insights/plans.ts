/**
 * Composition registration of operation group `plans` of the `insights` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { metricFindingKind } from '../../areas/insights';
import { registerOriginKind } from '../../kernel/action-plans';

export function register(): void {
  registerOriginKind(metricFindingKind);
}
