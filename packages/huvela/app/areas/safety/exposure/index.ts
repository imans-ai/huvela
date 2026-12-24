/**
 * Operation group `exposure` of the `safety` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/safety/index.ts`). Never imports `server/`.
 */
import { registerRecordTab } from '../../people';
import SafetyTab from './SafetyTab.vue';

registerRecordTab({ id: 'safety.exposure', labelKey: 'huvela.safety.nav.group', order: 85, component: SafetyTab, followsAsOf: true });

export { default as SafetyRegister } from './SafetyRegister.vue';
export { default as SafetyTechnicalRegister } from './SafetyTechnicalRegister.vue';
