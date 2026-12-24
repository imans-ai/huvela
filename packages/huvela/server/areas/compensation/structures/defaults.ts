/**
 * Reference defaults of operation group `structures` of the `compensation` area, shipped the way
 * the access kernel documents: the new reference profile **compensation specialist**
 * (`compensation.compensation_specialist`), whose holders decide the specialist stage of the
 * off-cycle route (`compensation.off_cycle_pay_change`) and see the worklists, with the
 * capabilities and Data Classes of the log's table that exist today. The administrator profile
 * gains the codes of the off-cycle route and the worklists, and the class `compensation_planning`
 * (ADR 0061).
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

const SPECIALIST = [
  'huvela.compensation.view', 'huvela.pay_structures.manage', 'huvela.pay_structures.publish', 'huvela.pay_reviews.manage', 'huvela.pay_reviews.launch',
  'huvela.pay_reviews.release', 'huvela.variable_pay.manage', 'huvela.variable_pay.deliver', 'huvela.benefit_choices.manage', 'huvela.people_cost.view',
  'huvela.people_budget.manage', 'huvela.people.view', 'huvela.org.view', 'huvela.movements.manage', 'huvela.compensation.read', 'huvela.compensation_planning.read',
];
const ADMINISTRATOR = ['huvela.compensation.view', 'huvela.pay_reviews.manage', 'huvela.compensation_planning.read'];

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: 'compensation.compensation_specialist',
    labelKey: 'huvela.compensation.structures.profiles.compensation_specialist',
    version: 1,
    capabilities: SPECIALIST,
    dataClasses: ['directory', 'employment', 'compensation', 'compensation_planning'],
  }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ADMINISTRATOR, dataClasses: ['compensation_planning'] }),
].map(item => ({ ...item, key: `structures.${item.key}` })));
