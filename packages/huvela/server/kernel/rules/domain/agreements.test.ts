/**
 * The agreements core (ADR 0005): only a confirmed "applies" offers candidates, a narrative clause
 * forces review, nothing is offered outside the term or the economic effect, and a retroactive
 * Clause Version restates the decision rows a Period Lock may have pinned.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../ids';
import { Instant, LocalDate } from '../../time';
import {
  type AgreementFacts, type ApplicabilityOutcome, type DecisionReading, type DecisionState, agreementCandidates, decisionFor,
  retroactiveRestatements, scopeCovering, termStatus, termWithin, versionOn,
} from './agreements';
import { type ParameterRules, type RuleParameter, decide } from './decide';

const day = (text: string) => LocalDate.parse(text);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;
const premium: RuleParameter = { key: 'worktime.overtime_premium', type: 'rate', unit: 'fraction', labelKey: 'x', qualifiers: {}, example: true };
const APPROVED = Instant.parse('2026-01-10T12:00:00.000Z');

function decision(outcome: ApplicabilityOutcome, state: DecisionState = 'confirmed', target: DecisionReading['target'] = 'establishment'): DecisionReading {
  return { rowId: id(90), target, state, outcome, from: day('2026-01-01'), to: null };
}

function agreement(value: string | null, overrides: Partial<AgreementFacts> = {}): AgreementFacts {
  return {
    id: id(1),
    title: 'CCT 2026/2027',
    instrument: 'cct',
    term: { from: day('2026-01-01'), to: day('2026-12-31') },
    clauses: [{
      id: id(2),
      number: 'Cláusula 7ª',
      title: 'Horas extras',
      parameterKey: premium.key,
      versions: [{ id: id(3), revision: 1, state: 'approved', value, effectFrom: null, effectTo: null, approvedAt: APPROVED }],
    }],
    ...overrides,
  };
}

const candidates = (input: { decision: DecisionReading | null; agreements: AgreementFacts[]; date?: string; asKnownAt?: Instant | null }) => agreementCandidates({
  parameter: premium,
  date: day(input.date ?? '2026-06-15'),
  asKnownAt: input.asKnownAt ?? null,
  decision: input.decision,
  agreements: input.agreements,
});

describe('agreement candidates', () => {
  it('adds the clause candidates for a confirmed "applies", with the instrument, the origin and the dates', () => {
    const found = candidates({ decision: decision('applies'), agreements: [agreement('0.7')] });
    expect(found).toEqual([expect.objectContaining({
      id: `collective_agreement:${id(3)}`,
      source: 'collective_agreement',
      value: '0.7',
      validFrom: '2026-01-01',
      validTo: '2027-01-01',
      facts: expect.objectContaining({ instrument: 'cct', clause: 'Cláusula 7ª', revision: 1 }),
      origin: expect.objectContaining({ label: 'CCT 2026/2027', recordId: id(2), versionId: id(3), recordedAt: APPROVED }),
    })]);
  });

  it('adds none for any other outcome, for a proposal, or with no decision', () => {
    for (const outcome of ['does_not_apply', 'uncertain', 'conflict'] as const) {
      expect(candidates({ decision: decision(outcome), agreements: [agreement('0.7')] })).toEqual([]);
    }
    expect(candidates({ decision: decision('applies', 'proposed'), agreements: [agreement('0.7')] })).toEqual([]);
    expect(candidates({ decision: null, agreements: [agreement('0.7')] })).toEqual([]);
  });

  it('lets a relationship\'s own decision prevail over its Establishment\'s', () => {
    const own = decision('does_not_apply', 'confirmed', 'relationship');
    expect(decisionFor(own, decision('applies'))).toBe(own);
    expect(candidates({ decision: decisionFor(own, decision('applies')), agreements: [agreement('0.7')] })).toEqual([]);
    expect(decisionFor(null, decision('applies'))?.target).toBe('establishment');
  });

  it('offers a narrative clause with no value, which the resolver turns into needs review', () => {
    const found = candidates({ decision: decision('applies'), agreements: [agreement(null)] });
    expect(found.map(item => item.value)).toEqual([null]);
    const rules: ParameterRules = { datasetKey: null, statutory: null, statutoryLabelKey: null, precedence: input => ({ status: 'resolved', winner: input.candidates[0]!.id, floorChecks: [] }) };
    expect(decide({ parameter: premium, date: day('2026-06-15'), rules, statutory: { status: 'none' }, gathered: found })).toMatchObject({
      status: 'needs_review',
      reasonKey: 'huvela.rules.reasons.untyped_candidate',
    });
  });

  it('offers nothing after the term of an expired agreement: there is no ultra-activity', () => {
    expect(candidates({ decision: decision('applies'), agreements: [agreement('0.7')], date: '2026-12-31' })).toHaveLength(1);
    expect(candidates({ decision: decision('applies'), agreements: [agreement('0.7')], date: '2027-01-01' })).toEqual([]);
    expect(termStatus({ from: day('2026-01-01'), to: day('2026-12-31') }, day('2027-01-01'))).toBe('expired');
    expect(termStatus({ from: day('2026-01-01'), to: day('2026-12-31') }, day('2025-12-31'))).toBe('upcoming');
  });

  it('keeps the economic effect apart from the term and from applicability', () => {
    const later = agreement('0.7');
    const clause = { ...later.clauses[0]!, versions: [{ ...later.clauses[0]!.versions[0]!, effectFrom: day('2026-03-01') }] };
    const withEffect = { ...later, clauses: [clause] };
    expect(candidates({ decision: decision('applies'), agreements: [withEffect], date: '2026-02-28' })).toEqual([]);
    expect(candidates({ decision: decision('applies'), agreements: [withEffect], date: '2026-03-01' })[0]).toMatchObject({ validFrom: '2026-03-01' });
    const fromJune: DecisionReading = { ...decision('applies'), from: day('2026-06-01') };
    expect(candidates({ decision: fromJune, agreements: [agreement('0.7')], date: '2026-05-31' })).toEqual([]);
  });

  it('reads the highest approved revision in effect, and ignores drafts and versions approved after "as known at"', () => {
    const base = agreement('0.7');
    const second = { id: id(4), revision: 2, state: 'approved' as const, value: '0.8', effectFrom: null, effectTo: null, approvedAt: Instant.parse('2026-03-10T12:00:00.000Z') };
    const draft = { id: id(5), revision: 3, state: 'draft' as const, value: '0.9', effectFrom: null, effectTo: null, approvedAt: null };
    const clause = { ...base.clauses[0]!, versions: [...base.clauses[0]!.versions, second, draft] };
    expect(versionOn(clause, base.term, day('2026-02-01'), null)?.id).toBe(id(4));
    expect(versionOn(clause, base.term, day('2026-02-01'), Instant.parse('2026-02-01T00:00:00.000Z'))?.id).toBe(id(3));
  });
});

describe('retroactive Clause Versions', () => {
  const rows = [
    { id: id(10), state: 'confirmed' as const, outcome: 'applies' as const, from: day('2026-01-01'), to: day('2026-04-01') },
    { id: id(11), state: 'confirmed' as const, outcome: 'applies' as const, from: day('2026-04-01'), to: null },
    { id: id(12), state: 'confirmed' as const, outcome: 'does_not_apply' as const, from: day('2026-01-01'), to: null },
  ];

  it('restates the confirmed "applies" rows from the effect\'s start, so a lock over those days records a Period Impact', () => {
    expect(retroactiveRestatements(rows, { from: day('2026-02-01'), to: null }, day('2026-05-10'))).toEqual([
      { rowId: id(10), from: '2026-02-01', to: '2026-04-01' },
      { rowId: id(11), from: '2026-04-01', to: null },
    ]);
  });

  it('restates nothing for a version that takes effect on or after its approval', () => {
    expect(retroactiveRestatements(rows, { from: day('2026-05-10'), to: null }, day('2026-05-10'))).toEqual([]);
  });

  it('checks that an addendum lives inside its principal\'s term', () => {
    const principal = { from: day('2026-01-01'), to: day('2026-12-31') };
    expect(termWithin({ from: day('2026-03-01'), to: day('2026-12-31') }, principal)).toBe(true);
    expect(termWithin({ from: day('2026-03-01'), to: day('2027-01-31') }, principal)).toBe(false);
    expect(termWithin({ from: day('2026-03-01'), to: null }, principal)).toBe(false);
  });
});

describe('the first step of a proposal', () => {
  const scope = [{ legalEntityId: id(30), establishmentId: id(31), category: null }];
  const question = (target: { establishmentId: Id | 'unknown'; legalEntityId?: Id }, date = '2026-06-01') => scopeCovering({
    agreement: { instrument: 'cct', validFrom: day('2026-01-01'), validTo: day('2026-12-31') },
    scope,
    target: { kind: 'relationship', legalEntityId: target.legalEntityId ?? id(30), establishmentId: target.establishmentId },
    date: day(date),
  });

  it('answers outside the scope or the term itself, and hands the covering lines to the pack otherwise', () => {
    expect(question({ establishmentId: id(31) })).toEqual({ lines: scope });
    expect(question({ establishmentId: id(32) })).toEqual({ proposal: { outcome: 'does_not_apply', reasons: ['huvela.agreements.reasons.establishment_not_in_scope'] } });
    expect(question({ establishmentId: id(31), legalEntityId: id(33) })).toMatchObject({ proposal: { reasons: ['huvela.agreements.reasons.legal_entity_not_in_scope'] } });
    expect(question({ establishmentId: id(31) }, '2027-01-01')).toMatchObject({ proposal: { reasons: ['huvela.agreements.reasons.outside_term'] } });
    expect(question({ establishmentId: 'unknown' })).toMatchObject({ proposal: { outcome: 'uncertain' } });
  });
});
