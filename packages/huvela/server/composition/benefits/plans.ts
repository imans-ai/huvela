/**
 * Composition registration of operation group `plans` of the `benefits` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { planKind } from '../../areas/benefits';
import { benefitValueParameters } from '../../areas/benefits/ports';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { registerRuleImplementation, registerRuleParameter } from '../../kernel/rules';
import { brBenefitValueRules, brBenefitsRegulation } from '../../packs/br/benefits';
import { genericBenefitValueRules, genericBenefitsRegulation } from '../../packs/generic/benefits';

export function register(): void {
  subjectKinds.register(planKind, 'benefits');
  registerPortImplementation(brBenefitsRegulation);
  registerPortImplementation(genericBenefitsRegulation);
  registerRuleParameter(...Object.values(benefitValueParameters));
  registerRuleImplementation(...brBenefitValueRules, ...genericBenefitValueRules);
}
