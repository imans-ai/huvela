/**
 * The `generic` Country Pack's implementation of the `worktime.rosters` port: the checks of
 * `./roster-rules.ts`, registered from the `worktime` area's `rosters` composition part.
 */
import { implementPort } from '../../../kernel/country/ports';
import { rostersPort } from '../../../areas/worktime/ports';
import { generic } from '../pack';
import { GENERIC_ROSTER_PARAMETERS, validateGenericRoster } from './roster-rules';

export const genericRosters = implementPort(generic, rostersPort, {
  parameters: GENERIC_ROSTER_PARAMETERS,
  validateRoster: validateGenericRoster,
});
