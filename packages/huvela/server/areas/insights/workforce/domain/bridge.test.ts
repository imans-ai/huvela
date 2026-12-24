import { expect, it } from 'vitest';
import { bridgeBuckets } from './bridge';

it('subtracts net arrivals and committed demand from signed stock without clipping a deficit', () => {
  expect(bridgeBuckets([
    { bucket: 'plan', fte: '4' }, { bucket: 'plan', fte: '-0.2' },
    { bucket: 'actual', fte: '3.6' }, { bucket: 'arriving', fte: '1' },
    { bucket: 'arriving', fte: '-0.5' }, { bucket: 'committed', fte: '0.4' },
  ])).toEqual({ plan: '3.8', actual: '3.6', arriving: '0.5', committed: '0.4', openToHire: '-0.7' });
});

it('distinguishes a missing plan from a zero plan', () => {
  expect(bridgeBuckets([{ bucket: 'actual', fte: '1' }]).openToHire).toBeNull();
  expect(bridgeBuckets([{ bucket: 'plan', fte: '0' }]).openToHire).toBe('0');
});
