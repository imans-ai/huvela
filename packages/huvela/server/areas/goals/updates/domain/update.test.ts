import { describe, expect, it } from 'vitest';
import { type UpdateLine, checkUpdate } from './update';

const lines: UpdateLine[] = [
  { id: 'kr-number', kind: 'percentage', source: 'update', state: 'active', milestones: [], reportedByAuthor: false },
  { id: 'kr-milestone', kind: 'milestone', source: 'update', state: 'active', milestones: [{ id: 'm1', title: 'Um', dueOn: null, weight: '1' }, { id: 'm2', title: 'Dois', dueOn: null, weight: '1' }], reportedByAuthor: true },
  { id: 'kr-binary', kind: 'binary', source: 'update', state: 'active', milestones: [], reportedByAuthor: false },
  { id: 'kr-dropped', kind: 'number', source: 'update', state: 'dropped', milestones: [], reportedByAuthor: false },
  { id: 'kr-indicator', kind: 'number', source: 'indicator', state: 'active', milestones: [], reportedByAuthor: false },
];

const owner = { as: 'owner' } as const;

describe('an update', () => {
  it('carries a status, a note in three parts, Readings of each kind and links', () => {
    const { update, problems } = checkUpdate({
      status: 'at_risk',
      note: { progress: ' Avançou ', obstacles: '', nextSteps: null },
      readings: [{ keyResultId: 'kr-number', value: '4.5' }, { keyResultId: 'kr-milestone', milestonesDone: ['m2'] }, { keyResultId: 'kr-binary', done: false }],
      evidence: [{ url: 'https://example.test/a', label: ' Ata ' }],
    }, lines, owner);
    expect(problems).toEqual([]);
    expect(update).toEqual({
      status: 'at_risk',
      note: { progress: 'Avançou', obstacles: null, nextSteps: null },
      readings: [
        { keyResultId: 'kr-number', value: '4.5', milestonesDone: null, done: null },
        { keyResultId: 'kr-milestone', value: null, milestonesDone: ['m2'], done: null },
        { keyResultId: 'kr-binary', value: null, milestonesDone: null, done: false },
      ],
      evidence: [{ url: 'https://example.test/a', label: 'Ata' }],
    });
  });

  it('refuses each wrong part where it is', () => {
    const { problems } = checkUpdate({
      readings: [
        { keyResultId: 'kr-number', value: '1,5' },
        { keyResultId: 'kr-number', value: '2' },
        { keyResultId: 'kr-milestone', milestonesDone: ['m9'] },
        { keyResultId: 'kr-binary' },
        { keyResultId: 'kr-dropped', value: '1' },
        { keyResultId: 'kr-indicator', value: '1' },
        { keyResultId: 'nope', value: '1' },
      ],
      evidence: [{ url: 'ftp://example.test/a' }],
    }, lines, owner);
    expect(problems.map(item => [item.path.join('.'), item.rule])).toEqual([
      ['readings.0.value', 'reading_value'],
      ['readings.1.keyResultId', 'duplicate_reading'],
      ['readings.2.milestonesDone', 'unknown_milestone'],
      ['readings.3.done', 'reading_done_required'],
      ['readings.4.keyResultId', 'key_result_not_open'],
      ['readings.5.keyResultId', 'key_result_not_open'],
      ['readings.6.keyResultId', 'unknown_key_result'],
      ['evidence.0.url', 'evidence_link'],
    ]);
  });

  it('is refused when empty', () => {
    expect(checkUpdate({ note: { progress: '  ' } }, lines, owner).problems).toEqual([{ path: ['status'], rule: 'empty_update' }]);
  });

  it('gives someone recording for the owner the status only where the cycle allows it, and a Reporter their own lines alone', () => {
    expect(checkUpdate({ status: 'on_track' }, lines, { as: 'on_behalf', mayDeclareStatus: false }).problems).toEqual([{ path: ['status'], rule: 'status_not_yours' }]);
    expect(checkUpdate({ status: 'on_track' }, lines, { as: 'on_behalf', mayDeclareStatus: true }).problems).toEqual([]);
    const reporter = { as: 'reporter' } as const;
    expect(checkUpdate({ readings: [{ keyResultId: 'kr-milestone', milestonesDone: ['m1'] }] }, lines, reporter).problems).toEqual([]);
    expect(checkUpdate({ readings: [{ keyResultId: 'kr-number', value: '1' }] }, lines, reporter).problems).toEqual([{ path: ['readings', 0, 'keyResultId'], rule: 'not_your_key_result' }]);
    expect(checkUpdate({ note: { progress: 'x' }, readings: [{ keyResultId: 'kr-milestone', milestonesDone: [] }] }, lines, reporter).problems).toEqual([{ path: ['note', 'progress'], rule: 'note_not_yours' }]);
  });
});
