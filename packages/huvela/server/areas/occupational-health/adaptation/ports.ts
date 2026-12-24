/**
 * Ports declared by operation group `adaptation` of the `occupational-health` area (pack ports,
 * ports other modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';

export interface AdaptationRules {
  conflicts(input: { protectedCondition: boolean; unhealthyWork: boolean }): boolean;
}

export const adaptationRules = definePort<AdaptationRules>({
  name: 'occupational-health.adaptation', statutory: true, labelKey: 'huvela.occupational_health.nav.adaptation',
});
