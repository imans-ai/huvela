import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { type CycleFacts, type PolicyRules, closeCycle, cycleContaining, cyclesBetween, planCycle, policyProblems, serviceYears } from './policy';
import { Quantity } from './quantity';

const d = (text: string) => LocalDate.parse(text);
const q = (text: string) => Quantity.parse(text);

const FRONT_LOADED: PolicyRules = {
  method: 'front_loaded',
  unit: 'working_days',
  quantity: q('22'),
  ratePerHour: null,
  frequency: null,
  rounding: { step: Quantity.half, mode: 'nearest' },
  cycle: { anchor: 'calendar_date', month: 1, day: 1 },
  prorate: true,
  seniorityTiers: [],
  carryOver: { cap: null, expiresAfterMonths: 3 },
  negativeLimit: Quantity.zero,
  waitingDays: 0,
  pausingCategories: [],
};

const facts = (input: Partial<CycleFacts> = {}): CycleFacts => ({
  start: d('2020-03-01'),
  end: null,
  asOf: d('2026-06-15'),
  pausedDays: () => 0,
  hoursWorked: () => null,
  ...input,
});

describe('policy rules', () => {
  it('accepts the closed method set and names what is wrong', () => {
    expect(policyProblems(FRONT_LOADED)).toEqual([]);
    expect(policyProblems({ ...FRONT_LOADED, quantity: null }).map(problem => problem.code)).toEqual(['quantity_required']);
    expect(policyProblems({ ...FRONT_LOADED, method: 'periodic' }).map(problem => problem.code)).toEqual(['frequency_required']);
    expect(policyProblems({ ...FRONT_LOADED, method: 'per_hours_worked', quantity: null }).map(problem => problem.code)).toEqual(['rate_required']);
    expect(policyProblems({ ...FRONT_LOADED, cycle: { anchor: 'calendar_date', month: 2, day: 30 } }).map(problem => problem.code)).toEqual(['cycle_date']);
    expect(policyProblems({ ...FRONT_LOADED, negativeLimit: q('-1') }).map(problem => problem.field)).toEqual(['negativeLimit']);
    expect(policyProblems({ ...FRONT_LOADED, seniorityTiers: [{ afterYears: 5, extra: q('1') }, { afterYears: 5, extra: q('2') }] }).map(problem => problem.code)).toEqual(['seniority_tiers']);
  });
});

describe('cycles', () => {
  it('runs a calendar cycle from its anchor date and a hire-anniversary cycle from the start', () => {
    expect(cycleContaining(FRONT_LOADED, d('2020-03-01'), d('2026-06-15'))).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    const anniversary = { cycle: { anchor: 'hire_anniversary', month: 1, day: 1 } } as const;
    expect(cycleContaining(anniversary, d('2020-03-01'), d('2026-06-15'))).toEqual({ from: '2026-03-01', to: '2027-02-28' });
    expect(cycleContaining(anniversary, d('2020-03-01'), d('2026-02-10'))).toEqual({ from: '2025-03-01', to: '2026-02-28' });
    expect(cyclesBetween(FRONT_LOADED, d('2020-03-01'), d('2025-04-01'), d('2026-06-15'))).toEqual([
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2026-01-01', to: '2026-12-31' },
    ]);
  });

  it('counts whole years of service', () => {
    expect(serviceYears(d('2020-03-01'), d('2026-02-28'))).toBe(5);
    expect(serviceYears(d('2020-03-01'), d('2026-03-01'))).toBe(6);
  });
});

describe('the steps a cycle posts', () => {
  const cycle = { from: d('2026-01-01'), to: d('2026-12-31') };

  it('grants a front-loaded cycle on its first employed day, prorated for a start inside it', () => {
    expect(planCycle(FRONT_LOADED, cycle, facts())?.entries).toEqual([{ step: 'grant', kind: 'grant', quantity: '22', effectiveOn: '2026-01-01' }]);
    const late = planCycle(FRONT_LOADED, cycle, facts({ start: d('2026-07-01'), asOf: d('2026-07-15') }));
    // 184 of 365 days of 22, to the half day.
    expect(late?.entries).toEqual([{ step: 'grant', kind: 'grant', quantity: '11', effectiveOn: '2026-07-01' }]);
    expect(late?.availableFrom).toBe('2026-07-01');
    expect(planCycle(FRONT_LOADED, cycle, facts({ start: d('2026-07-01') }))?.entries).toEqual([]);
    expect(planCycle(FRONT_LOADED, cycle, facts({ start: d('2027-02-01') }))).toBeNull();
  });

  it('adds the seniority tier that applies at the cycle\'s start and holds the waiting period', () => {
    const tiered: PolicyRules = { ...FRONT_LOADED, prorate: false, seniorityTiers: [{ afterYears: 3, extra: q('1') }, { afterYears: 5, extra: q('2') }], waitingDays: 90 };
    expect(planCycle(tiered, cycle, facts())?.entries[0]?.quantity).toBe('24');
    expect(planCycle(tiered, cycle, facts({ start: d('2026-01-01') }))?.availableFrom).toBe('2026-04-01');
  });

  it('accrues a periodic policy month by month up to the date, pausing the days of a pausing category', () => {
    const monthly: PolicyRules = { ...FRONT_LOADED, method: 'periodic', frequency: 'monthly', quantity: q('24'), rounding: { step: q('0.01'), mode: 'nearest' }, prorate: false, pausingCategories: ['unpaid'] };
    const plan = planCycle(monthly, cycle, facts({ asOf: d('2026-03-31'), pausedDays: from => (from === '2026-02-01' ? 14 : 0) }));
    expect(plan?.entries).toEqual([
      { step: 'accrual:2026-01-31', kind: 'accrual', quantity: '2', effectiveOn: '2026-01-31' },
      { step: 'accrual:2026-02-28', kind: 'accrual', quantity: '1', effectiveOn: '2026-02-28' },
      { step: 'accrual:2026-03-31', kind: 'accrual', quantity: '2', effectiveOn: '2026-03-31' },
    ]);
  });

  it('posts nothing for a month of a per-hours policy whose hours are unknown, and reports it', () => {
    const hourly: PolicyRules = { ...FRONT_LOADED, method: 'per_hours_worked', quantity: null, unit: 'hours', ratePerHour: '0.1207', rounding: { step: q('0.01'), mode: 'nearest' } };
    const plan = planCycle(hourly, cycle, facts({ asOf: d('2026-02-28'), hoursWorked: from => (from === '2026-01-01' ? q('160') : null) }));
    expect(plan?.entries).toEqual([{ step: 'accrual:2026-01-31', kind: 'accrual', quantity: '19.31', effectiveOn: '2026-01-31' }]);
    expect(plan?.unknownHours).toEqual(['2026-02-01']);
  });

  it('generates nothing for a manual policy', () => {
    expect(planCycle({ ...FRONT_LOADED, method: 'manual' }, cycle, facts())?.entries).toEqual([]);
  });
});

describe('closing a cycle', () => {
  const cycle = { from: d('2026-01-01'), to: d('2026-12-31') };

  it('carries what is left up to the cap into a lot that expires months after the cycle, and expires the rest', () => {
    expect(closeCycle({ carryOver: { cap: q('5'), expiresAfterMonths: 3 } }, cycle, q('8'))).toEqual({ carry: '5', carryExpiresOn: '2027-04-01', expire: '3' });
    expect(closeCycle({ carryOver: { cap: null, expiresAfterMonths: null } }, cycle, q('8'))).toEqual({ carry: '8', carryExpiresOn: null, expire: '0' });
    expect(closeCycle({ carryOver: null }, cycle, q('8'))).toEqual({ carry: '0', carryExpiresOn: null, expire: '8' });
    expect(closeCycle({ carryOver: null }, cycle, q('-1'))).toEqual({ carry: '0', carryExpiresOn: null, expire: '0' });
  });
});
