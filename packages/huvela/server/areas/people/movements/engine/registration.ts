/**
 * What the group registers at boot, from its composition file: the Movement Request Types with the
 * approvals module, its Notification types, the capabilities the manager rule may write with
 * (`huvela.movements.request` about one's reports; `huvela.movements.manage` only through a Grant),
 * the Merge Fields a Movement fills in its Documents, the reaction to a recorded Acceptance, and
 * the `management` group's rebuild of who manages whom after a cancelled Movement (the same handler
 * it runs after an applied one), and the expiry of an unused Movement Authority.
 */
import { registerCapability } from '../../../../kernel/access';
import { registerRequestType } from '../../../../kernel/approvals';
import { acceptanceRecorded, registerMergeField } from '../../../../kernel/documents';
import type { Id } from '../../../../kernel/ids';
import { registerNotificationType } from '../../../../kernel/notifications';
import { subscribe } from '../../../../kernel/outbox';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { onMovementApplied as resolveManagersAfterMovement } from '../../management/reactions';
import { movementKind } from '../../relationships/core/kinds';
import { onAcceptanceGiven } from './apply';
import { onAuthorityExpiry } from './authority';
import { authorityExpiryWork } from './authority-store';
import { movementCancelled } from './events';
import { movementMergeFields } from './documents';
import { movementAppliedNotice, movementStaleNotice } from './notices';
import { correctionRequestType, movementRequestTypes } from './request-types';

export function registerMovementsEngine(): void {
  for (const type of movementRequestTypes) registerRequestType(type);
  registerRequestType(correctionRequestType);
  registerNotificationType(movementAppliedNotice);
  registerNotificationType(movementStaleNotice);
  registerCapability('huvela.movements.request', { owner: 'people', self: 'none', manager: 'write' });
  registerCapability('huvela.movements.manage', { owner: 'people', self: 'none', manager: 'none' });
  registerMergeField(...movementMergeFields);
  subscribe(acceptanceRecorded, {
    name: 'people.movementAcceptance',
    async handle(ctx, event) {
      if (event.data.subjectKind !== movementKind || event.data.subjectId === null) return;
      await onAcceptanceGiven(ctx, event.data.subjectId as Id);
    },
  });
  subscribe(movementCancelled, { name: 'people.resolveManagersAfterMovementCancelled', handle: resolveManagersAfterMovement });
  registerWorkHandler(authorityExpiryWork, onAuthorityExpiry);
}
