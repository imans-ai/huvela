/**
 * The `br` agreements rules: the limits on a term (CLT arts. 613 and 614) and the first
 * applicability proposer, which reads the Establishment and the declared category and never
 * decides.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import type { CoveredQuestion, ScopeLine } from '../../../../kernel/rules';
import { LocalDate } from '../../../../kernel/time';
import { brCheckTerm, brPropose } from './agreements';

const day = (text: string) => LocalDate.parse(text);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;
const ENTITY = id(1);
const SAO_PAULO = id(2);
const MANAUS = id(3);

const atSaoPaulo = { kind: 'establishment', legalEntityId: ENTITY, establishmentId: SAO_PAULO } as const;

function question(covering: ScopeLine[], target: CoveredQuestion['target'] = atSaoPaulo): CoveredQuestion {
  return { agreement: { instrument: 'cct', validFrom: day('2026-01-01'), validTo: day('2026-12-31') }, scope: covering, covering, target, date: day('2026-06-01') };
}

describe('br agreement term (CLT arts. 613 and 614)', () => {
  it('accepts a term of up to two years', () => {
    expect(brCheckTerm({ instrument: 'cct', validFrom: day('2026-01-01'), validTo: day('2027-12-31') })).toEqual([]);
  });

  it('refuses a term over two years, naming the last day allowed (art. 614, §3º)', () => {
    expect(brCheckTerm({ instrument: 'act', validFrom: day('2026-01-01'), validTo: day('2028-01-01') })).toEqual([
      { field: 'validTo', ruleKey: 'huvela.pack.br.agreements.errors.term_too_long', params: { lastDay: '2027-12-31', reference: 'CLT art. 614, §3º' } },
    ]);
  });

  it('refuses a term with no end (art. 613, II; no ultra-activity, STF ADPF 323) and an unknown instrument', () => {
    expect(brCheckTerm({ instrument: 'cct', validFrom: day('2026-01-01'), validTo: null })[0]).toMatchObject({ field: 'validTo', ruleKey: 'huvela.pack.br.agreements.errors.term_required' });
    expect(brCheckTerm({ instrument: 'collective', validFrom: day('2026-01-01'), validTo: day('2026-12-31') })[0]).toMatchObject({ field: 'instrument' });
  });
});

describe('br applicability proposer (first version)', () => {
  it('proposes "applies" for an Establishment in scope with no declared category', () => {
    expect(brPropose(question([{ legalEntityId: ENTITY, establishmentId: SAO_PAULO, category: null }]))).toEqual({
      outcome: 'applies',
      reasons: ['huvela.pack.br.agreements.reasons.establishment_in_scope'],
    });
    expect(brPropose(question([{ legalEntityId: ENTITY, establishmentId: null, category: null }])).outcome).toBe('applies');
  });

  it('proposes "uncertain" when the scope declares a professional category (CLT art. 511, §3º)', () => {
    expect(brPropose(question([{ legalEntityId: ENTITY, establishmentId: MANAUS, category: 'Metalúrgicos' }], { ...atSaoPaulo, establishmentId: MANAUS }))).toEqual({
      outcome: 'uncertain',
      reasons: ['huvela.pack.br.agreements.reasons.category_needs_evidence'],
    });
  });
});
