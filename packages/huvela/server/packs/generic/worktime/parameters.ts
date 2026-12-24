/**
 * The `generic` Country Pack's rules for the `worktime.*` Rule Parameters, registered from the
 * `worktime` area's `arrangements` composition part. It knows no law: each parameter resolves from
 * customer-defined sources (a Company Policy) only.
 */
import { implementRuleParameter } from '../../../kernel/rules/ports';
import { worktimeParameters } from '../../../areas/worktime/ports';
import { generic } from '../pack';
import { customerSourcesOnly } from '../rules';

export const genericWorktimeParameters = worktimeParameters.map(parameter => implementRuleParameter(generic, parameter, { precedence: customerSourcesOnly }));
