import { describe, expect, it } from 'vitest';
import { Id } from '../../ids';
import { LocalDate } from '../../time';
import { proposeFrom } from './holds';
import { awaitsConfirmation, checkOrganizationPeriod, isDue, retentionDue, retentionMonths } from './retention';

const date = LocalDate.parse;
const anchor = date('2020-03-31');
const minimum = { months: 60, awaitingValidation: true };

describe('retentionDue', () => {
  it('counts the legal minimum from the anchor', () => {
    expect(retentionDue({ anchor, minimum, organizationMonths: null })).toBe('2025-03-31');
  });

  it('applies an Organization\'s longer period', () => {
    expect(retentionDue({ anchor, minimum, organizationMonths: 120 })).toBe('2030-03-31');
  });

  it('never lets a shorter period shorten the minimum', () => {
    expect(retentionDue({ anchor, minimum, organizationMonths: 12 })).toBe('2025-03-31');
  });

  it('clamps to the end of a shorter month', () => {
    expect(retentionDue({ anchor: date('2024-02-29'), minimum: { months: 12, awaitingValidation: false }, organizationMonths: null })).toBe('2025-02-28');
  });

  it('retains without end when the pack lists no minimum, whatever the Organization chose', () => {
    expect(retentionDue({ anchor, minimum: null, organizationMonths: 12 })).toBeNull();
    expect(retentionDue({ anchor, minimum: null, organizationMonths: null })).toBeNull();
  });

  it('is due on its first day and after, never when retained without end', () => {
    expect(isDue(date('2025-03-31'), date('2025-03-30'))).toBe(false);
    expect(isDue(date('2025-03-31'), date('2025-03-31'))).toBe(true);
    expect(isDue(null, date('2999-01-01'))).toBe(false);
  });
});

describe('checkOrganizationPeriod', () => {
  it('refuses a period below the legal minimum', () => {
    expect(checkOrganizationPeriod(59, minimum)).toEqual({ ok: false, problem: 'below_minimum', minimumMonths: 60 });
  });

  it('accepts the minimum and anything longer', () => {
    expect(checkOrganizationPeriod(60, minimum)).toEqual({ ok: true });
    expect(checkOrganizationPeriod(240, minimum)).toEqual({ ok: true });
  });

  it('accepts any period when the pack lists no minimum', () => {
    expect(checkOrganizationPeriod(1, null)).toEqual({ ok: true });
  });

  it('refuses a negative or fractional period', () => {
    expect(checkOrganizationPeriod(-1, null)).toEqual({ ok: false, problem: 'not_whole_months' });
    expect(checkOrganizationPeriod(1.5, minimum)).toEqual({ ok: false, problem: 'not_whole_months' });
  });
});

describe('proposeFrom', () => {
  const ana = Id.parse('0190f5a4-0000-7000-8000-000000000001');
  const bruno = Id.parse('0190f5a4-0000-7000-8000-000000000002');
  const industria = Id.parse('0190f5a4-0000-7000-8000-0000000000a1');
  const logistica = Id.parse('0190f5a4-0000-7000-8000-0000000000a2');
  const today = date('2026-11-14');
  const due = date('2026-01-01');
  const record = (personId: Id, legalEntityId = industria, activity = 'payroll.records') => ({ personId, legalEntityId, activity });

  it('lists due records that no hold covers', () => {
    const proposal = proposeFrom([{ record: record(ana), due, erasable: true }, { record: record(bruno), due, erasable: true }], [], today);
    expect(proposal.disposable).toEqual([record(ana), record(bruno)]);
    expect(proposal.held).toEqual([]);
  });

  it('removes a record a hold covers', () => {
    const proposal = proposeFrom(
      [{ record: record(ana), due, erasable: true }, { record: record(bruno), due, erasable: true }],
      [{ personId: ana, legalEntityId: null, activity: null }],
      today,
    );
    expect(proposal.disposable).toEqual([record(bruno)]);
    expect(proposal.held).toEqual([record(ana)]);
  });

  it('matches every named part of a hold\'s scope', () => {
    const hold = { personId: null, legalEntityId: logistica, activity: 'payroll.records' };
    const proposal = proposeFrom(
      [{ record: record(ana, industria), due, erasable: true }, { record: record(bruno, logistica), due, erasable: true }, { record: record(bruno, logistica, 'time.punches'), due, erasable: true }],
      [hold],
      today,
    );
    expect(proposal.held).toEqual([record(bruno, logistica)]);
    expect(proposal.disposable).toEqual([record(ana, industria), record(bruno, logistica, 'time.punches')]);
  });

  it('lets a hold naming nothing cover the whole Organization', () => {
    const proposal = proposeFrom([{ record: record(ana), due, erasable: true }], [{ personId: null, legalEntityId: null, activity: null }], today);
    expect(proposal.disposable).toEqual([]);
  });

  it('leaves out records not yet due, retained without end, or with nothing to erase them', () => {
    const proposal = proposeFrom(
      [
        { record: record(ana), due: date('2027-01-01'), erasable: true },
        { record: record(bruno), due: null, erasable: true },
        { record: record(bruno, logistica), due, erasable: false },
      ],
      [],
      today,
    );
    expect(proposal).toEqual({ disposable: [], held: [] });
  });
});

describe('the pack\'s default period', () => {
  const candidates = { months: 0, awaitingValidation: true, defaultMonths: 24 };

  it('is used while the Organization chose none: max(minimum, organization ?? default ?? 0)', () => {
    expect(retentionMonths(candidates, null)).toBe(24);
    expect(retentionDue({ anchor, minimum: candidates, organizationMonths: null })).toBe('2022-03-31');
  });

  it('gives way to the Organization\'s period, shorter or longer, never below the minimum', () => {
    expect(retentionMonths(candidates, 6)).toBe(6);
    expect(retentionMonths(candidates, 36)).toBe(36);
    expect(retentionMonths({ months: 12, awaitingValidation: false, defaultMonths: 24 }, 3)).toBe(12);
    expect(checkOrganizationPeriod(0, candidates)).toEqual({ ok: true });
  });

  it('never shortens the minimum, and a minimum of zero without default or period is due at once', () => {
    expect(retentionMonths({ months: 60, awaitingValidation: false, defaultMonths: 12 }, null)).toBe(60);
    expect(retentionDue({ anchor, minimum: { months: 0, awaitingValidation: false }, organizationMonths: null })).toBe('2020-03-31');
    expect(retentionMonths(null, 12)).toBeNull();
  });
});

describe('awaitsConfirmation', () => {
  const candidates = { months: 0, awaitingValidation: true, defaultMonths: 24 };

  it('waits while a pack default applies and the period in force was not confirmed', () => {
    expect(awaitsConfirmation(candidates, null, undefined)).toBe(true);
    expect(awaitsConfirmation(candidates, null, 24)).toBe(false);
    expect(awaitsConfirmation(candidates, 12, 24)).toBe(true);
    expect(awaitsConfirmation(candidates, 12, 12)).toBe(false);
  });

  it('never waits for a rule without a default, or without a minimum', () => {
    expect(awaitsConfirmation(minimum, null, undefined)).toBe(false);
    expect(awaitsConfirmation(null, null, undefined)).toBe(false);
  });
});

describe('holds on record instances', () => {
  const ana = Id.parse('0190f5a4-0000-7000-8000-000000000001');
  const entity = Id.parse('0190f5a4-0000-7000-8000-0000000000a1');
  const first = { kind: 'fixture_candidacy', id: Id.parse('0190f5a4-0000-7000-8000-0000000000c1') };
  const second = { kind: 'fixture_candidacy', id: Id.parse('0190f5a4-0000-7000-8000-0000000000c2') };
  const record = (instance: typeof first) => ({ personId: ana, legalEntityId: entity, activity: 'recruiting.selection', instance });
  const today = date('2026-11-14');
  const due = date('2026-01-01');

  it('keeps only the instance a hold names, and a hold without instance keeps every one', () => {
    const candidates = [{ record: record(first), due, erasable: true }, { record: record(second), due, erasable: true }];
    const one = proposeFrom(candidates, [{ personId: null, legalEntityId: null, activity: null, instance: first }], today);
    expect(one).toEqual({ disposable: [record(second)], held: [record(first)] });
    const all = proposeFrom(candidates, [{ personId: ana, legalEntityId: null, activity: null }], today);
    expect(all.disposable).toEqual([]);
  });
});
