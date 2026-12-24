/**
 * The answering page's pure logic (`app/kernel/questionnaire/answers.ts`): texts in the UI locale,
 * the form's starting answers, what is still missing, and the body it sends.
 */
import { describe, expect, it } from 'vitest';
import {
  type DefinitionView, type NumberQuestion, answersToSend, controlOf, emptyAnswers, isRequiredNow, localized, numberStep, pointCards, pointsOf, promiseKeys,
  refusedItems, shownItems, unanswered,
} from '../../app/kernel/questionnaire/answers';

const definition: DefinitionView = {
  key: 'climate.pulse',
  title: { 'pt-br': 'Pulso', 'en': 'Pulse' },
  items: [
    { id: 'workload', type: 'scale', text: { en: 'Workload' }, scale: { min: 1, max: 5 } },
    { id: 'recommend', type: 'nps', text: { en: 'Recommend' } },
    { id: 'perks', type: 'multi_choice', text: { en: 'Perks' }, options: [{ id: 'meal', text: { en: 'Meal' } }, { id: 'gym', text: { en: 'Gym' } }] },
    { id: 'comment', type: 'text', text: { en: 'Comment' }, required: false },
  ],
};

describe('the answering form', () => {
  it('shows a text in the UI locale, else Portuguese, else English', () => {
    expect(localized({ 'pt-br': 'Pulso', 'en': 'Pulse', 'es': 'Pulso ES' }, 'es')).toBe('Pulso ES');
    expect(localized({ 'pt-br': 'Pulso', 'en': 'Pulse' }, 'es')).toBe('Pulso');
    expect(localized({ en: 'Pulse' }, 'es')).toBe('Pulse');
    expect(localized(undefined, 'en')).toBe('');
  });

  it('starts empty and names the required questions still unanswered, in order', () => {
    const answers = emptyAnswers(definition);
    expect(answers).toEqual({ workload: null, recommend: null, perks: [], comment: '' });
    expect(unanswered(definition, answers)).toEqual(['workload', 'recommend', 'perks']);
    expect(unanswered(definition, { ...answers, workload: 3, recommend: 0, perks: ['gym'] })).toEqual([]);
  });

  it('sends the given answers only, with text trimmed', () => {
    expect(answersToSend(definition, { workload: 3, recommend: 0, perks: ['gym'], comment: '  More breaks  ' }))
      .toEqual({ workload: 3, recommend: 0, perks: ['gym'], comment: 'More breaks' });
    expect(answersToSend(definition, { workload: 3, recommend: 10, perks: ['meal'], comment: '   ' })).toEqual({ workload: 3, recommend: 10, perks: ['meal'] });
  });

  it('reads the refused questions from the server\'s fields, and the points of a scale', () => {
    expect(refusedItems(['answers.workload', 'answers', 'other'])).toEqual(['workload']);
    expect(pointsOf(definition.items[0]!)).toEqual([1, 2, 3, 4, 5]);
    expect(pointsOf(definition.items[1]!)).toHaveLength(11);
  });
});

/** A Service form with every newer item type, as `admissionToAnswer` sends it. */
const request: DefinitionView = {
  key: 'services.leave_request',
  title: { en: 'Leave request' },
  items: [
    { id: 'about_you', type: 'heading', text: { en: 'About you' } },
    { id: 'first_day', type: 'date', text: { en: 'First day' } },
    { id: 'days', type: 'number', text: { en: 'Days' }, min: 0.5, max: 30, decimals: 1 },
    { id: 'has_cover', type: 'yes_no', text: { en: 'Has someone agreed to cover?' } },
    { id: 'cover', type: 'person', text: { en: 'Who covers?' }, showIf: { item: 'has_cover', anyOf: ['yes'] } },
    { id: 'certificate', type: 'attachment', text: { en: 'Certificate' }, required: false },
    { id: 'support', type: 'scale', text: { en: 'Support' }, scale: { min: 1, max: 5 }, allowNotApplicable: true, commentAtOrBelow: { point: 2, item: 'why' } },
    { id: 'why', type: 'text', text: { en: 'Why?' }, required: false },
    { id: 'recommend', type: 'nps', text: { en: 'Recommend' }, allowNotApplicable: true },
  ],
};

describe('the newer item types', () => {
  it('start with no answer, and a heading has none', () => {
    expect(emptyAnswers(request)).toEqual({
      first_day: null, days: null, has_cover: null, cover: null, certificate: null, support: null, why: '', recommend: null,
    });
  });

  it('show a conditional question only once its earlier answer is given, numbering questions and not headings', () => {
    const answers = emptyAnswers(request);
    expect(shownItems(request, answers).map(({ item, number }) => [item.id, number])).toEqual([
      ['about_you', null], ['first_day', 1], ['days', 2], ['has_cover', 3], ['certificate', 4], ['support', 5], ['why', 6], ['recommend', 7],
    ]);
    expect(shownItems(request, { ...answers, has_cover: 'yes' }).map(({ item, number }) => [item.id, number]).slice(3, 6))
      .toEqual([['has_cover', 3], ['cover', 4], ['certificate', 5]]);
  });

  it('require a shown conditional question and never a hidden one, and send nothing for a hidden one', () => {
    const answers = { ...emptyAnswers(request), first_day: '2026-12-01', days: 2.5, support: 4, recommend: 'not_applicable' };
    expect(unanswered(request, { ...answers, has_cover: 'yes' })).toEqual(['cover']);
    expect(unanswered(request, { ...answers, has_cover: 'no', cover: 'a-person-chosen-before' })).toEqual([]);
    expect(answersToSend(request, { ...answers, has_cover: 'no', cover: 'a-person-chosen-before' }))
      .toEqual({ first_day: '2026-12-01', days: 2.5, has_cover: 'no', support: 4, recommend: 'not_applicable' });
  });

  it('require the comment of a scale answered at or below its point, and only then', () => {
    const answers = { ...emptyAnswers(request), first_day: '2026-12-01', days: 1, has_cover: 'no', recommend: 6 };
    const why = request.items.find(item => item.id === 'why')!;
    expect(unanswered(request, { ...answers, support: 2 })).toEqual(['why']);
    expect(isRequiredNow(request, why, { ...answers, support: 2 })).toBe(true);
    expect(unanswered(request, { ...answers, support: 3 })).toEqual([]);
    expect(isRequiredNow(request, why, { ...answers, support: 'not_applicable' })).toBe(false);
  });
});

describe('the renderer\'s controls on a phone width', () => {
  it('draws one control per type: wrapping point cards, a column of choices, two yes/no cards, one full-width field, or a title', () => {
    expect(request.items.map(item => [item.id, controlOf(item)])).toEqual([
      ['about_you', 'heading'], ['first_day', 'date'], ['days', 'number'], ['has_cover', 'yes_no'], ['cover', 'person'],
      ['certificate', 'attachment'], ['support', 'points'], ['why', 'text'], ['recommend', 'points'],
    ]);
    expect(definition.items.map(controlOf)).toEqual(['points', 'points', 'choices', 'text']);
  });

  it('adds a "not applicable" card after the points of an item that allows it, and only there', () => {
    const support = request.items.find(item => item.id === 'support')!;
    expect(pointCards(support, 'N/A').map(card => card.value)).toEqual([1, 2, 3, 4, 5, 'not_applicable']);
    expect(pointCards(support, 'N/A').at(-1)).toEqual({ value: 'not_applicable', label: 'N/A' });
    expect(pointCards(request.items.find(item => item.id === 'recommend')!, 'N/A')).toHaveLength(12);
    expect(pointCards(definition.items[1]!, 'N/A')).toHaveLength(11);
  });

  it('steps a number field by its smallest decimal place', () => {
    expect(numberStep(request.items.find(item => item.id === 'days') as NumberQuestion)).toBe(0.1);
    expect(numberStep({ id: 'n', type: 'number', text: { en: 'N' } })).toBe(1);
    expect(numberStep({ id: 'n', type: 'number', text: { en: 'N' }, decimals: 3 })).toBe(0.001);
  });

  it('keeps an existing definition as it was: no heading, every question numbered and shown', () => {
    expect(shownItems(definition, emptyAnswers(definition)).map(({ number }) => number)).toEqual([1, 2, 3, 4]);
  });
});

describe('the promise before the questions', () => {
  it('names the protocol of an anonymous questionnaire, and the identity mode otherwise', () => {
    expect(promiseKeys({ identityMode: 'anonymous', protocol: 'survey' })).toEqual({
      title: 'huvela.questionnaire.protocols.survey', notice: 'huvela.questionnaire.answer.notice.survey',
    });
    expect(promiseKeys({ identityMode: 'anonymous', protocol: 'rater_group' }).notice).toBe('huvela.questionnaire.answer.notice.rater_group');
    expect(promiseKeys({ identityMode: 'identified', protocol: null })).toEqual({
      title: 'huvela.questionnaire.identity_modes.identified', notice: 'huvela.questionnaire.answer.notice.identified',
    });
  });
});
