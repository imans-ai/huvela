/**
 * The Absence Timeline (ADR 0030): one Timeline per Employment Relationship whose value on every
 * date is present, away (with the segment) or partly away. Its audit events are anchored to the
 * relationship's Person and Legal Entity through the people port. Only the group's writer
 * (`./writer.ts`) writes it.
 */
import { people } from '../../../kernel/people-port';
import { defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { timeOffAbsenceState } from './schema';

export const ABSENCE_TIMELINE = 'time-off.absence_state';

export const absenceTimeline = defineTimeline({
  name: ABSENCE_TIMELINE,
  table: timeOffAbsenceState,
  subject: relationshipKind,
  anchors: async (ctx, subjectId) => {
    const facts = await people(ctx).employment(ctx, { relationshipId: subjectId });
    if (!facts) return { employmentRelationshipId: subjectId };
    return { legalEntityId: facts.legalEntityId, personId: facts.personId, employmentRelationshipId: subjectId };
  },
});
