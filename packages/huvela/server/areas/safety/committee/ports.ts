/**
 * Ports declared by operation group `committee` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface CommitteeSizing {
  kind: 'committee' | 'representative';
  holders: number;
  substitutes: number;
}

export interface ElectionCalendar {
  call: LocalDate;
  nominationsOpen: LocalDate;
  nominationsClose: LocalDate;
  vote: LocalDate;
  takesOffice: LocalDate;
}

export interface BallotTally {
  eligible: number;
  /** Cumulative turnout on each successive day. */
  turnout: readonly number[];
  votes: readonly number[];
}

export interface CommitteeRules {
  version: string;
  size(grade: number, headcount: number): CommitteeSizing | null;
  calendar(previousTermEnd: LocalDate): ElectionCalendar;
  voterEligible(relationshipKind: string): boolean;
  candidacyAllowed(relationshipKind: string, consecutiveTerms: number): boolean;
  validateTally(tally: BallotTally): boolean;
  protectionWindow(input: { candidacy: LocalDate; election: LocalDate; termEnd: LocalDate; elected: boolean }): { from: LocalDate; until: LocalDate };
}

export const committeePack = definePort<{ rules?: CommitteeRules }>({
  name: 'safety.committee', statutory: false, labelKey: 'huvela.safety.nav.committee',
});

/** Secret voting happens outside Huvela. This port accepts only an aggregate, never individual votes. */
export const electionBallot = {
  kind: 'manual',
  tally(rules: CommitteeRules, roll: readonly Id[], turnout: readonly number[], votes: readonly { relationshipId: Id; count: number }[]) {
    return rules.validateTally({ eligible: roll.length, turnout, votes: votes.map(entry => entry.count) });
  },
} as const;
