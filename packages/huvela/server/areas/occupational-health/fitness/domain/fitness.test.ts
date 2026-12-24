import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { deriveFitness, type FitnessEvidence } from './fitness';

const day = LocalDate.parse;
const fit: FitnessEvidence = {
  official: 'apto', conclusion: 'fit', functionCode: 'operator', activities: ['forklift'],
  determinedOn: day('2026-03-01'), validUntil: day('2026-09-01'),
  restrictions: [{ type: 'no_activity', activity: 'forklift', from: day('2026-05-01'), until: day('2026-06-01') }],
};

it('derives a functional restriction without changing the official conclusion', () => {
  expect(deriveFitness({ evidence: [fit], date: day('2026-05-01'), scope: { activity: 'forklift' }, pending: false, overdue: false })).toMatchObject({ value: 'restricted', official: 'apto' });
  expect(deriveFitness({ evidence: [fit], date: day('2026-06-01'), scope: { activity: 'forklift' }, pending: false, overdue: false })).toMatchObject({ value: 'fit' });
});

it('expires activity fitness without expiring fitness for the function', () => {
  const input = { evidence: [fit], date: day('2026-09-02'), pending: false, overdue: true };
  expect(deriveFitness({ ...input, scope: { activity: 'forklift' } })).toMatchObject({ value: 'unknown' });
  expect(deriveFitness(input)).toMatchObject({ value: 'fit', overdue: true });
  expect(deriveFitness({ ...input, evidence: [{ ...fit, conclusion: 'unfit', official: 'inapto' }], scope: { activity: 'forklift' } })).toMatchObject({ value: 'unfit' });
});
