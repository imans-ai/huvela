/**
 * What the termination part of the `absences` group registers at boot, called from the group's
 * composition file: the subject kind of a Termination Effect and the reactions to the people
 * area's Movement events (an applied termination, a cancelled termination, an applied
 * reinstatement). Each reaction is idempotent.
 */
import { subjectKinds } from '../../../../kernel/ids';
import { subscribe } from '../../../../kernel/outbox';
import { movementApplied, movementCancelled } from '../../../people';
import { terminationEffectKind } from './kinds';
import { afterTermination, afterTerminationUndone } from './reaction';

export function registerTerminationEffects(): void {
  subjectKinds.register(terminationEffectKind, 'time-off');
  subscribe(movementApplied, {
    name: 'time-off.afterTermination',
    async handle(ctx, event) {
      if (event.data.type === 'termination') await afterTermination(ctx, event.data);
      else if (event.data.type === 'reinstatement') await afterTerminationUndone(ctx, { relationshipId: event.data.relationshipId });
    },
  });
  subscribe(movementCancelled, {
    name: 'time-off.afterTerminationCancelled',
    async handle(ctx, event) {
      if (event.data.type === 'termination') await afterTerminationUndone(ctx, { relationshipId: event.data.relationshipId, movementId: event.data.movementId });
    },
  });
}
