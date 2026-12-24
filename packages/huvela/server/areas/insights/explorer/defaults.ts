/**
 * Reference defaults of operation group `explorer` of the `insights` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { EXPLORE, SHARE } from './explore';

export const defaults = defineDefaults([
  { ...extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [EXPLORE, SHARE] }), key: 'explorer.hr_generalist' },
  { ...extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: [EXPLORE, 'huvela.insights.configure'] }), key: 'explorer.administrator' },
  defineReferenceProfile({ key: 'insights.people_analyst', labelKey: 'huvela.insights.explorer.analyst', version: 2,
    capabilities: ['huvela.insights.view', EXPLORE, SHARE, 'huvela.insights.export'], dataClasses: ['directory', 'employment'],
    aggregateEntitlements: ['huvela.insights.aggregate_absence_health'] }),
]);
