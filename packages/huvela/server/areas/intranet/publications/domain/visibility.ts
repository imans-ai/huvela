/**
 * The one visibility rule of the intranet: whether a subject Person may see a Publication. Pure:
 * the group's server reads (`visibleTo` in SQL, `canSee` for one target) gather the facts and call
 * this, so every read, count and notification decides the same way.
 *
 * The rule applies, in order:
 * 1. **Actor Stage**: `pre_hire` sees the Welcome Space only; `former` and a viewer linked to no
 *    Person see nothing.
 * 2. **Relationship Kind**: the built-in Spaces (the Company Space, the Welcome Space) admit
 *    employees, interns and officers; a Rule-bound Space admits whom its Audience matches.
 * 3. **Space access**: the Company Space if eligible; a Rule-bound Space if its Audience matches the
 *    subject now (read time: a transfer in sees what is still published, a transfer out stops).
 * 4. **Lifecycle**: published, from its publication instant, not expired; or, on the Official list
 *    only, expired less than 24 months ago (the Official archive).
 * 5. **Moderation**: a held, hidden or removed item only for its author and moderators, flagged.
 * 6. **The Publication's Audience**, matched now, or a Read Confirmation Request the subject holds
 *    for the version while still a worker (`confirmationHeld`).
 *
 * An Audience addresses; it never authorises: steps 1 to 5 apply whatever the Audience says.
 */
import { Instant, LocalDate } from '../../../../kernel/time';
import type { Lifecycle, ModerationState } from './model';

/** The Actor Stage of the subject (ADR 0081), or `unlinked` for a Host User linked to no Person. */
export const VIEWER_STAGES = ['worker', 'pre_hire', 'former', 'unlinked'] as const;
export type ViewerStage = (typeof VIEWER_STAGES)[number];

/** The kinds of Space. */
export const SPACE_KINDS = ['company', 'rule_bound', 'community', 'representatives_board', 'welcome'] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];

/** The Relationship Kinds the built-in Spaces admit; an Organization setting may add others later. */
export const BUILT_IN_SPACE_KINDS = ['employee', 'intern', 'officer'] as const;

/** How long an expired announcement stays on the Official list. */
export const OFFICIAL_ARCHIVE_MONTHS = 24;

/** The subject as the rule needs it. */
export interface Viewer {
  readonly stage: ViewerStage;
  /** The Relationship Kinds of the subject's relationships in force now. */
  readonly kinds: readonly string[];
}

/** One Space as the rule needs it, for one subject. */
export interface SpaceFacts {
  readonly kind: SpaceKind;
  /** For a Rule-bound Space (and for Communities and boards): the subject belongs now. */
  readonly member: boolean;
}

/** One Publication as the rule needs it, for one subject. */
export interface PublicationFacts {
  readonly lifecycle: Lifecycle;
  readonly moderation: ModerationState;
  readonly publishedAt: Instant | null;
  readonly expiresAt: Instant | null;
  /** The Publication has no Audience, or its Audience matches the subject now. */
  readonly addressed: boolean;
  /** The subject holds a Read Confirmation Request for this version. */
  readonly confirmationHeld?: boolean;
}

export interface ReadingFacts {
  /** The subject is the Publication's author or a moderator of its Space. */
  readonly authorOrModerator: boolean;
  /** The read is the Official list, which keeps its archive. */
  readonly official: boolean;
  readonly now: Instant;
}

export type VisibilityReason = 'stage' | 'relationship_kind' | 'space' | 'lifecycle' | 'expired' | 'moderation' | 'audience';

export type Visibility
  = | { readonly visible: true; readonly archived: boolean; readonly flagged: boolean }
    | { readonly visible: false; readonly reason: VisibilityReason };

const refused = (reason: VisibilityReason): Visibility => ({ visible: false, reason });

/** Steps 1 to 3: whether the subject may read the Space at all. */
export function spaceOpen(viewer: Viewer, space: SpaceFacts): VisibilityReason | null {
  if (viewer.stage === 'unlinked' || viewer.stage === 'former') return 'stage';
  if (viewer.stage === 'pre_hire') return space.kind === 'welcome' ? null : 'stage';
  if (space.kind === 'company' || space.kind === 'welcome') {
    return viewer.kinds.some(kind => (BUILT_IN_SPACE_KINDS as readonly string[]).includes(kind)) ? null : 'relationship_kind';
  }
  return space.member ? null : 'space';
}

/** The end of the Official archive of an announcement that expires at `expiresAt`. */
export function officialArchiveEnd(expiresAt: Instant): Instant {
  const date = LocalDate.addMonths(LocalDate.parse(expiresAt.slice(0, 10)), OFFICIAL_ARCHIVE_MONTHS);
  return Instant.parse(`${date}${expiresAt.slice(10)}`);
}

/** Whether a Publication has expired at `now`. */
export function expired(expiresAt: Instant | null, now: Instant): boolean {
  return expiresAt !== null && !Instant.isAfter(expiresAt, now);
}

/** Steps 4 to 6, once the Space is open. */
export function publicationOpen(publication: PublicationFacts, reading: ReadingFacts): Visibility {
  if (publication.lifecycle !== 'published') return refused('lifecycle');
  if (publication.publishedAt === null || Instant.isAfter(publication.publishedAt, reading.now)) return refused('lifecycle');
  let archived = false;
  if (publication.expiresAt !== null && expired(publication.expiresAt, reading.now)) {
    if (!reading.official || !Instant.isAfter(officialArchiveEnd(publication.expiresAt), reading.now)) return refused('expired');
    archived = true;
  }
  const flagged = publication.moderation !== 'clear';
  if (flagged && !reading.authorOrModerator) return refused('moderation');
  if (!publication.addressed && !publication.confirmationHeld) return refused('audience');
  return { visible: true, archived, flagged };
}

/** The whole rule for one subject and one Publication. */
export function decideVisibility(input: { readonly viewer: Viewer; readonly space: SpaceFacts; readonly publication: PublicationFacts } & ReadingFacts): Visibility {
  const closed = spaceOpen(input.viewer, input.space);
  if (closed) return refused(closed);
  return publicationOpen(input.publication, input);
}
