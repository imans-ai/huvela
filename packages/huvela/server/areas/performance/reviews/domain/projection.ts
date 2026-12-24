/**
 * The role × stage × template projection of a review (ADR 0104): which
 * parts of a `ReviewView` one reader gets. Pure; the privacy-critical table of the area. The access
 * module has already decided that the reader reaches the review and its Data Classes; this decides
 * what of it the reader's role sees at the review's stage.
 *
 * - The reviewee sees the stage and their own form while it runs, and from release the Result
 *   Document and its acknowledgement. Never the Computed Value, the raters' list or the manager's
 *   answers before release (they are in the document).
 * - The Reviewing Manager sees their own answers, who answered, the reviewee's self answers and the
 *   Computed Value from the Conclusion on (the manager's ratings stay independent evidence), writes
 *   the Conclusion while concluding, releases when ready.
 * - A line manager who is not the Reviewing Manager sees the stage, and the Result Summary after
 *   release. A manager higher up the line sees the stage only (progress, no content).
 * - HR (a Grant with `performance`) sees submitted answers, who answered, the Computed Value from
 *   the Conclusion on, the Conclusion and everything released.
 * - A development-only template has no Computed Value and no rating for anyone.
 */
import type { ReviewState } from '../../cycles/schema';

export const REVIEW_ROLES = ['reviewee', 'reviewing_manager', 'line_manager', 'upper_manager', 'hr'] as const;
export type ReviewRole = (typeof REVIEW_ROLES)[number];

export const REVIEW_PARTS = [
  'stage', 'own_form', 'self_answers', 'manager_answers', 'raters', 'computed', 'conclusion', 'conclusion_form', 'release', 'result_document', 'result_summary',
  'acknowledgement',
] as const;
export type ReviewPart = (typeof REVIEW_PARTS)[number];

export interface ProjectionFacts {
  readonly role: ReviewRole;
  readonly state: ReviewState;
  /** No overall section in the template. */
  readonly developmentOnly: boolean;
  /** The reviewee's self form was submitted (and not returned). */
  readonly selfSubmitted: boolean;
  /** The manager's form was submitted (and not returned). */
  readonly managerSubmitted: boolean;
  /** A Conclusion revision exists and was not voided. */
  readonly concluded: boolean;
}

const AFTER_INPUT: readonly ReviewState[] = ['concluding', 'calibrating', 'ready', 'released'];
const RUNNING: readonly ReviewState[] = ['pending', 'nominating', 'collecting', 'concluding', 'calibrating', 'ready'];

/** The parts of a review one reader sees. */
export function projectReview(facts: ProjectionFacts): ReadonlySet<ReviewPart> {
  const parts = new Set<ReviewPart>(['stage']);
  const released = facts.state === 'released';
  const afterInput = AFTER_INPUT.includes(facts.state);
  const computed = !facts.developmentOnly && afterInput;
  switch (facts.role) {
    case 'reviewee':
      if (RUNNING.includes(facts.state)) parts.add('own_form');
      if (released) {
        parts.add('result_document');
        parts.add('acknowledgement');
      }
      break;
    case 'reviewing_manager':
      parts.add('manager_answers');
      parts.add('raters');
      if (afterInput && facts.selfSubmitted) parts.add('self_answers');
      if (computed) parts.add('computed');
      if (facts.concluded || released) parts.add('conclusion');
      if (facts.state === 'concluding') parts.add('conclusion_form');
      if (facts.state === 'ready') parts.add('release');
      if (released) {
        parts.add('result_document');
        parts.add('acknowledgement');
      }
      break;
    case 'line_manager':
      if (released) parts.add('result_summary');
      break;
    case 'upper_manager':
      break;
    case 'hr':
      parts.add('raters');
      if (facts.selfSubmitted) parts.add('self_answers');
      if (facts.managerSubmitted) parts.add('manager_answers');
      if (computed) parts.add('computed');
      if (facts.concluded || released) parts.add('conclusion');
      if (facts.state === 'ready') parts.add('release');
      if (released) {
        parts.add('result_document');
        parts.add('acknowledgement');
      }
      break;
  }
  return parts;
}
