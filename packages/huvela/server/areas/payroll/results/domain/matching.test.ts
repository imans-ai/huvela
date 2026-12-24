import { describe, expect, it } from 'vitest';
import { acceptanceBlockers, defaultKind, proposalFor, proposeByName, wantedVariances } from './matching';

const ana = { relationshipId: 'r-ana', personId: 'p-ana', registrationNumber: '000123' };
const bia = { relationshipId: 'r-bia', personId: 'p-bia', registrationNumber: '1234' };
const caio = { relationshipId: 'r-caio', personId: 'p-caio', registrationNumber: null };

describe('proposals from the file name', () => {
  it('proposes the member whose Registration Number is a whole token of the name, leading zeros ignored', () => {
    expect(proposeByName('holerite_123_2026-10.pdf', [ana, bia, caio])).toEqual([ana]);
    expect(proposeByName('HOLERITE-1234.PDF', [ana, bia, caio])).toEqual([bia]);
    // 1234 contains 123, but not as a token.
    expect(proposeByName('12345.pdf', [ana, bia])).toEqual([]);
  });

  it('reads a Registration Number with letters and separators, whatever its case', () => {
    const lg = { relationshipId: 'r-lg', personId: 'p-lg', registrationNumber: 'LG-00002' };
    const lg20 = { relationshipId: 'r-lg20', personId: 'p-lg20', registrationNumber: 'LG-00020' };
    expect(proposeByName('holerite_lg-00002_2026-10.pdf', [lg, lg20])).toEqual([lg]);
    expect(proposeByName('holerite_LG-000020.pdf', [lg, lg20])).toEqual([]);
  });

  it('leaves a period in the name out, so that a small Registration Number is not read in it', () => {
    const ten = { relationshipId: 'r-ten', personId: 'p-ten', registrationNumber: '10' };
    expect(proposeByName('holerite_123_2026-10.pdf', [ana, ten])).toEqual([ana]);
    expect(proposeByName('holerite_123_10-2026.pdf', [ana, ten])).toEqual([ana]);
    expect(proposeByName('holerite_10_202610.pdf', [ana, ten])).toEqual([ten]);
  });

  it('sends a file to quarantine when nobody or several members match', () => {
    expect(proposalFor('folha-outubro.pdf', [ana, bia])).toEqual({ quarantine: 'no_match' });
    expect(proposalFor('123-1234.pdf', [ana, bia])).toEqual({ quarantine: 'ambiguous' });
    expect(proposalFor('123.pdf', [ana, bia])).toEqual({ member: ana });
  });

  it('never matches a member without a Registration Number', () => {
    expect(proposeByName('null.pdf', [caio])).toEqual([]);
  });
});

describe('reconciliation of the population', () => {
  it('finds members without a file and matched relationships outside the set', () => {
    const outsider = { relationshipId: 'r-out', personId: 'p-out' };
    expect(wantedVariances([ana, bia], [{ relationshipId: 'r-ana', personId: 'p-ana' }, outsider, outsider])).toEqual([
      { kind: 'missing', relationshipId: 'r-bia', personId: 'p-bia' },
      { kind: 'unexpected', relationshipId: 'r-out', personId: 'p-out' },
    ]);
    expect(wantedVariances([ana], [{ relationshipId: 'r-ana', personId: 'p-ana' }])).toEqual([]);
  });
});

describe('acceptance', () => {
  it('is blocked by quarantine, unconfirmed proposals, open variances and variances sent back', () => {
    expect(acceptanceBlockers({ matches: ['quarantined', 'proposed', 'confirmed'], variances: [null, 'sent_back'] }))
      .toEqual(['quarantine_pending', 'matches_unconfirmed', 'variances_open', 'variances_sent_back']);
    expect(acceptanceBlockers({ matches: ['confirmed', 'dismissed'], variances: ['accepted_from_processor'] })).toEqual([]);
  });
});

describe('statement kinds', () => {
  it('follows the Run Kind', () => {
    expect(defaultKind('regular')).toBe('payslip');
    expect(defaultKind('thirteenth_second')).toBe('thirteenth_statement');
    expect(defaultKind('vacation')).toBe('vacation_receipt');
    expect(defaultKind('termination')).toBe('termination_statement');
  });
});
