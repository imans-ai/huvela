/**
 * Composition registration of operation group `nominations` of the `succession` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/succession.ts`, in the group order.
 */
import { movementApplied, movementCancelled } from '../../areas/people';
import { movementWork, nominationKind, reactToMovement, reconcileMovement, successionMerge } from '../../areas/succession';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerMergeRepoint } from '../../kernel/people-port';
import { cancel, registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register(nominationKind, 'succession');
  registerMergeRepoint(successionMerge);
  registerWorkHandler(movementWork, (ctx, work) => reconcileMovement(ctx, work.payload));
  subscribe(movementApplied, { name: 'succession.reconcileMovement', handle: (ctx, event) => reactToMovement(ctx, event.data) });
  subscribe(movementCancelled, { name: 'succession.cancelMovement', async handle(ctx, event) {
    await cancel(ctx, movementWork, { key: `succession:${event.data.movementId}` });
  } });
}
