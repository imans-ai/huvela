/**
 * Composition registration of operation group `variable` of the `compensation` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by
 * `server/composition/compensation.ts`, in the group order.
 */
import { registerVariableSubjects, variableRequestTypes } from '../../areas/compensation';
import { registerRequestType } from '../../kernel/approvals';
import { registerPortImplementation } from '../../kernel/country';
import { brVariable } from '../../packs/br/compensation/variable';
import { genericVariable } from '../../packs/generic/compensation/variable';

export function register(): void {
  registerVariableSubjects();
  registerPortImplementation(brVariable, genericVariable);
  for (const type of variableRequestTypes) registerRequestType(type);
}
