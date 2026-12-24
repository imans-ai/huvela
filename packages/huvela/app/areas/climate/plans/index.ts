/**
 * Operation group `plans` of the `climate` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/climate/index.ts`). Never imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import ClimatePlansHome from './ClimatePlansHome.vue';

export { default as ClimatePlan } from './ClimatePlan.vue';
export const homeCards = [defineHomeCard({ id: 'climate.action-plans', component: ClimatePlansHome })];
