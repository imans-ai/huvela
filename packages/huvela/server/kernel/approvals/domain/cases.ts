/**
 * The safety rules of an Approval Case as pure functions (ADR 0007):
 *
 * - `planStage`: who decides a stage once its seats are resolved. Nobody decides their own request
 *   (the requester and the subject's Persons are excluded), nor does a person the case excludes; a
 *   stage whose quorum cannot be met goes to the fallback holder; when the fallback holder is the
 *   requester alone, the stage is decided under the recorded sole-authority exception, never on a
 *   stage a Country Pack requires nor for a request type that switches it off; otherwise it blocks.
 *   A stage never approves itself.
 * - `exclusionOf`: whether, and why, a candidate may not decide.
 * - `stageOutcome`: a stage's verdict from its decisions and quorum.
 * - `substituteCovers`: whether a Substitute may decide for an approver on a day and request type.
 * - `partitionBatch`: whether one route covers every member of a batch, or the groups that can.
 * - `amendmentOf`: whether a new revision restarts the route.
 * - `sameExclusions`: whether two sets of excluded persons are the same.
 */
import type { Id } from '../../ids';
import type { LocalDate } from '../../time';
import type { Facts, Quorum } from './routes';

/** Someone who may decide: a Person (from the people rules), a Host User (a Grant holder), or both when they are linked. */
export interface Candidate {
  readonly personId: Id | null;
  readonly userId: string | null;
}

/**
 * Who may never decide a case: the requester and the Persons the request is about (`userIds`,
 * `personIds`), and the persons the area excluded when it opened the case or its Request Type
 * computes from the subject and revision (`declaredPersonIds`).
 */
export interface Exclusions {
  readonly userIds: readonly string[];
  readonly personIds: readonly Id[];
  readonly declaredPersonIds: readonly Id[];
}

/**
 * Why a candidate may not decide: `own_request` for the requester and the Persons the request is
 * about, `excluded_person` for a person the case excludes; `null` when they may.
 */
export function exclusionOf(candidate: Candidate, exclusions: Exclusions): 'own_request' | 'excluded_person' | null {
  if (candidate.userId !== null && exclusions.userIds.includes(candidate.userId)) return 'own_request';
  if (candidate.personId === null) return null;
  if (exclusions.personIds.includes(candidate.personId)) return 'own_request';
  return exclusions.declaredPersonIds.includes(candidate.personId) ? 'excluded_person' : null;
}

export const isExcluded = (candidate: Candidate, exclusions: Exclusions): boolean => exclusionOf(candidate, exclusions) !== null;

const sameCandidate = (a: Candidate, b: Candidate) =>
  (a.personId !== null && a.personId === b.personId) || (a.userId !== null && a.userId === b.userId);

/** The candidates nobody excluded, each once. */
export function eligible(candidates: readonly Candidate[], exclusions: Exclusions): Candidate[] {
  const kept: Candidate[] = [];
  for (const candidate of candidates) {
    if (candidate.personId === null && candidate.userId === null) continue;
    if (isExcluded(candidate, exclusions)) continue;
    if (kept.some(other => sameCandidate(other, candidate))) continue;
    kept.push(candidate);
  }
  return kept;
}

/** How many seats a quorum needs out of `seats`. */
export function seatsNeeded(quorum: Quorum, seats: number): number {
  if (quorum.kind === 'all') return seats;
  if (quorum.kind === 'any') return Math.min(1, seats);
  return quorum.count;
}

/** Whether a stage with these seat sizes can reach its quorum: every needed seat must have someone in it. */
export function decidable(quorum: Quorum, seatSizes: readonly number[]): boolean {
  if (seatSizes.length === 0) return false;
  const filled = seatSizes.filter(size => size > 0).length;
  if (quorum.kind === 'all') return filled === seatSizes.length;
  return filled >= seatsNeeded(quorum, seatSizes.length);
}

export type StagePlan
  = | { readonly kind: 'seats'; readonly seats: readonly (readonly Candidate[])[] }
    | { readonly kind: 'fallback'; readonly candidates: readonly Candidate[] }
    | { readonly kind: 'sole_authority'; readonly candidate: Candidate }
    | { readonly kind: 'blocked' };

export interface StagePlanInput {
  readonly quorum: Quorum;
  /** Every seat's resolved candidates, before exclusions. */
  readonly seats: readonly (readonly Candidate[])[];
  /** The fallback holder's resolved candidates, before exclusions. */
  readonly fallback: readonly Candidate[];
  readonly exclusions: Exclusions;
  /** The requester, when known. */
  readonly requester: Candidate | null;
  /** Whether the request type allows the sole-authority exception (a change request about oneself does not). */
  readonly soleAuthority: boolean;
  /** Whether a Country Pack requires the stage: then the exception never applies. */
  readonly packRequired: boolean;
}

/** Who decides a stage (see the module comment). */
export function planStage(input: StagePlanInput): StagePlan {
  const seats = input.seats.map(seat => eligible(seat, input.exclusions));
  if (decidable(input.quorum, seats.map(seat => seat.length))) return { kind: 'seats', seats };
  const fallback = eligible(input.fallback, input.exclusions);
  if (fallback.length > 0) return { kind: 'fallback', candidates: fallback };
  const requester = input.requester;
  const onlyRequester = requester !== null
    && input.fallback.length > 0
    && input.fallback.every(candidate => sameCandidate(candidate, requester));
  if (onlyRequester && input.soleAuthority && !input.packRequired) return { kind: 'sole_authority', candidate: requester };
  return { kind: 'blocked' };
}

/** The outcomes of a decision. */
export const OUTCOMES = ['approved', 'rejected', 'returned'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/**
 * A stage's verdict: one rejection rejects the case and one return returns it; otherwise it is
 * approved once the quorum's number of distinct seats approved, and pending until then.
 */
export function stageOutcome(quorum: Quorum, seatCount: number, decisions: readonly { seat: number; outcome: Outcome }[]): Outcome | 'pending' {
  if (decisions.some(item => item.outcome === 'rejected')) return 'rejected';
  if (decisions.some(item => item.outcome === 'returned')) return 'returned';
  const approved = new Set(decisions.filter(item => item.outcome === 'approved').map(item => item.seat)).size;
  return approved >= seatsNeeded(quorum, seatCount) && approved > 0 ? 'approved' : 'pending';
}

export interface SubstituteFacts {
  readonly approverPersonId: Id;
  readonly substitutePersonId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** `null`: every request type. */
  readonly requestTypes: readonly string[] | null;
  readonly ended: boolean;
}

/** Whether a Substitute may decide for `approverPersonId` on `on` for a request type. */
export function substituteCovers(substitute: SubstituteFacts, input: { approverPersonId: Id; requestType: string; on: LocalDate }): boolean {
  return !substitute.ended
    && substitute.approverPersonId === input.approverPersonId
    && substitute.from <= input.on
    && input.on <= substitute.to
    && (substitute.requestTypes === null || substitute.requestTypes.includes(input.requestType));
}

/**
 * Whether one holder covers every member of a batch; when none does, the groups single routes can
 * cover, each the largest set of members that share a holder, found greedily in the given order. A
 * member nobody covers is a group of its own.
 */
export function partitionBatch(members: readonly { id: Id; holders: ReadonlySet<string> }[]): { coverable: boolean; groups: Id[][] } {
  const groups: { ids: Id[]; holders: Set<string> }[] = [];
  for (const member of members) {
    const group = groups.find(item => item.holders.size > 0 && [...item.holders].some(holder => member.holders.has(holder)));
    if (group) {
      group.ids.push(member.id);
      group.holders = new Set([...group.holders].filter(holder => member.holders.has(holder)));
    }
    else {
      groups.push({ ids: [member.id], holders: new Set(member.holders) });
    }
  }
  const coverable = groups.length === 1 && groups[0]!.holders.size > 0;
  return { coverable, groups: groups.map(group => group.ids) };
}

/** What a new revision of the request does to an open case. */
export type Amendment = 'same' | 'members_removed' | 'material';

function sameFacts(a: Facts, b: Facts): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => (a[key] ?? null) === (b[key] ?? null));
}

/** Whether two sets of excluded persons hold the same people, in any order. */
export function sameExclusions(a: readonly Id[], b: readonly Id[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(item => right.has(item));
}

/** A revision of the request as the amendment rule reads it. */
export interface AmendmentSide {
  readonly revision: string;
  readonly facts: Facts;
  readonly members: readonly Id[] | null;
  /** Absent: none. */
  readonly excludedPersons?: readonly Id[];
}

/**
 * Whether a revision restarts the route. Removing members of a batch keeps the decisions; adding a
 * member, changing a fact, changing who is excluded or any other new revision is material.
 */
export function amendmentOf(previous: AmendmentSide, next: AmendmentSide): Amendment {
  if (!sameExclusions(previous.excludedPersons ?? [], next.excludedPersons ?? [])) return 'material';
  const factsKept = sameFacts(previous.facts, next.facts);
  if (previous.members && next.members) {
    const added = next.members.some(id => !previous.members!.includes(id));
    const removed = previous.members.some(id => !next.members!.includes(id));
    if (factsKept && !added && removed) return 'members_removed';
    if (factsKept && !added && !removed && previous.revision === next.revision) return 'same';
    return 'material';
  }
  return factsKept && previous.revision === next.revision ? 'same' : 'material';
}
