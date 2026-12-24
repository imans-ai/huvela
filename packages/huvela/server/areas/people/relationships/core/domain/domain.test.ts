import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { MOVEMENT_TYPES, allowedGroups, reasonClassOf, reasonOf, requiredGroups } from './movement-types';
import { cleanRegistration, formatRegistration, isRegistrationFormat, sequenceOf } from './registration-numbers';
import { isActiveOn, statusOn } from './status';
import { KIND_TRAITS, RELATIONSHIP_KINDS, resolveTraits } from './traits';

const d = (text: string) => LocalDate.parse(text);

describe('traits (ADR 0014 item 3)', () => {
  it('are the kind\'s defaults when the category narrows nothing', () => {
    for (const kind of RELATIONSHIP_KINDS) expect(resolveTraits(kind)).toEqual(KIND_TRAITS[kind]);
  });

  it('are narrowed by the category, which can only take a trait away', () => {
    expect(resolveTraits('employee', { countsAsHeadcount: false, performance: false })).toEqual({
      onPayroll: true, countsAsHeadcount: false, tracksTime: true, accruesLeave: true, mayManage: true, performance: false, disciplinary: true,
    });
    const granted = resolveTraits('contractor', { onPayroll: true as unknown as false, mayManage: true as unknown as false });
    expect(granted.onPayroll).toBe(false);
    expect(granted.mayManage).toBe(false);
  });

  it('never let a non-employee kind manage, accrue leave or be on payroll', () => {
    for (const kind of ['contractor', 'external_worker'] as const) {
      expect(resolveTraits(kind)).toMatchObject({ onPayroll: false, accruesLeave: false, mayManage: false, performance: false, disciplinary: false });
    }
  });
});

describe('status', () => {
  const start = d('2026-03-01');
  const active = { state: 'known', value: 'active', from: start, to: d('2026-09-01') } as const;
  const ended = { state: 'known', value: 'ended', from: d('2026-09-01'), to: null } as const;

  it('is pre-hire before the start, with the last day before it', () => {
    expect(statusOn({ recordState: 'confirmed', start, reading: { state: 'unknown', knownFrom: start } })).toEqual({ state: 'pre_hire', from: null, to: d('2026-02-28') });
  });

  it('is active on the start and on the last day, with the last day inclusive', () => {
    expect(statusOn({ recordState: 'confirmed', start, reading: active })).toEqual({ state: 'active', from: start, to: d('2026-08-31') });
  });

  it('is ended after the last day', () => {
    expect(statusOn({ recordState: 'confirmed', start, reading: ended })).toEqual({ state: 'ended', from: d('2026-09-01'), to: null });
  });

  it('is pre-hire for a draft and cancelled for a cancelled record, whatever the Timeline holds', () => {
    expect(statusOn({ recordState: 'draft', start, reading: { state: 'unknown', knownFrom: null } }).state).toBe('pre_hire');
    expect(statusOn({ recordState: 'cancelled', start, reading: active, cancelledOn: d('2026-02-10') })).toEqual({ state: 'cancelled', from: d('2026-02-10'), to: null });
  });

  it('activeOn: confirmed, started on or before the date and not ended before it', () => {
    const record = { recordState: 'confirmed', start, end: d('2026-08-31') } as const;
    expect(isActiveOn(record, d('2026-02-28'))).toBe(false);
    expect(isActiveOn(record, start)).toBe(true);
    expect(isActiveOn(record, d('2026-08-31'))).toBe(true);
    expect(isActiveOn(record, d('2026-09-01'))).toBe(false);
    expect(isActiveOn({ ...record, end: null }, d('2040-01-01'))).toBe(true);
    expect(isActiveOn({ ...record, recordState: 'draft' }, start)).toBe(false);
    expect(isActiveOn({ ...record, recordState: 'cancelled' }, start)).toBe(false);
  });
});

describe('the Movement type table', () => {
  const employee = KIND_TRAITS.employee;
  const core = [{ code: 'status' }, { code: 'contract_terms' }];

  it('requires of a hire only the groups that are registered', () => {
    expect(requiredGroups('hire', core, employee)).toEqual(['status', 'contract_terms']);
    expect(requiredGroups('hire', [...core, { code: 'assignment' }], employee)).toEqual(['status', 'contract_terms', 'assignment']);
  });

  it('requires a registered group only when the kind\'s traits call for it', () => {
    const pay = { code: 'base_pay', calledFor: (traits: typeof employee) => traits.onPayroll };
    expect(requiredGroups('hire', [...core, pay], employee)).toContain('base_pay');
    expect(requiredGroups('hire', [...core, pay], KIND_TRAITS.contractor)).not.toContain('base_pay');
  });

  it('lists must and may groups per type, among the registered ones', () => {
    const all = ['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'base_pay', 'worktime.arrangement'].map(code => ({ code }));
    expect(requiredGroups('job_change', all, employee)).toEqual(['assignment']);
    expect(allowedGroups('job_change', all)).toEqual(['assignment', 'contract_terms', 'work_setting', 'cost_allocation', 'reporting_line', 'base_pay']);
    expect(requiredGroups('transfer', all, employee)).toEqual([]);
    expect(requiredGroups('termination', all, employee)).toEqual(['status']);
    expect(requiredGroups('pay_change', core, employee)).toEqual([]);
    expect(allowedGroups('contract_change', core)).toEqual(['contract_terms']);
    expect(MOVEMENT_TYPES).toHaveLength(8);
  });

  it('derives the reason class from a starter reason code', () => {
    expect(reasonClassOf('promotion')).toBe('promotion');
    expect(reasonClassOf('company_specific')).toBeNull();
    expect(reasonClassOf(null)).toBeNull();
  });

  it('knows the pay reasons and marks those the pack makes compensable at the data-base', () => {
    for (const code of ['merit', 'collective_adjustment', 'equity', 'retention']) expect(reasonClassOf(code)).toBe(code);
    expect(reasonOf('retention', ['adjustment', 'retention'])).toEqual({ code: 'retention', reasonClass: 'retention', compensableAtDataBase: true });
    expect(reasonOf('merit', ['adjustment', 'retention'])).toEqual({ code: 'merit', reasonClass: 'merit', compensableAtDataBase: false });
    expect(reasonOf('company_specific', ['adjustment'])).toEqual({ code: 'company_specific', reasonClass: null, compensableAtDataBase: false });
    expect(reasonOf(null, ['adjustment'])).toBeNull();
  });
});

describe('registration formats', () => {
  it('accepts exactly one sequence placeholder', () => {
    expect(isRegistrationFormat('{seq:6}')).toBe(true);
    expect(isRegistrationFormat('M-{seq:4}/A')).toBe(true);
    expect(isRegistrationFormat('M-')).toBe(false);
    expect(isRegistrationFormat('{seq}{seq}')).toBe(false);
    expect(isRegistrationFormat('{year}-{seq}')).toBe(false);
  });

  it('writes a number and reads a typed one back into the series', () => {
    expect(formatRegistration('M-{seq:5}', 42)).toBe('M-00042');
    expect(sequenceOf('M-{seq:5}', 'M-00420')).toBe(420);
    expect(sequenceOf('M-{seq:5}', 'M-1234567')).toBe(1234567);
    expect(sequenceOf('M-{seq:5}', 'X-00420')).toBeNull();
    expect(sequenceOf('{seq:6}', '12')).toBeNull();
    expect(sequenceOf('{seq}', '12')).toBe(12);
  });

  it('cleans what is typed', () => {
    expect(cleanRegistration(' 00 12 ')).toBe('0012');
    expect(cleanRegistration('   ')).toBeNull();
    expect(cleanRegistration('x'.repeat(41))).toBeNull();
  });
});
