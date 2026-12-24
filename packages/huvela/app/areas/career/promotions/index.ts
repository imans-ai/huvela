/**
 * Operation group `promotions` of the `career` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/career/index.ts`). Never imports `server/`.
 */
import { registerMovementPanel } from '../../people';
import ReadinessPanel from './ReadinessPanel.vue';

export { default as MyPromotions } from './MyPromotions.vue';

registerMovementPanel({ id: 'career.readiness', labelKey: 'huvela.career_promotions.readiness', appliesTo: ['job_change'], component: ReadinessPanel });
