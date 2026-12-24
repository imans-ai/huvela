/**
 * `performance.score.v1` (ADR 0102): normalisation, "not applicable" left out with the weights
 * renormalised, the coverage rules, relation and section weights, one rounding half up on exact
 * fractions, lower-inclusive classification, and the Explanation recomputing the value.
 */
import { describe, expect, it } from 'vitest';
import type { RatingLabel } from '../../templates/domain/scale';
import { percentText, fraction } from './fraction';
import { type ScoringInput, type ScoringSection, classify, computeResult, recompute } from './score';

const LABELS: RatingLabel[] = [
  { code: 'below', rank: 1, name: { en: 'Below' }, from: '0' },
  { code: 'meets', rank: 2, name: { en: 'Meets' }, from: '50' },
  { code: 'exceeds', rank: 3, name: { en: 'Exceeds' }, from: '80' },
];

const item = (id: string, weight = 1) => ({ id, weight, min: 1, max: 5 });

const section = (id: string, extra: Partial<ScoringSection> = {}): ScoringSection => ({
  id,
  weight: 1,
  computable: true,
  minCoverage: 50,
  relations: [{ relation: 'self', weight: 0 }, { relation: 'manager', weight: 1 }],
  items: [item(`${id}__a`), item(`${id}__b`)],
  ...extra,
});

describe('computeResult', () => {
  it('normalises each answer and averages within the section', () => {
    const result = computeResult({ sections: [section('q')], answers: { manager: { q__a: 5, q__b: 3 } } });
    // (1 + 0.5) / 2 = 0.75
    expect(result.value).toBe('75.00');
  });

  it('leaves "not applicable" out and renormalises the weights, never counting it as zero', () => {
    const result = computeResult({ sections: [section('q')], answers: { manager: { q__a: 5, q__b: 'not_applicable' } } });
    expect(result.value).toBe('100.00');
    expect(result.explanation.exclusions).toContainEqual({ section: 'q', relation: 'manager', item: 'q__b', reason: 'not_applicable' });
  });

  it('drops a Relation that answered less than half of the item weight, and a section nobody covered', () => {
    const input: ScoringInput = {
      sections: [section('q', { items: [item('q__a'), item('q__b', 3)] }), section('r')],
      answers: { manager: { q__a: 5, r__a: 1, r__b: 1 } },
    };
    const result = computeResult(input);
    expect(result.explanation.exclusions).toContainEqual({ section: 'q', relation: 'manager', item: null, reason: 'below_coverage' });
    expect(result.explanation.exclusions).toContainEqual({ section: 'q', relation: null, item: null, reason: 'no_contribution' });
    // Only `r` is included and it covers half the section weight: the value stands.
    expect(result.value).toBe('0.00');
  });

  it('gives no Computed Value when the included sections cover less than half of the weight', () => {
    const result = computeResult({
      sections: [section('q', { weight: 1 }), section('r', { weight: 3 })],
      answers: { manager: { q__a: 5, q__b: 5 } },
    });
    expect(result.value).toBeNull();
  });

  it('weighs Relations by the matrix and leaves a self weighted 0 out of the value', () => {
    const weighted = computeResult({
      sections: [section('q', { relations: [{ relation: 'self', weight: 1 }, { relation: 'manager', weight: 3 }] })],
      answers: { self: { q__a: 1, q__b: 1 }, manager: { q__a: 5, q__b: 5 } },
    });
    expect(weighted.value).toBe('75.00');
    const unweighted = computeResult({ sections: [section('q')], answers: { self: { q__a: 1, q__b: 1 }, manager: { q__a: 5, q__b: 5 } } });
    expect(unweighted.value).toBe('100.00');
  });

  it('records a self not available (no user account) and goes on without it', () => {
    const result = computeResult({
      sections: [section('q', { relations: [{ relation: 'self', weight: 1 }, { relation: 'manager', weight: 1 }] })],
      answers: { self: null, manager: { q__a: 3, q__b: 3 } },
    });
    expect(result.value).toBe('50.00');
    expect(result.explanation.exclusions).toContainEqual({ section: 'q', relation: 'self', item: null, reason: 'not_available' });
  });

  it('rounds once, half up, on exact fractions', () => {
    // Three items of 1, 2 and 2 on 1–5: (0 + 0.25 + 0.25) / 3 = 1/6 = 16.666…
    const third = computeResult({ sections: [section('q', { items: [item('q__a'), item('q__b'), item('q__c')] })], answers: { manager: { q__a: 1, q__b: 2, q__c: 2 } } });
    expect(third.value).toBe('16.67');
    expect(percentText(fraction(1, 8000))).toBe('0.01');
    expect(percentText(fraction(1, 20001))).toBe('0.00');
  });

  it('leaves commentary-only sections out', () => {
    const result = computeResult({ sections: [section('q', { computable: false }), section('r')], answers: { manager: { q__a: 1, q__b: 1, r__a: 5, r__b: 5 } } });
    expect(result.value).toBe('100.00');
    expect(result.sections.find(entry => entry.id === 'q')?.value).toBeNull();
  });
});

describe('classify', () => {
  it('reads cut-offs as lower-inclusive', () => {
    expect(classify('49.99', LABELS)?.code).toBe('below');
    expect(classify('50.00', LABELS)?.code).toBe('meets');
    expect(classify('80', LABELS)?.code).toBe('exceeds');
    expect(classify('100.00', LABELS)?.code).toBe('exceeds');
    expect(classify(null, LABELS)).toBeNull();
  });
});

describe('the Explanation', () => {
  /** A small deterministic generator, so the property runs the same cases every time. */
  function generator(seed: number) {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  it('recomputes the same value from its inputs and weights alone', () => {
    const next = generator(169);
    for (let round = 0; round < 200; round += 1) {
      const sections: ScoringSection[] = [];
      const manager: Record<string, number | 'not_applicable' | null> = {};
      const self: Record<string, number | 'not_applicable' | null> = {};
      const count = 1 + Math.floor(next() * 4);
      for (let index = 0; index < count; index += 1) {
        const id = `s${index}`;
        const items = Array.from({ length: 1 + Math.floor(next() * 5) }, (_, n) => item(`${id}__i${n}`, 1 + Math.floor(next() * 3)));
        sections.push(section(id, {
          weight: Math.floor(next() * 4),
          computable: next() > 0.2,
          minCoverage: 50 + Math.floor(next() * 50),
          relations: [{ relation: 'self', weight: Math.floor(next() * 3) }, { relation: 'manager', weight: 1 + Math.floor(next() * 3) }],
          items,
        }));
        for (const entry of items) {
          const roll = next();
          manager[entry.id] = roll < 0.1 ? 'not_applicable' : roll < 0.2 ? null : 1 + Math.floor(next() * 5);
          self[entry.id] = next() < 0.2 ? null : 1 + Math.floor(next() * 5);
        }
      }
      const result = computeResult({ sections, answers: { self: next() < 0.2 ? null : self, manager } });
      expect(recompute(result.explanation)).toBe(result.value);
      expect(result.explanation.value).toBe(result.value);
    }
  });
});
