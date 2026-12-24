/**
 * The warnings other areas contribute to a Movement while it is proposed (`registerMovementWarningSource`
 * in `./ports.ts`): asked of the sources that apply to the type, in their order, and returned as
 * findings of severity `warning`, which never stop a submission. A source that refuses adds nothing.
 */
import { HuvelaError } from '../../../../kernel/errors';
import type { OperationContext } from '../../../../kernel/http';
import type { MovementFinding } from '../../relationships/core/movements';
import { type MovementProposal, movementWarningSources } from './ports';

export async function contributedWarnings(ctx: OperationContext, proposal: MovementProposal): Promise<MovementFinding[]> {
  const findings: MovementFinding[] = [];
  for (const source of movementWarningSources(proposal.type)) {
    try {
      for (const warning of await source.warnings(ctx, proposal)) {
        findings.push({ severity: 'warning', group: 'movement', field: [], labelKey: warning.labelKey, ...(warning.params ? { params: warning.params } : {}) });
      }
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
    }
  }
  return findings;
}
