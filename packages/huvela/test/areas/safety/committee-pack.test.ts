import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../server/kernel/time';
import { committeeRules } from '../../../server/packs/br/safety/committee';

const date = LocalDate.parse;

describe('Brazil committee rules, NR-5 (Portaria MTP 4.219/2022)', () => {
  it('uses the Establishment risk grade and Quadro I headcount bands', () => {
    expect(committeeRules.size(3, 19)).toMatchObject({ kind: 'representative' });
    expect(committeeRules.size(3, 20)).toMatchObject({ kind: 'committee', holders: 1, substitutes: 1 });
    expect(committeeRules.size(1, 80)).toMatchObject({ kind: 'representative' });
    expect(committeeRules.size(4, 80)).toMatchObject({ kind: 'committee', holders: 3, substitutes: 2 });
  });

  it('gives at least 60 days for convocation, 15 days for candidacies and 30 days before the mandate ends for the vote', () => {
    expect(committeeRules.calendar(date('2026-06-30'))).toMatchObject({
      call: '2026-05-01', nominationsOpen: '2026-05-15', nominationsClose: '2026-05-30', vote: '2026-05-31',
    });
  });

  it('protects unelected candidates until election and elected substitutes through the anniversary of mandate end', () => {
    const candidacy = date('2026-05-19');
    const election = date('2026-05-31');
    const termEnd = date('2027-06-30');
    expect(committeeRules.protectionWindow({ candidacy, election, termEnd, elected: false })).toEqual({ from: candidacy, until: election });
    expect(committeeRules.protectionWindow({ candidacy, election, termEnd, elected: true })).toEqual({ from: candidacy, until: '2028-06-30' });
    expect(committeeRules.candidacyAllowed('employee', 2)).toBe(false);
    expect(committeeRules.candidacyAllowed('employee', 1)).toBe(true);
  });

  it('applies turnout thresholds to successive voting days without making a ballot', () => {
    expect(committeeRules.validateTally({ eligible: 60, turnout: [19], votes: [19] })).toBe(false);
    expect(committeeRules.validateTally({ eligible: 60, turnout: [19, 20], votes: [20] })).toBe(true);
    expect(committeeRules.validateTally({ eligible: 60, turnout: [30, 40], votes: [40] })).toBe(false);
    expect(committeeRules.validateTally({ eligible: 60, turnout: [10, 19, 19], votes: [20] })).toBe(false);
  });
});
