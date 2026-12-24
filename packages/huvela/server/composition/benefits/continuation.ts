/**
 * Composition registration of operation group `continuation` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { continuationDeadline, continuationKind, onContinuationDeadline, onTermination } from '../../areas/benefits';
import { movementApplied } from '../../areas/people';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register(continuationKind, 'benefits');
  registerWorkHandler(continuationDeadline, onContinuationDeadline);
  subscribe(movementApplied, { name: 'benefits.openContinuationOnTermination', async handle(ctx, { data }) {
    if (data.type === 'termination') await onTermination(ctx, { movementId: data.movementId, personId: data.personId,
      legalEntityId: data.legalEntityId, relationshipId: data.relationshipId, endedOn: data.effectiveDate });
  } });
}
