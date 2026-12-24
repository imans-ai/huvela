/**
 * Composition registration of operation group `transport` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { onTransportContextChanged, transportKind } from '../../areas/benefits';
import { movementApplied } from '../../areas/people';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';

export function register(): void {
  subjectKinds.register(transportKind, 'benefits');
  subscribe(movementApplied, { name: 'benefits.transportContextChanged', async handle(ctx, { data }) {
    if (data.factGroups.includes('work_setting')) await onTransportContextChanged(ctx, data.relationshipId, data.effectiveDate);
  } });
}
