/**
 * Operation group `development` of the `performance` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/performance/index.ts`). Never
 * imports `server/`. Registers the Person Record tab and both Growth sections.
 */
import { registerRecordTab } from '../../people';
import { registerGrowthSection } from '../meetings';
import DevelopmentSection from './DevelopmentSection.vue';
import DevelopmentTab from './DevelopmentTab.vue';
import TeamDevelopmentSection from './TeamDevelopmentSection.vue';

const id = 'performance.development';
registerRecordTab({ id, labelKey: 'huvela.performance.development.tab', order: 66, component: DevelopmentTab });
registerGrowthSection({ id, lens: 'me', order: 30, component: DevelopmentSection });
registerGrowthSection({ id, lens: 'team', order: 30, component: TeamDevelopmentSection });

export { default as DevelopmentPlan } from './DevelopmentPlan.vue';
export { registerDevelopmentPicker } from './pickers';
export { useMyPlan } from './queries';
