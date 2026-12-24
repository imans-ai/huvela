import { defineReferenceProfile } from '../access';
import { defineDefaults } from '../seeding';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: 'analytics.diversity_steward', labelKey: 'huvela.insights.diversity.steward', version: 1,
    capabilities: ['huvela.insights.view'], dataClasses: ['directory'], aggregateEntitlements: ['huvela.insights.diversity_view'],
  }),
]);
