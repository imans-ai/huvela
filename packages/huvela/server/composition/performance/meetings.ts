/**
 * Composition registration of operation group `meetings` of the `performance` area: its subject
 * kinds, its subscription to `people.management.changed.v1` and the due work of a future-dated
 * change (`registerMeetings`), the Involvement Rule `performance.series_participant` (ADR 0104:
 * both Persons read the series they are in), and the agenda reference resolver of reviews (a
 * reference to a review shows its cycle to a viewer who may read the review). Run at boot by
 * `server/composition/performance.ts`, in the group order, after `reviews` registered
 * `huvela.performance.participate`.
 */
import {
  PERFORMANCE_PARTICIPATE, type ReviewRole, SERIES_PARTICIPANT_CLASSES, SERIES_PARTICIPANT_RULE, oneOnOneSeriesKind, registerMeetings, review, seriesParticipantMembers,
} from '../../areas/performance';
import { registerAgendaReference } from '../../areas/performance/ports';
import { registerInvolvementRule } from '../../kernel/access';
import { HuvelaError } from '../../kernel/errors';
import type { Id } from '../../kernel/ids';

/** Where each role opens a review; a manager higher up the line has no page for it. */
const REVIEW_PAGES: Partial<Record<ReviewRole, string>> = {
  reviewee: '/huvela/me/performance/reviews/',
  reviewing_manager: '/huvela/team/performance/reviews/',
  line_manager: '/huvela/team/performance/reviews/',
  hr: '/huvela/performance/reviews/',
};

export function register(): void {
  registerMeetings();
  registerInvolvementRule({
    id: SERIES_PARTICIPANT_RULE,
    subjectKind: oneOnOneSeriesKind,
    roles: { participant: [...SERIES_PARTICIPANT_CLASSES] },
    capabilities: [PERFORMANCE_PARTICIPATE],
    members: seriesParticipantMembers,
  });
  registerAgendaReference('review', async (ctx, ids) => {
    const found = new Map<Id, { label: string; href: string | null }>();
    for (const reviewId of new Set(ids)) {
      try {
        const view = await review(ctx, { reviewId });
        const page = REVIEW_PAGES[view.role] ?? null;
        found.set(reviewId, { label: view.cycle.name, href: page ? `${page}${reviewId}` : null });
      }
      catch (error) {
        if (!HuvelaError.is(error) || (error.code !== 'not_found' && error.code !== 'no_access' && error.code !== 'no_permission')) throw error;
      }
    }
    return found;
  });
}
