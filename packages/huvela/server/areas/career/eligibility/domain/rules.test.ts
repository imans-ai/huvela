import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { evaluateRules } from './rules';

it('counts calendar months and distinguishes missing evidence from a failed rule', () => {
  const date = LocalDate.parse('2026-02-28');
  const findings = evaluateRules([{ kind: 'organization_months', months: 1 }, { kind: 'job_months', months: 3 }, { kind: 'trial_over' }], {
    date, serviceFrom: LocalDate.parse('2026-01-31'), jobFrom: LocalDate.parse('2026-01-31'), kind: 'employee', sameLegalEntity: true, trialOver: null, underNotice: false,
  });
  expect(findings.map(({ rule, met }) => [rule, met])).toEqual([['organization_months', 'yes'], ['job_months', 'no'], ['trial_over', 'unknown']]);
});
