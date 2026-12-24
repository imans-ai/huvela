/**
 * The `generic` precedence: a country without a pack resolves customer-defined values only, and
 * never ranks sources it knows nothing about.
 */
import { describe, expect, it } from 'vitest';
import type { Candidate, RuleParameter } from '../../../../kernel/rules';
import { LocalDate } from '../../../../kernel/time';
import { customerSourcesOnly } from './precedence';

const ON = LocalDate.parse('2026-11-14');
const premium: RuleParameter = { key: 'worktime.overtime_premium', type: 'rate', unit: 'fraction', labelKey: 'x', qualifiers: {}, example: true };

const candidate = (id: string, source: Candidate['source'], value: Candidate['value']): Candidate => ({
  id,
  source,
  value,
  validFrom: ON,
  validTo: null,
  origin: { labelKey: 'x', label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
  facts: {},
});

describe('generic precedence', () => {
  it('a Company Policy alone resolves, with no floor checked', () => {
    expect(customerSourcesOnly({ parameter: premium, date: ON, statutory: null, candidates: [candidate('policy', 'company_policy', '0.25')] }))
      .toEqual({ status: 'resolved', winner: 'policy', floorChecks: [] });
  });

  it('sources that disagree are a conflict; a source that could not be typed needs review', () => {
    expect(customerSourcesOnly({
      parameter: premium,
      date: ON,
      statutory: null,
      candidates: [candidate('policy', 'company_policy', '0.25'), candidate('agreement', 'collective_agreement', '0.5')],
    })).toMatchObject({ status: 'conflict', between: ['policy', 'agreement'] });
    expect(customerSourcesOnly({ parameter: premium, date: ON, statutory: null, candidates: [candidate('agreement', 'collective_agreement', null)] }))
      .toMatchObject({ status: 'needs_review' });
  });
});
