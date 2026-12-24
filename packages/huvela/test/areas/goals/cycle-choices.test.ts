import { expect, it } from 'vitest';
import { cycleChoices } from '../../../app/areas/goals/alignment/cycle-choices';

it('keeps the initial cycle selection identical with or without cached cycle data', () => {
  const cycles = [{ id: 'cycle-1', name: 'First cycle' }];
  expect(cycleChoices(undefined, false)).toEqual(cycleChoices(cycles, false));
  expect(cycleChoices(cycles, true)).toEqual([{ value: 'cycle-1', label: 'First cycle' }]);
  expect(cycleChoices(undefined, true)).toEqual([]);
});
