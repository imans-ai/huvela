import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { answerRows, parseDefinition } from './definition';
import { type RaterResponse, decimalSum, parseRelations, raterGroupCut, selectCut } from './rater-group';

const text = (en: string) => ({ en });

const form = parseDefinition({
  key: 'performance.raters',
  title: text('Form'),
  items: [
    { id: 'teamwork', type: 'scale', text: text('Teamwork'), scale: { min: 1, max: 5 }, allowNotApplicable: true },
    { id: 'growth', type: 'scale', text: text('Growth'), scale: { min: 1, max: 5 }, required: false },
    { id: 'pace', type: 'single_choice', text: text('Pace'), options: [{ id: 'slow', text: text('Slow') }, { id: 'fast', text: text('Fast') }] },
    { id: 'hours', type: 'number', text: text('Hours'), decimals: 2, required: false },
    { id: 'comment', type: 'text', text: text('Comment'), required: false },
  ],
});

const rater = (relation: string | null, answers: Record<string, number | string>): RaterResponse => ({ relation, answers: answerRows(form, { pace: 'fast', ...answers }) });
const raters = (relation: string, points: readonly number[]) => points.map(point => rater(relation, { teamwork: point }));

describe('the fixed rule', () => {
  it('cuts per Relation when every Relation with answers has the minimum, pools otherwise, and gives nothing below the pooled minimum', () => {
    expect(selectCut(new Map([['peer', 3], ['report', 4], ['other', 0]]), 3)).toBe('relations');
    expect(selectCut(new Map([['peer', 3], ['report', 2]]), 3)).toBe('pooled');
    expect(selectCut(new Map([['peer', 1], ['report', 1]]), 3)).toBe('none');
    expect(selectCut(new Map([['peer', 0], ['report', 0]]), 3)).toBe('none');
    expect(selectCut(new Map([['peer', 4]]), 5)).toBe('none');
  });
});

describe('the one cut', () => {
  it('gives exact sums and counts per Relation, in the caller\'s order, and no pooled figure beside them', () => {
    const result = raterGroupCut(form, [...raters('report', [5, 4, 4]), ...raters('peer', [1, 2, 2, 5])], ['peer', 'report', 'other'], 3);
    expect(result.cut).toBe('relations');
    expect(result.groups.map(group => group.relations)).toEqual([['peer'], ['report']]);
    expect(result.groups[0]!.items[0]).toMatchObject({ item: 'teamwork', suppressed: false, count: 4, sum: 10, notApplicable: 0 });
    expect(result.groups[1]!.items[0]).toMatchObject({ item: 'teamwork', count: 3, sum: 13 });
    expect(result.groups[1]!.items[2]).toEqual({ item: 'pace', type: 'single_choice', suppressed: false, count: 3, distribution: [{ value: 'slow', count: 0 }, { value: 'fast', count: 3 }] });
  });

  it('pools every Relation with answers into one group when one is small', () => {
    const result = raterGroupCut(form, [...raters('peer', [1, 2, 3]), ...raters('report', [5, 5])], ['peer', 'report'], 3);
    expect(result).toMatchObject({ cut: 'pooled', groups: [{ relations: ['peer', 'report'], responses: 5 }] });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.items[0]).toMatchObject({ count: 5, sum: 16 });
  });

  it('gives nothing when the pool is below the minimum', () => {
    expect(raterGroupCut(form, raters('peer', [1, 2]), ['peer', 'report'], 3)).toEqual({ cut: 'none', groups: [] });
  });

  it('counts "not applicable" apart and hides an item fewer than the minimum answered', () => {
    const result = raterGroupCut(form, [
      rater('peer', { teamwork: 'not_applicable', growth: 4, hours: 1.25 }),
      rater('peer', { teamwork: 3, growth: 2, hours: 0.5 }),
      rater('peer', { teamwork: 4, hours: 2 }),
      rater('peer', { teamwork: 5 }),
    ], ['peer'], 3);
    const [teamwork, growth, , hours] = result.groups[0]!.items;
    expect(teamwork).toMatchObject({ count: 3, sum: 12, notApplicable: 1 });
    expect(growth).toEqual({ item: 'growth', type: 'scale', suppressed: true });
    expect(hours).toEqual({ item: 'hours', type: 'number', suppressed: false, count: 3, decimalSum: '3.75' });
  });

  it('refuses a call that leaves out a Relation that answered, so two calls cannot cut the same answers two ways', () => {
    const responses = [...raters('peer', [1, 2, 3]), ...raters('report', [5, 5])];
    const refused = (() => {
      try {
        raterGroupCut(form, responses, ['peer'], 3);
      }
      catch (error) {
        return error;
      }
      return null;
    })();
    expect(HuvelaError.is(refused) && refused.i18nKey).toBe('huvela.questionnaire.errors.rater_relations_incomplete');
    expect(() => raterGroupCut(form, [rater(null, { teamwork: 3 })], ['peer'], 3)).toThrow(HuvelaError);
  });
});

describe('inputs', () => {
  it('takes distinct Relation codes, at least one', () => {
    expect(parseRelations(['peer', 'report'])).toEqual(['peer', 'report']);
    for (const wrong of [[], ['peer', 'peer'], [''], 'peer', null]) expect(() => parseRelations(wrong)).toThrow(HuvelaError);
  });

  it('sums decimal texts exactly', () => {
    expect(decimalSum(['0.1', '0.2'], 1)).toBe('0.3');
    expect(decimalSum(['1.25', '-2.5', '3'], 2)).toBe('1.75');
    expect(decimalSum(['-0.5', '0.25'], 2)).toBe('-0.25');
    expect(decimalSum(['7', '8'], 0)).toBe('15');
    expect(decimalSum([], 2)).toBe('0');
  });
});
