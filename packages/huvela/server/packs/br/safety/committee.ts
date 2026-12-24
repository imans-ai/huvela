/**
 * The Brazil Country Pack's implementation of the `safety.committee` port.
 */
import { type CommitteeRules, committeePack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';

// NR-5 Quadro I, Portaria MTP 4.219/2022; see compliance-br/sst-saude-e-seguranca.md §3.3.
// Per representation, before sector-specific exceptions; specialist validation gates release.
const bands = [19, 29, 50, 80, 100, 120, 140, 300, 500, 1000, 2500, 5000, 10000];
const seats: Record<number, readonly [readonly number[], readonly number[]]> = {
  1: [[0, 0, 0, 0, 1, 1, 1, 1, 2, 4, 5, 6, 8], [0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 4, 5, 6]],
  2: [[0, 0, 0, 1, 1, 2, 2, 3, 4, 5, 6, 8, 10], [0, 0, 0, 1, 1, 1, 1, 2, 3, 4, 5, 6, 8]],
  3: [[0, 1, 1, 2, 2, 2, 3, 4, 5, 6, 8, 10, 12], [0, 1, 1, 1, 1, 1, 2, 2, 4, 4, 6, 8, 8]],
  4: [[0, 1, 2, 3, 3, 4, 4, 4, 5, 6, 9, 11, 13], [0, 1, 1, 2, 2, 2, 2, 3, 4, 5, 7, 8, 10]],
};

export const committeeRules: CommitteeRules = {
  version: 'nr5-4219-2022',
  size(grade, headcount) {
    const row = seats[grade];
    if (!row || !Number.isSafeInteger(headcount) || headcount < 0) return null;
    const index = headcount > 10000 ? bands.length - 1 : bands.findIndex(upper => headcount <= upper);
    const extra = Math.floor(Math.max(0, headcount - 10000) / 2500) * (grade < 3 ? 1 : 2);
    const holders = (row[0][index] ?? 0) + extra;
    const substitutes = (row[1][index] ?? 0) + extra;
    return { kind: holders ? 'committee' : 'representative', holders, substitutes };
  },
  calendar(previousTermEnd) {
    return {
      call: LocalDate.addDays(previousTermEnd, -60),
      nominationsOpen: LocalDate.addDays(previousTermEnd, -46),
      nominationsClose: LocalDate.addDays(previousTermEnd, -31),
      vote: LocalDate.addDays(previousTermEnd, -30),
      takesOffice: LocalDate.addDays(previousTermEnd, 1),
    };
  },
  voterEligible: kind => kind === 'employee' || kind === 'apprentice',
  candidacyAllowed: (kind, consecutiveTerms) => committeeRules.voterEligible(kind) && consecutiveTerms < 2,
  validateTally({ eligible, turnout, votes }) {
    const last = turnout.at(-1);
    if (!Number.isSafeInteger(eligible) || eligible <= 0 || last === undefined || turnout.length > 3) return false;
    if (turnout.some((count, index) => !Number.isSafeInteger(count) || count < (turnout[index - 1] ?? 0) || count > eligible)) return false;
    const quorum = [Math.ceil(eligible / 2), Math.ceil(eligible / 3), 0];
    if (turnout.findIndex((count, index) => count >= (quorum[index] ?? Infinity)) !== turnout.length - 1) return false;
    return votes.every(count => Number.isSafeInteger(count) && count >= 0) && votes.reduce((sum, count) => sum + count, 0) <= last;
  },
  protectionWindow: ({ candidacy, election, termEnd, elected }) => ({ from: candidacy, until: elected ? LocalDate.addYears(termEnd, 1) : election }),
};

export const brSafetyCommittee = implementPort(br, committeePack, { rules: committeeRules });
