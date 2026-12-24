import { describe, expect, it } from 'vitest';
import { answerRows, parseDefinition } from './definition';
import { enpsOf, score } from './scoring';

const text = (en: string) => ({ en });

const review = parseDefinition({
  key: 'performance.review',
  title: text('Review'),
  items: [
    { id: 'quality', type: 'scale', text: text('Quality'), scale: { min: 1, max: 5 } },
    { id: 'teamwork', type: 'scale', text: text('Teamwork'), scale: { min: 1, max: 5 }, required: false },
    { id: 'level', type: 'single_choice', text: text('Level'), options: [{ id: 'below', text: text('Below') }, { id: 'meets', text: text('Meets') }] },
    { id: 'skills', type: 'multi_choice', text: text('Skills'), options: [{ id: 'sql', text: text('SQL') }, { id: 'vue', text: text('Vue') }] },
    { id: 'recommend', type: 'nps', text: text('Recommend') },
    { id: 'notes', type: 'text', text: text('Notes'), required: false },
  ],
});

const rows = answerRows(review, { quality: 4, level: 'meets', skills: ['sql', 'vue'], recommend: 6 });

describe('scoring', () => {
  it('maps one answer to points, by value or by option', () => {
    expect(score(review, rows, { kind: 'scale_mapping', item: 'quality', map: { 1: 0, 2: 25, 3: 50, 4: 75, 5: 100 } }))
      .toEqual({ value: 75, answered: 1, of: 1 });
    expect(score(review, rows, { kind: 'scale_mapping', item: 'level', map: { below: 0, meets: 1 } })).toEqual({ value: 1, answered: 1, of: 1 });
  });

  it('sums weighted answers, skipping an unanswered optional item and summing the options of a multiple choice', () => {
    expect(score(review, rows, {
      kind: 'weighted_sum',
      parts: [
        { item: 'quality', weight: 0.6 },
        { item: 'teamwork', weight: 0.4 },
        { item: 'skills', weight: 1, map: { sql: 0.5, vue: 0.25 } },
      ],
    })).toEqual({ value: 3.15, answered: 2, of: 3 });
  });

  it('reads an eNPS answer as promoter, passive or detractor, and the eNPS of many', () => {
    expect(score(review, rows, { kind: 'enps', item: 'recommend' })).toEqual({ value: -100, answered: 1, of: 1 });
    expect(enpsOf([10, 9, 9, 8, 7, 6, 0, 10])).toBe(25);
    expect(enpsOf([])).toBeNull();
  });

  it('refuses free text, an unknown item, a choice without a map and eNPS of a scale', () => {
    expect(() => score(review, rows, { kind: 'scale_mapping', item: 'notes', map: {} })).toThrow(/free text/);
    expect(() => score(review, rows, { kind: 'scale_mapping', item: 'salary', map: {} })).toThrow(/No item salary/);
    expect(() => score(review, rows, { kind: 'weighted_sum', parts: [{ item: 'level', weight: 1 }] })).toThrow(/needs a map/);
    expect(() => score(review, rows, { kind: 'enps', item: 'quality' })).toThrow(/not an eNPS item/);
  });

  it('gives no value when nothing scored was answered', () => {
    expect(score(review, rows, { kind: 'weighted_sum', parts: [{ item: 'teamwork', weight: 1 }] })).toEqual({ value: null, answered: 0, of: 1 });
  });
});

describe('scoring the newer item types', () => {
  const check = parseDefinition({
    key: 'services.check',
    title: text('Check'),
    items: [
      { id: 'support', type: 'scale', text: text('Support'), scale: { min: 1, max: 5 }, allowNotApplicable: true },
      { id: 'recommend', type: 'nps', text: text('Recommend'), allowNotApplicable: true },
      { id: 'solved', type: 'yes_no', text: text('Solved?') },
      { id: 'when', type: 'date', text: text('When?') },
    ],
  });

  it('counts not applicable as not answered', () => {
    const answered = answerRows(check, { support: 'not_applicable', recommend: 'not_applicable', solved: 'yes', when: '2026-11-02' });
    expect(score(check, answered, { kind: 'weighted_sum', parts: [{ item: 'support', weight: 1 }, { item: 'solved', weight: 1, map: { yes: 1, no: 0 } }] }))
      .toEqual({ value: 1, answered: 1, of: 2 });
    expect(score(check, answered, { kind: 'enps', item: 'recommend' })).toEqual({ value: null, answered: 0, of: 1 });
    expect(score(check, answered, { kind: 'scale_mapping', item: 'support', map: { 1: 0, 5: 100, not_applicable: 50 } })).toEqual({ value: null, answered: 0, of: 1 });
  });

  it('scores yes or no through a map, and refuses a date', () => {
    const answered = answerRows(check, { support: 2, recommend: 9, solved: 'no', when: '2026-11-02' });
    expect(() => score(check, answered, { kind: 'scale_mapping', item: 'solved', map: undefined as never })).toThrow(/needs a map/);
    expect(() => score(check, answered, { kind: 'weighted_sum', parts: [{ item: 'when', weight: 1 }] })).toThrow(/cannot be scored/);
  });
});
