/**
 * The `br` Country Pack's implementation of the `worktime.rosters` port: what Brazilian law says
 * about a published roster (`./roster-rules.ts`), registered from the `worktime` area's `rosters`
 * composition part. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { rostersPort } from '../../../areas/worktime/ports';
import { br } from '../pack';
import { BR_ROSTER_PARAMETERS, validateRoster } from './roster-rules';

export const brRosters = implementPort(br, rostersPort, {
  parameters: BR_ROSTER_PARAMETERS,
  validateRoster,
});
