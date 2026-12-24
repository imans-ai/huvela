/**
 * Composition registration of operation group `movements/batches` of the `people` area: its subject
 * kind, the Movement Batch Request Type of the approvals module and the changes sheet of the
 * `import` kernel. Run at boot by `server/composition/people.ts`, in the group order.
 */
import { registerMovementBatches } from '../../../areas/people';

export function register(): void {
  registerMovementBatches();
}
