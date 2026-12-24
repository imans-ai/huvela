/**
 * Composition registration of operation group `moves` of the `journeys` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/journeys.ts`, in the group order.
 */
import { onGroupTransferConfirmed, onMovementApplied, onMovementCancelled, onReturnExpected } from '../../areas/journeys';
import { occupationalReturnExpected } from '../../areas/occupational-health';
import { registerKitReconciler } from '../../areas/journeys/ports';
import { kitDifferenceFor } from '../../areas/assets';
import { movementApplied, movementCancelled, relationshipConfirmed } from '../../areas/people';
import { subscribe } from '../../kernel/outbox';

const kitAdapter: Parameters<typeof registerKitReconciler>[0] = async (ctx, input) => (await kitDifferenceFor(ctx, input))
  .map(({ action, assetTypeName, quantity }) => ({ action, label: assetTypeName, quantity }));

export function register(): void {
  registerKitReconciler(kitAdapter);
  subscribe(movementApplied, { name: 'journeys.openFromMovement', handle: (ctx, event) => onMovementApplied(ctx, event.data) });
  subscribe(movementCancelled, { name: 'journeys.cancelFromMovement', handle: (ctx, event) => onMovementCancelled(ctx, event.data) });
  subscribe(relationshipConfirmed, { name: 'journeys.openFromGroupTransfer', handle: (ctx, event) => onGroupTransferConfirmed(ctx, event.data) });
  subscribe(occupationalReturnExpected, { name: 'journeys.openFromExpectedReturn', handle: (ctx, event) => onReturnExpected(ctx, event.data) });
}
