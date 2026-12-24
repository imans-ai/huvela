/**
 * The `generic` Country Pack's implementation of the `assessments.applicationRules` port: no
 * classification is asked and every Application the international core allows is allowed. The
 * development-only rule, the fixed statements, the translation gate and the licence check are the
 * core's and apply here as everywhere.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ApplicationRules, applicationRulesPort } from '../../../areas/assessments/ports';
import { generic } from '../pack';

const rules: ApplicationRules = {
  classificationsRequired: () => null,
  checkApplication: () => ({ allowed: true }),
};

export const genericApplicationRules = implementPort(generic, applicationRulesPort, rules);
