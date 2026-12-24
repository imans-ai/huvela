/**
 * The Working-time Arrangement Timeline (ADR 0006, ADR 0015): every row has a Movement (or an
 * Import Run) as origin, written only through the `worktime.arrangement` fact group. Its audit events are found
 * by relationship (the people area anchors the Person and Legal Entity on its own Timelines; this
 * area reads them through the people port when it has them).
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type SubjectAnchors, defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { worktimeArrangement } from './schema';

async function anchors(ctx: OperationContext, relationshipId: Id): Promise<SubjectAnchors> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  return { employmentRelationshipId: relationshipId, ...(facts ? { personId: facts.personId, legalEntityId: facts.legalEntityId } : {}) };
}

/** Audit actions `worktime.arrangement.changed` and `.corrected`. */
export const arrangementTimeline = defineTimeline({
  name: 'worktime.arrangement',
  table: worktimeArrangement,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});
