/**
 * Reference defaults of operation group `workforce` of the `insights` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { PLAN_VIEW, WORKFORCE_VIEW } from './bridge';

export const defaults = defineDefaults([
  { ...extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [WORKFORCE_VIEW] }), key: 'workforce.hr_generalist' },
  { ...extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [WORKFORCE_VIEW] }), key: 'workforce.administrator' },
  { ...extendReferenceProfile({ profile: 'compensation.people_budget_planner', version: 1, capabilities: [WORKFORCE_VIEW] }), key: 'workforce.budget_planner' },
  { ...extendReferenceProfile({ profile: 'compensation.people_cost_viewer', version: 1, capabilities: ['huvela.insights.view', WORKFORCE_VIEW, PLAN_VIEW] }), key: 'workforce.cost_viewer' },
]);
