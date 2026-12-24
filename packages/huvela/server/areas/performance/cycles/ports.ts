/**
 * Ports declared by operation group `cycles` of the `performance` area. Re-exported by the area's
 * `ports.ts`.
 *
 * - **The `ReviewAnchor` registry** (`registerReviewAnchor`): the anchors a Review Programme may
 *   enrol on. Each says which occurrences a relationship has (a key unique per relationship and a
 *   date), whether a pending review follows a move of its occurrence (`followsMoves`: the trial
 *   term, when an extension gives a new end), and checks its parameters. The core anchors
 *   `admission`, `anniversary` and `trial_term_end` are registered from the group's composition
 *   file; a pack may register another. Codes are snake_case.
 * - **Trial terms** (`serveProgrammeTrialTerms`): the trial term the contract terms carry on a date,
 *   which the `trial_term_end` anchor reads; served by the people area from the composition file
 *   (this group never reads its tables), `unknown` while nobody serves it. Each serving returns the
 *   previous one's restoration, so a test can put a fake in its place.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { AnchorOccurrence } from './domain/anchors';

export type { AnchorOccurrence } from './domain/anchors';

/** What an anchor knows of a relationship: its admission date and today, in its Legal Entity's zone. */
export interface AnchorInput {
  readonly relationshipId: Id;
  readonly start: LocalDate;
  readonly today: LocalDate;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface ReviewAnchor {
  /** snake_case, unique in the registry. */
  readonly code: string;
  readonly labelKey: string;
  /** Whether a pending review follows its occurrence to a new one when the old one is gone. */
  readonly followsMoves: boolean;
  /** The parameters as stored, or `null` when they are not valid for this anchor. */
  parameters(input: unknown): Readonly<Record<string, unknown>> | null;
  /** The occurrences of the relationship known today, or `unknown` when a fact they need is not known. */
  occurrences(ctx: OperationContext, input: AnchorInput): Promise<readonly AnchorOccurrence[] | 'unknown'>;
}

const ANCHOR_CODE = /^[a-z][a-z0-9_]{0,39}$/;
const anchors = new Map<string, ReviewAnchor>();

/** Registers an anchor; the same code again replaces it. Returns the restoration, for tests. */
export function registerReviewAnchor(anchor: ReviewAnchor): () => void {
  if (!ANCHOR_CODE.test(anchor.code)) throw new Error(`A review anchor code is snake_case, not "${anchor.code}"`);
  const previous = anchors.get(anchor.code);
  anchors.set(anchor.code, anchor);
  return () => {
    if (previous) anchors.set(anchor.code, previous);
    else anchors.delete(anchor.code);
  };
}

/** The anchor of a code, or `null` when none is registered. */
export const reviewAnchor = (code: string): ReviewAnchor | null => anchors.get(code) ?? null;

/** Every registered anchor, by code. */
export const reviewAnchors = (): readonly ReviewAnchor[] => [...anchors.values()].sort((a, b) => a.code.localeCompare(b.code));

export interface ProgrammeTrialTerm {
  readonly end: LocalDate;
  /** 1 for the first term, 2 after one extension. */
  readonly sequence: number;
}

export interface ProgrammeTrialTermsPort {
  trialOn(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<ProgrammeTrialTerm | null | 'unknown'>;
}

let trialTerms: ProgrammeTrialTermsPort | null = null;

export function serveProgrammeTrialTerms(port: ProgrammeTrialTermsPort): () => void {
  const previous = trialTerms;
  trialTerms = port;
  return () => {
    trialTerms = previous;
  };
}

/** The trial term on a date; `unknown` while nobody serves the port. */
export async function programmeTrialOn(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<ProgrammeTrialTerm | null | 'unknown'> {
  return trialTerms ? trialTerms.trialOn(ctx, input) : 'unknown';
}
