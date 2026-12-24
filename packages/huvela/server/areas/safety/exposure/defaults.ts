import { defineReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  defineReferenceProfile({ key: 'safety.professional', labelKey: 'huvela.safety.register.professional', version: 1,
    capabilities: ['huvela.safety.view', 'huvela.safety.exposure_manage', 'huvela.safety.documents_manage', 'huvela.safety.hazard_pay_view', 'huvela.safety.authorizations_manage', 'huvela.safety.equipment_issue', 'huvela.safety.occurrences_manage', 'huvela.safety.accident_reports_decide', 'huvela.safety.actions_manage', 'huvela.safety.committee_view', 'huvela.safety.psychosocial_manage', 'huvela.safety.statistics_view'], dataClasses: ['directory', 'employment', 'health_occupational'] }),
  defineReferenceProfile({ key: 'safety.administrator', labelKey: 'huvela.safety.register.administrator', version: 1,
    capabilities: ['huvela.safety.view', 'huvela.safety.documents_manage', 'huvela.safety.committee_manage', 'huvela.safety.equipment_issue', 'huvela.safety.actions_manage', 'huvela.safety.statistics_view', 'huvela.occupational_health.view', 'huvela.occupational_health.exams_manage', 'huvela.occupational_health.adaptation_manage'], dataClasses: ['directory', 'employment', 'health_occupational'] }),
]);
