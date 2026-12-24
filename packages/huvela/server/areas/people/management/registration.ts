/**
 * What the group registers at boot, called from its composition file: its subject kind, its
 * Notification types, its due-work handlers, the people list's "manager missing" worklist, and the
 * reactions that keep the projection in step with Movements, cancellations and the unit tree. The
 * people-port adapter is registered by the composition file itself.
 */
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { orgUnitChanged } from '../../org';
import { registerPeopleListWorklist } from '../identity/persons/ports';
import { movementApplied, relationshipCancelled } from '../relationships/core/events';
import { appointmentKind } from './kinds';
import { managerMissing } from './list';
import { managementNotificationTypes } from './notices';
import { onMovementApplied, onRelationshipCancelled, onUnitChanged } from './reactions';
import { actingEndingWork, managerMissingWork, onActingEnding, onManagerMissing } from './work';

export function registerManagement(): void {
  subjectKinds.register(appointmentKind, 'people');
  for (const type of managementNotificationTypes) registerNotificationType(type);
  registerWorkHandler(actingEndingWork, onActingEnding);
  registerWorkHandler(managerMissingWork, onManagerMissing);
  registerPeopleListWorklist(managerMissing);
  subscribe(movementApplied, { name: 'people.resolveManagersAfterMovement', handle: onMovementApplied });
  subscribe(relationshipCancelled, { name: 'people.resolveManagersAfterCancellation', handle: onRelationshipCancelled });
  subscribe(orgUnitChanged, { name: 'people.resolveManagersAfterUnitChange', handle: onUnitChanged });
}
