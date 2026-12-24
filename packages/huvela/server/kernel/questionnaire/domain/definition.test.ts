import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { type QuestionnaireDefinition, answerRows, evolutionProblems, itemIndex, parseDefinition } from './definition';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const pulse = {
  key: 'climate.pulse',
  title: text('Pulse'),
  items: [
    { id: 'workload', type: 'scale', text: text('My workload is manageable'), scale: { min: 1, max: 5 } },
    { id: 'recommend', type: 'nps', text: text('Would you recommend us?') },
    {
      id: 'mood', type: 'single_choice', text: text('Mood'),
      options: [{ id: 'good', text: text('Good') }, { id: 'bad', text: text('Bad') }, { id: 'old', text: text('Old'), hidden: true }],
    },
    {
      id: 'perks', type: 'multi_choice', text: text('Perks'), maxSelections: 2, required: false,
      options: [{ id: 'meal', text: text('Meal') }, { id: 'gym', text: text('Gym') }, { id: 'bus', text: text('Bus') }],
    },
    { id: 'comment', type: 'text', text: text('Anything else?'), required: false, maxLength: 20 },
  ],
} as const;

function issuesOf(act: () => unknown): string[] {
  try {
    act();
  }
  catch (error) {
    if (!HuvelaError.is(error, 'invalid_input')) throw error;
    return (error.details as { issues: { path: unknown[] }[] }).issues.map(issue => issue.path.join('.'));
  }
  throw new Error('expected invalid_input');
}

describe('the definition', () => {
  it('accepts a definition of every item type', () => {
    const definition = parseDefinition(pulse);
    expect(definition.items.map(item => item.type)).toEqual(['scale', 'nps', 'single_choice', 'multi_choice', 'text']);
  });

  it('refuses repeated ids, a scale that does not run upwards, and a choice with one visible option', () => {
    expect(issuesOf(() => parseDefinition({
      ...pulse,
      items: [
        { id: 'a', type: 'scale', text: text('A'), scale: { min: 5, max: 1 } },
        { id: 'a', type: 'nps', text: text('B') },
        { id: 'c', type: 'single_choice', text: text('C'), options: [{ id: 'x', text: text('X') }, { id: 'x', text: text('Y'), hidden: true }] },
      ],
    }))).toEqual(expect.arrayContaining(['items.0.scale', 'items.1.id', 'items.2.options.1.id', 'items.2.options']));
  });

  it('refuses a key that does not name its module, an unknown field, and a text with no locale', () => {
    expect(issuesOf(() => parseDefinition({ ...pulse, key: 'pulse', formula: 'q1 * 2', title: {} })))
      .toEqual(expect.arrayContaining(['key', 'title']));
  });

  it('derives the item index in position order', () => {
    expect(itemIndex(parseDefinition(pulse)).map(({ key, position, required }) => [key, position, required])).toEqual([
      ['workload', 0, true], ['recommend', 1, true], ['mood', 2, true], ['perks', 3, false], ['comment', 4, false],
    ]);
  });
});

describe('a new version', () => {
  const previous = parseDefinition(pulse);
  const next = (change: (items: QuestionnaireDefinition['items']) => unknown[]) =>
    parseDefinition({ ...pulse, items: change(structuredClone(previous.items)) });

  it('may hide items and options and add new ones', () => {
    const later = next(items => [
      ...items.map(item => (item.id === 'comment' ? { ...item, hidden: true } : item)),
      { id: 'growth', type: 'scale', text: text('Growth'), scale: { min: 1, max: 5 } },
    ]);
    expect(evolutionProblems(previous, later)).toEqual([]);
  });

  it('may not remove an item or an option, nor retype an item or change its scale', () => {
    const later = next(items => items
      .filter(item => item.id !== 'comment')
      .map((item) => {
        if (item.id === 'recommend') return { ...item, type: 'scale', scale: { min: 0, max: 10 } };
        if (item.id === 'workload') return { ...item, scale: { min: 1, max: 7 } };
        if (item.id === 'mood' && 'options' in item) return { ...item, options: item.options.filter(option => option.id !== 'old') };
        return item;
      }));
    expect(evolutionProblems(previous, later)).toEqual([
      { rule: 'item_retyped', item: 'workload' },
      { rule: 'item_retyped', item: 'recommend' },
      { rule: 'option_removed', item: 'mood', option: 'old' },
      { rule: 'item_removed', item: 'comment' },
    ]);
  });
});

describe('the answers', () => {
  const definition = parseDefinition(pulse);

  it('become one row per answer, one per chosen option, and drop a blank optional text', () => {
    expect(answerRows(definition, { workload: 4, recommend: 9, mood: 'good', perks: ['meal', 'gym'], comment: '  ' })).toEqual([
      { item: 'workload', number: 4, option: null, text: null },
      { item: 'recommend', number: 9, option: null, text: null },
      { item: 'mood', number: null, option: 'good', text: null },
      { item: 'perks', number: null, option: 'meal', text: null },
      { item: 'perks', number: null, option: 'gym', text: null },
    ]);
  });

  it('name every missing, unfitting, hidden or unknown answer', () => {
    expect(issuesOf(() => answerRows(definition, {
      recommend: 11, mood: 'old', perks: ['meal', 'gym', 'bus'], comment: 'x'.repeat(21), salary: 'high',
    }))).toEqual(['answers.salary', 'answers.workload', 'answers.recommend', 'answers.mood', 'answers.perks', 'answers.comment']);
  });

  it('refuse an answer to a hidden item and a repeated option', () => {
    const later = parseDefinition({ ...pulse, items: pulse.items.map(item => (item.id === 'comment' ? { ...item, hidden: true } : item)) });
    expect(issuesOf(() => answerRows(later, { workload: 3, recommend: 0, mood: 'bad', perks: ['gym', 'gym'], comment: 'hi' })))
      .toEqual(['answers.comment', 'answers.perks']);
  });

  it('of a draft require nothing yet, but each value still fits its item', () => {
    expect(answerRows(definition, { workload: 4 }, { draft: true })).toEqual([{ item: 'workload', number: 4, option: null, text: null }]);
    expect(issuesOf(() => answerRows(definition, { recommend: 11, salary: 'high' }, { draft: true })))
      .toEqual(['answers.salary', 'answers.recommend']);
  });
});

const personId = '0192f5a0-0000-7000-8000-000000000001';
const documentId = '0192f5a0-0000-7000-8000-000000000002';

/** A Service form: every newer item type, a condition, a heading and a scale with a comment. */
const request = {
  key: 'services.leave_request',
  title: text('Leave request'),
  items: [
    { id: 'about_you', type: 'heading', text: text('About you'), help: text('As on your record') },
    { id: 'first_day', type: 'date', text: text('First day') },
    { id: 'days', type: 'number', text: text('Days'), min: 0.5, max: 30, decimals: 1 },
    { id: 'has_cover', type: 'yes_no', text: text('Has someone agreed to cover?') },
    { id: 'cover', type: 'person', text: text('Who covers?'), showIf: { item: 'has_cover', anyOf: ['yes'] } },
    { id: 'certificate', type: 'attachment', text: text('Certificate'), required: false },
    { id: 'support', type: 'scale', text: text('Support from your team'), scale: { min: 1, max: 5 }, allowNotApplicable: true, commentAtOrBelow: { point: 2, item: 'why' } },
    { id: 'why', type: 'text', text: text('Why?'), required: false },
    { id: 'recommend', type: 'nps', text: text('Would you recommend us?'), allowNotApplicable: true },
  ],
} as const;

describe('the newer item types', () => {
  const definition = parseDefinition(request);
  const valid = { first_day: '2026-12-01', days: 2.5, has_cover: 'yes', cover: personId, certificate: documentId, support: 4, recommend: 9 };

  it('are accepted, and a heading is indexed as an item that asks for nothing', () => {
    expect(definition.items.map(item => item.type)).toEqual(['heading', 'date', 'number', 'yes_no', 'person', 'attachment', 'scale', 'text', 'nps']);
    expect(itemIndex(definition).filter(item => !item.required).map(item => item.key)).toEqual(['about_you', 'certificate', 'why']);
  });

  it('store a date and an id as text, an exact number as decimal text, and yes or no as an option', () => {
    expect(answerRows(definition, valid)).toEqual([
      { item: 'first_day', number: null, option: null, text: '2026-12-01' },
      { item: 'days', number: null, option: null, text: '2.5' },
      { item: 'has_cover', number: null, option: 'yes', text: null },
      { item: 'cover', number: null, option: null, text: personId },
      { item: 'certificate', number: null, option: null, text: documentId },
      { item: 'support', number: 4, option: null, text: null },
      { item: 'recommend', number: 9, option: null, text: null },
    ]);
  });

  it('refuse an impossible date, a number off its bounds or with too many places, a maybe, and a value that is not an id', () => {
    expect(issuesOf(() => answerRows(definition, { ...valid, first_day: '2026-02-30', days: 2.25, has_cover: 'maybe', certificate: 'scan.pdf' })))
      .toEqual(['answers.first_day', 'answers.days', 'answers.has_cover', 'answers.certificate']);
    expect(issuesOf(() => answerRows(definition, { ...valid, days: 31, cover: 'Ana' }))).toEqual(['answers.days', 'answers.cover']);
    expect(issuesOf(() => answerRows(definition, { ...valid, days: '2' }))).toEqual(['answers.days']);
  });

  it('take no answer to a heading', () => {
    expect(issuesOf(() => answerRows(definition, { ...valid, about_you: 'x' }))).toEqual(['answers.about_you']);
  });

  it('refuse bounds of a number that run downwards and a number of decimal places beyond four', () => {
    expect(issuesOf(() => parseDefinition({ ...request, items: [{ id: 'n', type: 'number', text: text('N'), min: 5, max: 1, decimals: 5 }] })))
      .toEqual(expect.arrayContaining(['items.0.decimals', 'items.0.max']));
  });

  it('refuse a definition whose only visible items are headings', () => {
    expect(issuesOf(() => parseDefinition({ ...request, items: [{ id: 'h', type: 'heading', text: text('H') }] }))).toEqual(['items']);
  });
});

describe('a condition (showIf)', () => {
  const definition = parseDefinition(request);

  it('hides the dependent item: not required, not checked, and its answer is dropped', () => {
    const rows = answerRows(definition, { first_day: '2026-12-01', days: 1, has_cover: 'no', cover: 'not an id', support: 3, recommend: 8 });
    expect(rows.map(row => row.item)).toEqual(['first_day', 'days', 'has_cover', 'support', 'recommend']);
  });

  it('shows the dependent item when the earlier answer is one of anyOf, and then requires it', () => {
    expect(issuesOf(() => answerRows(definition, { first_day: '2026-12-01', days: 1, has_cover: 'yes', support: 3, recommend: 8 }))).toEqual(['answers.cover']);
  });

  it('is met by any chosen option of a multiple choice', () => {
    const perks = parseDefinition({
      ...pulse,
      items: [
        ...pulse.items,
        { id: 'gym_name', type: 'text', text: text('Which gym?'), showIf: { item: 'perks', anyOf: ['gym'] } },
      ],
    });
    const base = { workload: 3, recommend: 9, mood: 'good' };
    expect(issuesOf(() => answerRows(perks, { ...base, perks: ['meal', 'gym'] }))).toEqual(['answers.gym_name']);
    expect(answerRows(perks, { ...base, perks: ['meal'] }).map(row => row.item)).not.toContain('gym_name');
  });

  it('goes one level only, names an earlier choice item and its answers, and keeps that item visible', () => {
    const items = [
      { id: 'kind', type: 'single_choice', text: text('Kind'), options: [{ id: 'a', text: text('A') }, { id: 'b', text: text('B') }] },
      { id: 'sure', type: 'yes_no', text: text('Sure?'), showIf: { item: 'kind', anyOf: ['a'] } },
      { id: 'nested', type: 'text', text: text('Nested'), showIf: { item: 'sure', anyOf: ['yes'] } },
      { id: 'later', type: 'text', text: text('Later'), showIf: { item: 'after', anyOf: ['yes'] } },
      { id: 'after', type: 'yes_no', text: text('After') },
      { id: 'scored', type: 'text', text: text('Scored'), showIf: { item: 'score', anyOf: ['high'] } },
      { id: 'unknown_answer', type: 'text', text: text('Unknown'), showIf: { item: 'kind', anyOf: ['c'] } },
      { id: 'gone', type: 'yes_no', text: text('Gone'), hidden: true },
      { id: 'orphan', type: 'text', text: text('Orphan'), showIf: { item: 'gone', anyOf: ['no'] } },
    ];
    const withScore = [{ id: 'score', type: 'scale', text: text('Score'), scale: { min: 1, max: 5 } }, ...items];
    expect(issuesOf(() => parseDefinition({ ...request, items: withScore }))).toEqual([
      'items.3.showIf.item',
      'items.4.showIf.item',
      'items.6.showIf.item',
      'items.7.showIf.anyOf.0',
      'items.9.showIf.item',
    ]);
  });
});

describe('not applicable', () => {
  const definition = parseDefinition(request);
  const base = { first_day: '2026-12-01', days: 1, has_cover: 'no' };

  it('is an answer of its own on a scale or eNPS item that allows it', () => {
    expect(answerRows(definition, { ...base, support: 'not_applicable', recommend: 'not_applicable' }).slice(-2)).toEqual([
      { item: 'support', number: null, option: 'not_applicable', text: null },
      { item: 'recommend', number: null, option: 'not_applicable', text: null },
    ]);
  });

  it('is refused where the item does not allow it', () => {
    expect(issuesOf(() => answerRows(parseDefinition(pulse), { workload: 'not_applicable', recommend: 'not_applicable', mood: 'good' })))
      .toEqual(['answers.workload', 'answers.recommend']);
  });
});

describe('a required comment at or below a scale point', () => {
  const definition = parseDefinition(request);
  const base = { first_day: '2026-12-01', days: 1, has_cover: 'no', recommend: 7 };

  it('is required at or below the point, and optional above it or for not applicable', () => {
    expect(issuesOf(() => answerRows(definition, { ...base, support: 2 }))).toEqual(['answers.why']);
    expect(issuesOf(() => answerRows(definition, { ...base, support: 1, why: '   ' }))).toEqual(['answers.why']);
    expect(answerRows(definition, { ...base, support: 2, why: 'No cover at all' }).find(row => row.item === 'why')).toEqual({ item: 'why', number: null, option: null, text: 'No cover at all' });
    expect(answerRows(definition, { ...base, support: 3 }).map(row => row.item)).not.toContain('why');
    expect(answerRows(definition, { ...base, support: 'not_applicable' }).map(row => row.item)).not.toContain('why');
  });

  it('is not required of a draft', () => {
    expect(answerRows(definition, { support: 1 }, { draft: true })).toEqual([{ item: 'support', number: 1, option: null, text: null }]);
  });

  it('names a point of the scale and another visible, unconditioned text item', () => {
    const scale = { id: 's', type: 'scale', text: text('S'), scale: { min: 1, max: 5 } };
    expect(issuesOf(() => parseDefinition({
      ...request,
      items: [
        { ...scale, commentAtOrBelow: { point: 0, item: 'c' } },
        { ...scale, id: 't', commentAtOrBelow: { point: 2, item: 's' } },
        { ...scale, id: 'u', commentAtOrBelow: { point: 2, item: 'd' } },
        { id: 'c', type: 'text', text: text('C') },
        { id: 'y', type: 'yes_no', text: text('Y') },
        { id: 'd', type: 'text', text: text('D'), showIf: { item: 'y', anyOf: ['yes'] } },
      ],
    }))).toEqual(['items.0.commentAtOrBelow.point', 'items.1.commentAtOrBelow.item', 'items.2.commentAtOrBelow.item']);
  });
});
