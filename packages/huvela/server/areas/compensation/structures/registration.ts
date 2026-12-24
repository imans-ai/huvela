/**
 * What the `structures` group registers at boot, called from its composition part: the subject
 * kinds of its records, its Rule Parameters, and its capabilities as reachable by no derived rule
 * (every specialist capability of compensation works only through a Grant). Pack implementations,
 * the fact group `pay_placement`, the Movement review, the Collective Adjustment row reviewer, the
 * off-cycle Request Type and authority kind, and the `payFacts` adapter are registered by the
 * composition part itself, which may import other areas and packs.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { registerRuleParameter } from '../../../kernel/rules';
import { compensationSettingKind } from './defaults-settings';
import { jobGradeMappingKind, offCycleChangeKind, payGradeKind, payPlanKind, payStructureDraftKind, payStructureKind } from './kinds';
import { COMPENSATION_POLICIES } from './ports';

/**
 * The capabilities of the whole area (its Manifest fragment): none reaches anyone through the self
 * or reporting-line rule. The access kernel lists them as Grant-only as well, so a registration
 * with a derived rule would be refused at boot.
 */
const GRANT_ONLY = [
  'huvela.pay_reviews.plan', 'huvela.variable_pay.nominate', 'huvela.compensation.view', 'huvela.pay_structures.manage', 'huvela.pay_reviews.manage',
  'huvela.variable_pay.manage', 'huvela.benefit_choices.manage', 'huvela.pay_equity.view', 'huvela.people_cost.view', 'huvela.pay_structures.publish',
  'huvela.pay_reviews.launch', 'huvela.pay_reviews.release', 'huvela.compensation.export', 'huvela.variable_pay.classify', 'huvela.variable_pay.deliver',
  'huvela.pay_equity.run', 'huvela.pay_equity.outliers', 'huvela.people_budget.manage', 'huvela.compensation.configure',
] as const;

export function registerCompensationStructures(): void {
  for (const kind of [payGradeKind, jobGradeMappingKind, payPlanKind, payStructureKind, payStructureDraftKind, offCycleChangeKind, compensationSettingKind]) subjectKinds.register(kind, 'compensation');
  for (const parameter of COMPENSATION_POLICIES) registerRuleParameter(parameter);
  for (const code of GRANT_ONLY) registerCapability(code, { owner: 'compensation', self: 'none', manager: 'none' });
}
