/**
 * The review form's pure rules on the client (`app/areas/performance/reviews/form-model.ts`): the
 * comment a low answer asks for, the not-applicable answer, the progress mark and the answers sent.
 */
import { describe, expect, it } from 'vitest';
import { NOT_APPLICABLE, answersToSend, commentRequired, itemAnswered, localized, missingItems, progressOf } from '../../app/areas/performance/reviews/form-model';
import type { FormItem, FormView } from '../../app/areas/performance/reviews/types';

const text = (value: string) => ({ 'pt-br': value, 'en': value });
const points = [1, 2, 3, 4, 5].map(value => ({ value, label: text(`P${value}`), anchor: null }));

const rating = (id: string, over: Partial<FormItem> = {}): FormItem => ({
  id,
  sectionId: 'results',
  kind: 'rating',
  text: text(id),
  help: null,
  points,
  allowNotApplicable: false,
  required: true,
  weight: 1,
  comment: null,
  competency: null,
  ...over,
});

const form: FormView = {
  relation: 'self',
  sections: [
    {
      id: 'results',
      instrument: 'questions',
      title: text('Results'),
      description: null,
      items: [
        rating('results__delivery', { allowNotApplicable: true, comment: { itemId: 'results__delivery__c', atOrBelow: 2 } }),
        rating('results__quality'),
        { ...rating('results__notes'), kind: 'comment', points: [], required: false },
      ],
    },
    { id: 'skills', instrument: 'competencies', title: text('Skills'), description: null, items: [rating('skills__k1', { sectionId: 'skills' })] },
  ],
};

describe('a review form on the client', () => {
  it('asks for the comment only at or below its point', () => {
    const item = form.sections[0]!.items[0]!;
    expect(commentRequired(item, { results__delivery: 2 })).toBe(true);
    expect(commentRequired(item, { results__delivery: 3 })).toBe(false);
    expect(itemAnswered(item, { results__delivery: 2 })).toBe(false);
    expect(itemAnswered(item, { results__delivery: 2, results__delivery__c: 'Two late deliveries' })).toBe(true);
  });

  it('takes not applicable only where the item allows it', () => {
    expect(itemAnswered(form.sections[0]!.items[0]!, { results__delivery: NOT_APPLICABLE })).toBe(true);
    expect(itemAnswered(form.sections[0]!.items[1]!, { results__quality: NOT_APPLICABLE })).toBe(false);
  });

  it('counts progress over the items that need an answer, and lists what is missing in order', () => {
    expect(progressOf(form, {})).toEqual({ done: 0, total: 3 });
    expect(progressOf(form, { results__delivery: 4, skills__k1: 3 })).toEqual({ done: 2, total: 3 });
    expect(missingItems(form, { results__delivery: 4 }).map(item => item.id)).toEqual(['results__quality', 'skills__k1']);
  });

  it('sends the form\'s answers and a written comment, nothing else', () => {
    expect(answersToSend(form, { results__delivery: 5, results__delivery__c: '  Kept it  ', results__notes: '', other: 3 }))
      .toEqual({ results__delivery: 5, results__delivery__c: 'Kept it' });
  });

  it('reads a text in the locale, else Portuguese', () => {
    expect(localized({ 'pt-br': 'Olá', 'en': 'Hello' }, 'en')).toBe('Hello');
    expect(localized({ 'pt-br': 'Olá' }, 'es')).toBe('Olá');
    expect(localized(null, 'en')).toBe('');
  });
});
