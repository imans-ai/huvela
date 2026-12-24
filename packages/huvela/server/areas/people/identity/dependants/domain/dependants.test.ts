import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import {
  type Claim, type DesignationSpan, UNDESIGNATED_DISPOSAL_DAYS, dependantDisposal, dependantRetention, evidenceStatus, exclusiveConflicts, exclusivityOf, isMinor,
  nextEvidenceDue, sameHuman,
} from './dependants';

const d = (text: string) => LocalDate.parse(text);

describe('the minor marker', () => {
  it('is set until the eighteenth birthday, and for an unknown birth date', () => {
    expect(isMinor(d('2010-03-15'), d('2028-03-14'))).toBe(true);
    expect(isMinor(d('2010-03-15'), d('2028-03-15'))).toBe(false);
    expect(isMinor(d('1990-01-01'), d('2026-01-01'))).toBe(false);
    expect(isMinor(null, d('2026-01-01'))).toBe(true);
  });

  it('follows another age of majority when one is given', () => {
    expect(isMinor(d('2006-06-01'), d('2026-06-01'), 21)).toBe(true);
  });
});

const span = (validFrom: string, validTo: string | null, retentionMonths: number | null, applied = true): DesignationSpan => ({
  validFrom: d(validFrom),
  validTo: validTo === null ? null : d(validTo),
  applied,
  retentionMonths,
});

describe('the retention of a Dependant', () => {
  it('is the longest among its applied Designations', () => {
    expect(dependantRetention([span('2024-01-01', '2024-12-31', 24), span('2025-01-01', null, 60), span('2025-01-01', null, 120, false)]))
      .toEqual({ kind: 'months', months: 60 });
  });

  it('is without end when one purpose retains without end, and none without an applied Designation', () => {
    expect(dependantRetention([span('2024-01-01', null, 24), span('2024-01-01', null, null)])).toEqual({ kind: 'retain' });
    expect(dependantRetention([span('2024-01-01', null, 24, false)])).toEqual({ kind: 'none' });
    expect(dependantRetention([])).toEqual({ kind: 'none' });
  });
});

describe('the 90-day disposal proposal', () => {
  it('keeps a Dependant while a Designation is in force or starts later', () => {
    expect(dependantDisposal({ recordedOn: d('2024-01-01'), designations: [span('2024-01-01', null, 24)] }, d('2026-01-01'))).toEqual({ state: 'kept' });
    expect(dependantDisposal({ recordedOn: d('2024-01-01'), designations: [span('2026-03-01', null, 24)] }, d('2026-01-01'))).toEqual({ state: 'kept' });
  });

  it('counts 90 days from the day after the last Designation ended', () => {
    const input = { recordedOn: d('2024-01-01'), designations: [span('2024-01-01', '2025-06-30', 24), span('2024-01-01', '2025-03-31', 24)] };
    const proposedOn = LocalDate.addDays(d('2025-07-01'), UNDESIGNATED_DISPOSAL_DAYS);
    expect(dependantDisposal(input, LocalDate.addDays(proposedOn, -1))).toEqual({ state: 'pending', undesignatedSince: d('2025-07-01'), proposedOn });
    expect(dependantDisposal(input, proposedOn)).toEqual({ state: 'proposed', undesignatedSince: d('2025-07-01'), proposedOn });
  });

  it('counts from the day it was recorded when it never had one, and ignores proposals never applied', () => {
    const input = { recordedOn: d('2026-01-10'), designations: [span('2026-01-10', null, 24, false)] };
    expect(dependantDisposal(input, d('2026-04-09'))).toMatchObject({ state: 'pending', proposedOn: d('2026-04-10') });
    expect(dependantDisposal(input, d('2026-04-10'))).toMatchObject({ state: 'proposed', undesignatedSince: d('2026-01-10') });
  });
});

describe('evidence', () => {
  const purpose = { evidenceRequired: true, dueDays: 30, periodicityMonths: 6 };

  it('is first due some days after the start, then every period from the start', () => {
    expect(nextEvidenceDue({ ...purpose, validFrom: d('2026-01-01'), evidenceCount: 0 }, d('2026-01-05'))).toBe(d('2026-01-31'));
    expect(nextEvidenceDue({ ...purpose, validFrom: d('2026-01-01'), evidenceCount: 1 }, d('2026-01-05'))).toBe(d('2026-07-01'));
    expect(nextEvidenceDue({ ...purpose, validFrom: d('2026-01-01'), evidenceCount: 2 }, d('2026-08-01'))).toBe(d('2027-01-01'));
    expect(nextEvidenceDue({ ...purpose, periodicityMonths: null, validFrom: d('2026-01-01'), evidenceCount: 1 }, d('2026-08-01'))).toBeNull();
    expect(nextEvidenceDue({ ...purpose, evidenceRequired: false, validFrom: d('2026-01-01'), evidenceCount: 0 }, d('2026-01-05'))).toBeNull();
  });

  it('shows as due soon within 30 days and overdue after its day', () => {
    expect(evidenceStatus({ evidenceDueOn: null, evidenceCount: 0 }, d('2026-01-01'))).toBe('none_owed');
    expect(evidenceStatus({ evidenceDueOn: null, evidenceCount: 1 }, d('2026-01-01'))).toBe('held');
    expect(evidenceStatus({ evidenceDueOn: d('2026-03-01'), evidenceCount: 1 }, d('2026-01-01'))).toBe('held');
    expect(evidenceStatus({ evidenceDueOn: d('2026-01-31'), evidenceCount: 0 }, d('2026-01-01'))).toBe('due_soon');
    expect(evidenceStatus({ evidenceDueOn: d('2026-01-31'), evidenceCount: 0 }, d('2026-02-01'))).toBe('overdue');
  });
});

describe('the exclusive-purpose check', () => {
  const child = { identifier: null, linkedPersonId: null, name: 'Benício Maia Fonseca', birthDate: d('2017-08-01') };
  const claim = (personId: string, overrides: Partial<Claim> = {}): Claim => ({
    personId,
    purpose: 'test.allowance',
    dependant: child,
    validFrom: d('2026-01-01'),
    validTo: null,
    ...overrides,
  });

  it('finds another Person claiming the same human for the same purpose over an overlapping period', () => {
    const others = [
      claim('parent-2', { dependant: { ...child, name: 'BENÍCIO  Maia fonseca' } }),
      claim('parent-3', { purpose: 'test.other' }),
      claim('parent-4', { validFrom: d('2025-01-01'), validTo: d('2025-12-31') }),
      claim('parent-5', { dependant: { ...child, birthDate: d('2017-08-02') } }),
      claim('parent-1'),
    ];
    expect(exclusiveConflicts(claim('parent-1'), others, 'warn').map(item => item.personId)).toEqual(['parent-2']);
  });

  it('finds nothing when the purpose is not exclusive', () => {
    expect(exclusiveConflicts(claim('parent-1'), [claim('parent-2')], null)).toEqual([]);
  });

  it('warns for a purpose the pack lists, unless the purpose itself says how exclusive it is', () => {
    expect(exclusivityOf(null, true)).toBe('warn');
    expect(exclusivityOf(undefined, false)).toBeNull();
    expect(exclusivityOf('block', true)).toBe('block');
    expect(exclusivityOf('warn', false)).toBe('warn');
  });

  it('matches the same human by Identifier or linked Person before name and birth date', () => {
    const identifier = { scheme: 'cpf', country: 'BR', value: '00000000191' };
    expect(sameHuman({ ...child, identifier }, { ...child, name: 'Outro Nome', identifier })).toBe(true);
    expect(sameHuman({ ...child, identifier }, { ...child, identifier: { ...identifier, value: '00000000272' } })).toBe(false);
    expect(sameHuman({ ...child, identifier }, child)).toBe(false);
    expect(sameHuman({ ...child, linkedPersonId: 'p-9', name: 'A' }, { ...child, linkedPersonId: 'p-9', name: 'B' })).toBe(true);
    expect(sameHuman({ ...child, birthDate: null }, { ...child, birthDate: null })).toBe(false);
  });
});
