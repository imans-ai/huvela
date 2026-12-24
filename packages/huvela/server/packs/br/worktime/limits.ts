/**
 * The `br` Country Pack's implementation of the `worktime.arrangements` port: what Brazilian law
 * says about a Working-time Arrangement (`./domain/arrangement-rules.ts`), registered from the
 * `worktime` area's `arrangements` composition part. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { arrangementsPort } from '../../../areas/worktime/ports';
import { br } from '../pack';
import { BR_ARRANGEMENT_PARAMETERS, validateArrangement } from './domain/arrangement-rules';

export const brArrangements = implementPort(br, arrangementsPort, {
  parameters: BR_ARRANGEMENT_PARAMETERS,
  validateArrangement,
});
