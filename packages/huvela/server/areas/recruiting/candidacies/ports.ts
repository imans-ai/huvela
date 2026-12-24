/**
 * Ports declared by operation group `candidacies` of the `recruiting` area. Re-exported by the
 * area's `ports.ts`.
 *
 * - `registerAdvanceDecisions`: whether a Candidacy holds a current Decision `advance_to_offer`
 *   (guard 2). The evaluation group records Decisions and answers it from its composition file;
 *   until it does, no Candidacy enters an `offer` stage by a move.
 * - `registerCandidateContacts`: the candidates' e-mails and phones, answered from the composition
 *   root by the people area's contact group.
 * - `registerOwnScorecards`: the Candidacies on which the viewer has submitted their own scorecard,
 *   after which an interviewer reads the team's notes. The evaluation group answers it from its
 *   composition file; until it does, nobody has.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface RehireAdvice {
  readonly warning: 'review_advised';
  readonly expiresOn: LocalDate;
}

type RehireAdviceReader = (ctx: OperationContext, input: { personId: Id }) => Promise<RehireAdvice | null>;

let readAdvice: RehireAdviceReader | undefined;

export function registerRehireAdvice(reader: RehireAdviceReader): () => void {
  readAdvice = reader;
  return () => {
    if (readAdvice === reader) readAdvice = undefined;
  };
}

export async function candidateRehireAdvice(ctx: OperationContext, personId: Id): Promise<RehireAdvice | null> {
  return readAdvice ? readAdvice(ctx, { personId }) : null;
}

export interface AdvanceDecisions {
  /** The Candidacies of `candidacyIds` with a current Decision to advance to the offer. */
  advanced(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>>;
}

let decisions: AdvanceDecisions | null = null;

/** Registers who answers guard 2; returns its unregistration, for tests. */
export function registerAdvanceDecisions(port: AdvanceDecisions): () => void {
  decisions = port;
  return () => {
    if (decisions === port) decisions = null;
  };
}

/** The Candidacies with a current Decision to advance; none while nobody answers. */
export async function advancedCandidacies(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (decisions === null || candidacyIds.length === 0) return new Set();
  return decisions.advanced(ctx, candidacyIds);
}

/** A candidate's personal e-mails and phones. */
export interface CandidateContacts {
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

/**
 * The contacts of candidates, read only after this area decided the viewer reads
 * `personal_identity` about the Candidacy (a recruiter). Answered from the composition root by the
 * people area's contact group; none while nobody answers.
 */
export interface CandidateContactsPort {
  contactsOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, CandidateContacts>>;
}

let contacts: CandidateContactsPort | null = null;

export function registerCandidateContacts(port: CandidateContactsPort): () => void {
  contacts = port;
  return () => {
    if (contacts === port) contacts = null;
  };
}

export async function candidateContacts(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, CandidateContacts>> {
  if (contacts === null || personIds.length === 0) return new Map();
  return contacts.contactsOf(ctx, personIds);
}

export interface OwnScorecards {
  /** The Candidacies of `candidacyIds` on which the viewer has submitted their own scorecard. */
  submitted(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>>;
}

let scorecards: OwnScorecards | null = null;

export function registerOwnScorecards(port: OwnScorecards): () => void {
  scorecards = port;
  return () => {
    if (scorecards === port) scorecards = null;
  };
}

export async function ownScorecardsSubmitted(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (scorecards === null || candidacyIds.length === 0) return new Set();
  return scorecards.submitted(ctx, candidacyIds);
}
