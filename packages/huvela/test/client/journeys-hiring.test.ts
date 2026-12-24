/**
 * The hiring group's pure client helpers: the sections as the stages of the path, what is left for
 * the hire, and the values a section form starts from and sends.
 */
import { describe, expect, it } from 'vitest';
import { type SectionView, actionsLeft, sectionStages, sentValues, startingValues } from '../../app/areas/journeys/hiring/types';

function section(key: string, state: SectionView['state'], participantState: SectionView['participantState'], values: SectionView['values'] = null): SectionView {
  return {
    key,
    owner: 'people',
    labelKey: `label.${key}`,
    fields: [{ key: 'city', labelKey: 'city', type: 'text', required: true }, { key: 'line2', labelKey: 'line2', type: 'text', required: false }],
    state,
    participantState,
    revision: 1,
    enteredBy: null,
    submittedAt: null,
    reviewedAt: null,
    returnReason: null,
    values,
    valuesHidden: false,
    version: 1,
  };
}

describe('the path of sections', () => {
  const sections = [
    section('a', 'accepted', 'accepted'),
    section('b', 'returned', 'your_action'),
    section('c', 'submitted', 'under_review'),
    section('d', 'needed', 'your_action'),
    section('e', 'on_file', 'accepted'),
  ];

  it('draws each section as a stage whose state is never colour alone', () => {
    expect(sectionStages(sections, key => key.toUpperCase(), item => item.participantState).map(stage => [stage.id, stage.label, stage.state, stage.stateLabel])).toEqual([
      ['a', 'LABEL.A', 'done', 'accepted'],
      ['b', 'LABEL.B', 'returned', 'your_action'],
      ['c', 'LABEL.C', 'waiting', 'under_review'],
      ['d', 'LABEL.D', 'current', 'your_action'],
      ['e', 'LABEL.E', 'done', 'accepted'],
    ]);
  });

  it('counts what is left for the hire', () => {
    expect(actionsLeft(sections)).toBe(2);
  });
});

describe('a section form', () => {
  it('starts from what waits for review, and sends every field with an empty one as nothing', () => {
    const returned = section('b', 'returned', 'your_action', { city: 'Lisboa', line2: null });
    expect(startingValues(returned)).toEqual({ city: 'Lisboa', line2: '' });
    expect(startingValues(section('d', 'needed', 'your_action'))).toEqual({ city: '', line2: '' });
    expect(sentValues(returned, { city: ' Porto ', line2: '  ' })).toEqual({ city: 'Porto', line2: null });
  });
});
