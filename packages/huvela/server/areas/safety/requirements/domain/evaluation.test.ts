import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { combine, matches, matrix } from './evaluation';

it('matches confirmed hazards and retains the shortest interval and all blocking activities', () => {
  expect(matches({ hazards: ['noise'] }, { hazards: ['dust'], activities: [] })).toBe(false);
  expect(matches({ hazards: ['noise'] }, { hazards: ['noise'], activities: [] })).toBe(true);
  const base = { kind: 'equipment', target: 'hearing', from: LocalDate.parse('2026-10-01'), dueDays: 5 } as const;
  expect(combine([
    { ...base, code: 'statutory', source: 'pack', intervalDays: 30, blocks: ['press'] },
    { ...base, code: 'local', source: 'organization', intervalDays: 60, blocks: ['cutting'] },
  ])).toMatchObject([{ target: 'hearing', intervalDays: 30, blocks: ['cutting', 'press'], source: 'pack' }]);
});

it('keeps unknown and redacted findings distinct from an empty cell', () => {
  const row = { relationshipId: 'worker', kind: 'training', state: 'unknown' } as const;
  const hidden = { relationshipId: 'worker', kind: 'restricted', state: 'pending' } as const;
  expect(matrix([row, hidden])).toEqual([{ relationshipId: 'worker', cells: { exam: [], training: [row], equipment: [], instruction: [], restricted: [hidden] } }]);
});
