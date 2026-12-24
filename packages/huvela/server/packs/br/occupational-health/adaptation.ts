/**
 * The Brazil Country Pack's implementation of the `occupationalHealth.adaptation` port.
 */
import { adaptationRules } from '../../../areas/occupational-health/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

// CLT art. 394-A.
export const brAdaptationRules = implementPort(br, adaptationRules, {
  conflicts: ({ protectedCondition, unhealthyWork }) => protectedCondition && unhealthyWork,
});
