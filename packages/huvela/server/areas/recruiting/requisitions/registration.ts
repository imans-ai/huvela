/**
 * What the requisitions group registers at boot, from its composition file: the subject kinds of
 * its records, the Request Type `recruiting.requisition`, and how the derived rules reach its
 * capabilities. A manager writes under `huvela.recruiting.requisitions_request` about their reporting
 * line (naming who a replacement replaces); managing requisitions needs a Grant.
 */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { REQUISITIONS_MANAGE, REQUISITIONS_REQUEST } from '../configuration/kinds';
import { requisitionKind, slotKind } from './kinds';
import { requisitionRequestType } from './requisitions';

export function registerRequisitions(): void {
  for (const kind of [requisitionKind, slotKind]) subjectKinds.register(kind, 'recruiting');
  registerRequestType(requisitionRequestType);
  registerCapability(REQUISITIONS_REQUEST, { owner: 'recruiting', self: 'none', manager: 'write' });
  registerCapability(REQUISITIONS_MANAGE, { owner: 'recruiting', self: 'none', manager: 'none' });
}
