import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { evaluateRequirement } from './evaluate';

const d = LocalDate.parse;

it('does not treat pre-trigger evidence as expired or met', () => {
  const date = d('2026-11-14');
  const evidence = [{ state: 'active' as const, from: d('2026-01-01'), until: d('2027-02-01'), completedOn: d('2026-01-01') }];
  expect(evaluateRequirement({ date, due: date, completedOnOrAfter: d('2026-10-01'), evidence }).status).toBe('eventual_due');
  expect(evaluateRequirement({ date, due: date, evidence }).status).toBe('met');
  expect(evaluateRequirement({ date, due: date, evidence, available: false }).status).toBe('unknown');
  expect(evaluateRequirement({ date, due: date, evidence: [] }).status).toBe('due');
});
