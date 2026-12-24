/**
 * Operation group `boards` of the `insights` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/insights/index.ts`). Never imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import { planHomeCard } from '../workforce';
import MyTeamCard from './MyTeamCard.vue';

export { default as MyTeamInsightsScreen } from './MyTeamInsightsScreen.vue';
export const homeCards = [defineHomeCard({ id: 'insights.my-team', component: MyTeamCard }), planHomeCard];
