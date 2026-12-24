/**
 * The `generic` Country Pack's implementation of the `benefits.regulation` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { type BenefitsRegulation, benefitValueParameters, benefitsRegulation } from '../../../areas/benefits/ports';
import { implementPort } from '../../../kernel/country/ports';
import { implementRuleParameter } from '../../../kernel/rules/ports';
import { generic } from '../pack';
import { customerSourcesOnly } from '../rules';

const rules: BenefitsRegulation = { profiles: {}, transportShare: () => ({ verdict: 'needs_review' }) };
export const genericBenefitsRegulation = implementPort(generic, benefitsRegulation, rules);
export const genericBenefitValueRules = Object.values(benefitValueParameters).map(parameter => implementRuleParameter(generic, parameter, { precedence: customerSourcesOnly }));
