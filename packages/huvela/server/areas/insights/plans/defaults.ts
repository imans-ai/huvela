/**
 * Reference defaults of operation group `plans` of the `insights` area: `null`, or `{ items }` as
 * in a module's `defaults.ts`, each item key starting with the group's name. Joined by the area's
 * `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { PLANS_MANAGE } from './plans';

export const defaults = defineDefaults([{
  ...extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [PLANS_MANAGE] }),
  key: 'plans.hr_generalist',
}]);
