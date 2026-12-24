/**
 * The `generic` Country Pack's implementation of the `compensation.variable` port.
 */
import { NATURES, type VariablePackPort, variablePackPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

const unsupported = () => ({ status: 'unsupported' as const, errors: [], warnings: [] });
export const genericVariableRules: VariablePackPort = {
  natures: NATURES,
  defaultNature: kind => kind === 'commission' || kind === 'bonus' || kind === 'spot_award' ? 'salary' : 'unclassified',
  reviewPlanVersion: unsupported,
  reviewAwardRun: unsupported,
};

export const genericVariable = implementPort(generic, variablePackPort, genericVariableRules);
