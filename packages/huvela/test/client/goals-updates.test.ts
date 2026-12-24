/**
 * The Goal Update screens' pure helpers (`app/areas/goals/updates/model.ts`): the series of a line
 * with the draft value as a preview, the effect of a new value before saving, the form opened new or
 * on an update to correct, the body it sends (untouched fields record nothing), and where a refusal
 * lands on it.
 */
import { describe, expect, it } from 'vitest';
import type { KeyResultView } from '../../app/areas/goals/plans/model';
import { type UpdateView, emptyUpdate, previewOf, seriesOf, updateBody, updateFieldOf, updateToForm } from '../../app/areas/goals/updates/model';

const line = (id: string, over: Partial<KeyResultView> = {}): KeyResultView => ({
  id,
  title: `Linha ${id}`,
  kind: 'percentage',
  direction: 'decrease',
  unitLabel: null,
  currency: null,
  startValue: '8',
  targetValue: '4',
  bound: null,
  lowerValue: null,
  upperValue: null,
  observationCadence: null,
  milestones: [],
  weight: '1',
  source: 'update',
  state: 'active',
  measure: null,
  reporter: null,
  ...over,
});

const update = (id: string, asOf: string, readings: UpdateView['readings'], over: Partial<UpdateView> = {}): UpdateView => ({
  id,
  asOf,
  recordedAt: `${asOf}T12:00:00Z`,
  author: null,
  onBehalfOf: null,
  status: null,
  note: null,
  readings,
  evidence: null,
  supersedesId: null,
  supersededById: null,
  reason: null,
  canCorrect: false,
  ...over,
});

const lines = [
  line('n'),
  line('m', { kind: 'milestone', direction: null, startValue: null, targetValue: null, milestones: [{ id: 'm1', title: 'Um', dueOn: null, weight: '1' }, { id: 'm2', title: 'Dois', dueOn: null, weight: '1' }] }),
  line('b', { kind: 'binary', direction: null, startValue: null, targetValue: null }),
];

describe('the series of a line', () => {
  it('holds the standing values, one per day, and the draft as a preview joined to the last value', () => {
    const updates = [
      update('u3', '2026-11-10', [{ keyResultId: 'n', value: '6', milestonesDone: null, done: null }], { supersedesId: 'u2' }),
      update('u2', '2026-11-10', [{ keyResultId: 'n', value: '5', milestonesDone: null, done: null }], { supersededById: 'u3' }),
      update('u1', '2026-10-27', [{ keyResultId: 'n', value: '7', milestonesDone: null, done: null }]),
    ];
    expect(seriesOf(updates, 'n')).toEqual([{ asOf: '2026-10-27', value: 7, preview: null }, { asOf: '2026-11-10', value: 6, preview: null }]);
    expect(seriesOf(updates, 'n', { value: '5.5', on: '2026-11-14' })).toEqual([
      { asOf: '2026-10-27', value: 7, preview: null },
      { asOf: '2026-11-10', value: 6, preview: 6 },
      { asOf: '2026-11-14', value: null, preview: 5.5 },
    ]);
    expect(seriesOf(updates, 'n', { value: '', on: '2026-11-14' })).toHaveLength(2);
  });
});

describe('the effect of a new value', () => {
  it('is the progress it would give, or whether it complies with the limit, and nothing for what is not a number', () => {
    expect(previewOf(line('n'), '6')).toEqual({ progress: 0.5, complies: null });
    expect(previewOf(line('n'), '9')).toEqual({ progress: 0, complies: null });
    expect(previewOf(line('n', { direction: 'maintain', bound: 'at_least', lowerValue: '95' }), '93')).toEqual({ progress: null, complies: false });
    expect(previewOf(line('n'), 'abc')).toBeNull();
    expect(previewOf(lines[2]!, '1')).toBeNull();
  });
});

describe('the update form', () => {
  it('opens new with the milestones last read, and sends only what was touched', () => {
    const updates = [update('u1', '2026-11-01', [{ keyResultId: 'm', value: null, milestonesDone: ['m1'], done: null }])];
    const state = emptyUpdate('2026-11-14', lines, updates);
    expect(state).toMatchObject({ asOf: '2026-11-14', status: 'none', values: { n: '' }, milestones: { m: ['m1'] }, done: { b: 'unanswered' } });
    const untouched = { m: ['m1'] };
    expect(updateBody(state, { lines, untouched, withNote: true })).toEqual({ asOf: '2026-11-14', status: null, note: { progress: null, obstacles: null, nextSteps: null }, readings: [], evidence: [] });
    state.values.n = ' 6 ';
    state.milestones.m = ['m1', 'm2'];
    state.done.b = 'no';
    state.status = 'at_risk';
    state.progress = 'Avançou';
    state.link = 'https://example.test/r';
    expect(updateBody(state, { lines, untouched, withNote: true })).toEqual({
      asOf: '2026-11-14',
      status: 'at_risk',
      note: { progress: 'Avançou', obstacles: null, nextSteps: null },
      readings: [{ keyResultId: 'n', value: '6' }, { keyResultId: 'm', milestonesDone: ['m1', 'm2'] }, { keyResultId: 'b', done: false }],
      evidence: [{ url: 'https://example.test/r', label: null }],
    });
    expect(updateBody(state, { lines, untouched, withNote: false })).toMatchObject({ note: null, evidence: [] });
  });

  it('opens on an update to correct with everything it said', () => {
    const corrected = update('u1', '2026-11-01', [{ keyResultId: 'n', value: '6', milestonesDone: null, done: null }, { keyResultId: 'b', value: null, milestonesDone: null, done: true }], {
      status: 'on_track',
      note: { progress: 'Nota', obstacles: null, nextSteps: null },
      evidence: [{ url: 'https://example.test/r', label: 'Ata' }],
    });
    expect(updateToForm(corrected, lines)).toMatchObject({ asOf: '2026-11-01', status: 'on_track', progress: 'Nota', values: { n: '6' }, done: { b: 'yes' }, milestones: { m: [] }, link: 'https://example.test/r', linkLabel: 'Ata' });
  });

  it('puts a refusal on the field it names, or in the strip', () => {
    const body = { readings: [{ keyResultId: 'n', value: 'x' }, { keyResultId: 'm', milestonesDone: [] }] };
    expect(updateFieldOf('readings.0.value', body)).toBe('values.n');
    expect(updateFieldOf('readings.1.milestonesDone', body)).toBe('milestones.m');
    expect(updateFieldOf('note.obstacles', body)).toBe('obstacles');
    expect(updateFieldOf('evidence.0.url', body)).toBe('link');
    expect(updateFieldOf('asOf', body)).toBe('asOf');
    expect(updateFieldOf('readings.5.value', body)).toBeNull();
  });
});
