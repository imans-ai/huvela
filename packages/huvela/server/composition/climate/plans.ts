/**
 * Composition registration of operation group `plans` of the `climate` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/climate.ts`, in the group order.
 */
import { climatePlanHome, climatePlanOrigin, onPlanChanged } from '../../areas/climate';
import { planChanged, registerOriginKind } from '../../kernel/action-plans';
import { registerHomeCard } from '../../kernel/nav';
import { subscribe } from '../../kernel/outbox';

export function register(): void {
  registerOriginKind(climatePlanOrigin);
  registerHomeCard(climatePlanHome);
  subscribe(planChanged, { name: 'climate.actionPlanChanged', handle: onPlanChanged });
}
