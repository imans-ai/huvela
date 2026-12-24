/**
 * The wire types of the `cycles` routes (`/api/huvela/ui/performance/cycles`), mirrored from the
 * server so the client imports nothing of it (ADR 0010).
 */
import type { LocalizedText, ReviewFlag, ReviewState } from '../reviews/types';

export const CYCLE_STATES = ['draft', 'scheduled', 'running', 'closed', 'cancelled'] as const;
export type CycleState = (typeof CYCLE_STATES)[number];

export interface CycleSchedule {
  readonly answeringDue: string;
  readonly answeringCutoff: string;
  readonly conclusionDue: string;
  readonly releaseFrom: string;
  readonly releaseUntil: string;
}

/** A relationship predicate of the people port, as far as the screens build one. */
export type CyclePredicate
  = | { readonly kind: 'legal_entity'; readonly values: readonly string[] }
    | { readonly kind: 'unit'; readonly values: readonly string[]; readonly descendants: boolean }
    | { readonly kind: string; readonly values?: readonly string[] };

export interface EligibilityRule {
  readonly predicates: readonly CyclePredicate[];
  readonly admittedOnOrBefore?: string | null;
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

/** `GET cycles`, `GET cycles/[cycleId]`. */
export interface CycleView {
  readonly id: string;
  readonly name: string;
  readonly origin: 'calendar' | 'programme' | 'ad_hoc';
  readonly state: CycleState;
  readonly version: number;
  readonly template: { readonly id: string; readonly versionId: string; readonly number: number; readonly name: LocalizedText; readonly developmentOnly: boolean };
  readonly period: { readonly from: string; readonly to: string };
  readonly referenceDate: string;
  readonly schedule: CycleSchedule;
  readonly timeZone: string;
  readonly rule: EligibilityRule;
  readonly launchedAt: string | null;
  /** A programme's cycle: its programme and the anchor month it gathers. */
  readonly programme: { readonly id: string; readonly anchorMonth: string } | null;
  readonly counts: Readonly<Partial<Record<ReviewState, number>>>;
  readonly total: number;
}

export type PopulationWarning = 'no_user_account' | 'no_reviewing_manager';
export type PopulationExclusion = 'excluded' | 'admitted_after' | 'not_in_force';

/** `POST cycles/population`, `GET cycles/[cycleId]/population`. */
export interface PopulationPreview {
  readonly referenceDate: string;
  readonly hash: string;
  readonly included: readonly { readonly relationshipId: string; readonly personId: string; readonly displayName: string; readonly matched: readonly string[]; readonly warnings: readonly PopulationWarning[] }[];
  readonly excluded: readonly { readonly relationshipId: string; readonly personId: string; readonly displayName: string; readonly reason: PopulationExclusion }[];
  readonly counts: { readonly included: number; readonly excluded: number; readonly noUserAccount: number; readonly noReviewingManager: number };
}

/** `GET cycles/[cycleId]/reviews`. */
export interface CycleReviewRow {
  readonly id: string;
  readonly personId: string;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly displayName: string;
  readonly reviewingManager: string | null;
  readonly state: ReviewState | null;
  readonly flags: readonly ReviewFlag[];
  readonly selfState: string | null;
  readonly managerState: string | null;
  /** A programme's review: the anchor date it was enrolled for and the day it opens. */
  readonly anchor: { readonly date: string; readonly opensOn: string | null } | null;
}

/** The body of `POST cycles` and `PATCH cycles/[cycleId]`. */
export interface CycleDraftBody {
  readonly name: string;
  readonly templateVersionId: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly referenceDate: string;
  readonly schedule: { readonly answeringDue: string; readonly conclusionDue: string; readonly releaseFrom: string; readonly releaseUntil: string };
  readonly rule: EligibilityRule;
}
