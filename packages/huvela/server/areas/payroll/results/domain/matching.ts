/**
 * The matching queue and reconciliation of a level-1 result as pure rules. No I/O.
 *
 * - A file is proposed for the one member of the run's frozen Input Set whose Registration Number
 *   appears in its name as a whole token (leading zeros ignored). No member or several members:
 *   the file goes to quarantine. A proposal is never published as it stands: a person confirms it.
 *   Huvela reads no text layer of a PDF, so the Legal Entity, CPF, period and kind of a file are
 *   what the person confirming it checks on the page.
 * - Reconciliation at level 1 compares the population: a member with no matched file is a
 *   `missing` variance, a matched relationship outside the set is `unexpected`. Without control
 *   totals no amount is compared; the comparison is unavailable, never zero.
 * - A result is accepted only when nothing is quarantined or unconfirmed and every variance is
 *   resolved, none of them sent back to the processor.
 */
import type { MatchState, StatementKind, VarianceKind, VarianceResolution } from '../schema';

/** The statement kind a run's documents are by default. */
export function defaultKind(runKind: string): StatementKind {
  if (runKind === 'thirteenth_first' || runKind === 'thirteenth_second') return 'thirteenth_statement';
  if (runKind === 'vacation') return 'vacation_receipt';
  if (runKind === 'termination') return 'termination_statement';
  return 'payslip';
}

export interface Member {
  readonly relationshipId: string;
  readonly personId: string;
  readonly registrationNumber: string | null;
}

const significant = (value: string): string => value.replace(/^0+(?=.)/, '');

/** Periods written in a file name (`2026-10`, `202610`, `10-2026`), left out before matching so that `10` is never a Registration Number there. */
const PERIODS = [/(?<![A-Za-z0-9])(?:19|20)\d{2}[-_.]?(?:0[1-9]|1[0-2])(?![A-Za-z0-9])/g, /(?<![A-Za-z0-9])(?:0[1-9]|1[0-2])[-_.]?(?:19|20)\d{2}(?![A-Za-z0-9])/g];

/** The members whose Registration Number appears in a file name as a whole token, a period in the name aside. */
export function proposeByName<M extends Member>(fileName: string, members: readonly M[]): M[] {
  const stem = PERIODS.reduce((text, pattern) => text.replace(pattern, ' '), fileName.replace(/\.[a-z0-9]+$/i, ''));
  return members.filter((member) => {
    const number = member.registrationNumber?.trim() ?? '';
    if (number === '') return false;
    const escaped = significant(number).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![A-Za-z0-9])0*${escaped}(?![A-Za-z0-9])`, 'i').test(stem);
  });
}

/** Why a file found no single proposal. */
export type QuarantineReason = 'no_match' | 'ambiguous';

/** The proposal for one file: a member, or quarantine with its reason. */
export function proposalFor<M extends Member>(fileName: string, members: readonly M[]): { member: M } | { quarantine: QuarantineReason } {
  const found = proposeByName(fileName, members);
  const [only] = found;
  if (found.length === 1 && only) return { member: only };
  return { quarantine: found.length === 0 ? 'no_match' : 'ambiguous' };
}

export interface WantedVariance {
  readonly kind: VarianceKind;
  readonly relationshipId: string;
  readonly personId: string;
}

/**
 * The variances a result version has from its matches: members with no proposed or confirmed
 * file (`missing`), and relationships matched that are not members (`unexpected`).
 */
export function wantedVariances(members: readonly Member[], matched: readonly { relationshipId: string; personId: string }[]): WantedVariance[] {
  const memberIds = new Set(members.map(member => member.relationshipId));
  const matchedIds = new Set(matched.map(item => item.relationshipId));
  const missing = members.filter(member => !matchedIds.has(member.relationshipId))
    .map(member => ({ kind: 'missing' as const, relationshipId: member.relationshipId, personId: member.personId }));
  const seen = new Set<string>();
  const unexpected: WantedVariance[] = [];
  for (const item of matched) {
    if (memberIds.has(item.relationshipId) || seen.has(item.relationshipId)) continue;
    seen.add(item.relationshipId);
    unexpected.push({ kind: 'unexpected', relationshipId: item.relationshipId, personId: item.personId });
  }
  return [...missing, ...unexpected];
}

export const ACCEPTANCE_BLOCKERS = ['quarantine_pending', 'matches_unconfirmed', 'variances_open', 'variances_sent_back'] as const;
export type AcceptanceBlocker = (typeof ACCEPTANCE_BLOCKERS)[number];

/** What still stops a result version from being accepted, in a fixed order. */
export function acceptanceBlockers(input: { matches: readonly MatchState[]; variances: readonly (VarianceResolution | null)[] }): AcceptanceBlocker[] {
  const out: AcceptanceBlocker[] = [];
  if (input.matches.includes('quarantined')) out.push('quarantine_pending');
  if (input.matches.includes('proposed')) out.push('matches_unconfirmed');
  if (input.variances.includes(null)) out.push('variances_open');
  if (input.variances.includes('sent_back')) out.push('variances_sent_back');
  return out;
}
