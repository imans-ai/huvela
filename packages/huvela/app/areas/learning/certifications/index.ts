/**
 * Operation group `certifications` of the `learning` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/learning/index.ts`). Never imports
 * `server/`.
 */
import { registerRecordTab } from '../../people';
import CertificationTab from './CertificationTab.vue';

registerRecordTab({ id: 'learning.certifications', labelKey: 'huvela.learning.nav.certifications', order: 86, component: CertificationTab, followsAsOf: true });

export { default as CertificationBadge } from './CertificationBadge.vue';
