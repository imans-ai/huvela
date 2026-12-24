/**
 * Reference defaults of operation group `cost` of the `compensation` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  defineReferenceProfile({ key: 'compensation.people_cost_viewer', labelKey: 'huvela.compensation.cost.cost_viewer', version: 1,
    capabilities: ['huvela.people_cost.view'], dataClasses: ['directory', 'employment'], aggregateEntitlements: ['huvela.people_cost.view'] }),
  defineReferenceProfile({ key: 'compensation.people_budget_planner', labelKey: 'huvela.compensation.cost.plan_manage', version: 1,
    capabilities: ['huvela.people_budget_plan.view', 'huvela.people_budget_plan.manage'], dataClasses: ['directory', 'employment'] }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: ['huvela.people_budget_plan.view', 'huvela.people_budget_plan.manage', 'huvela.people_cost.view', 'huvela.people_budget.manage', 'huvela.compensation.configure'] }),
].map(item => ({ ...item, key: `cost.${item.key}` })));
