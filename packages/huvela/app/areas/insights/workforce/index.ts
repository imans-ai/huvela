/**
 * Operation group `workforce` of the `insights` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/insights/index.ts`). Never imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import PlanCard from './PlanCard.vue';

export { default as WorkforceScreen } from './WorkforceScreen.vue';
export const planHomeCard = defineHomeCard({ id: 'insights.plan-versus-actual', component: PlanCard });
