/**
 * What the group registers at boot, called from its composition file: its subject kind, the
 * Movement Batch Request Type and the changes sheet of the `import` kernel.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { subjectKinds } from '../../../../kernel/ids';
import { registerSheet } from '../../../../kernel/import';
import { movementBatchKind } from './kinds';
import { movementBatchRequest } from './request-type';
import { changesSheet } from './sheet';

export function registerMovementBatches(): void {
  subjectKinds.register(movementBatchKind, 'people');
  registerRequestType(movementBatchRequest);
  registerSheet(changesSheet);
}
