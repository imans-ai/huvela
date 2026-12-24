/**
 * Golden cases of the Brazil pack's `pay.adjustment.planRows`, one per clause semantic (not
 * legal advice). Points awaiting specialist
 * validation are named in each case: br.pay.readjustment-proportionality,
 * br.pay.readjustment-offsets, br.pay.readjustment-retroactive and br.pay.readjustment-leavers.
 */
import { describe, expect, it } from 'vitest';
import type { PlanningSegment, PlanningSubject, ReadjustmentClause } from '../../../server/areas/pay';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { brPayAdjustment } from '../../../server/packs/br/pay/adjustment';
import { planReadjustmentRows } from '../../../server/packs/br/pay/domain/readjustment';

const d = (text: string) => LocalDate.parse(text);
const EFFECT = d('2026-01-01');
let rows = 0;
const id = (name: string) => `0190a000-0000-7000-8000-${name.padStart(12, '0')}` as Id;

const clause = (terms: Partial<ReadjustmentClause> = {}): ReadjustmentClause => ({
  agreementTitle: 'CCT Metalúrgicos (fictícia)',
  clauseNumber: 'Cláusula 4ª',
  text: 'Reajuste salarial de 5% a partir de 1º de janeiro.',
  effectDate: EFFECT,
  previousDataBase: d('2025-01-01'),
  rate: '0.05',
  fixedAmount: null,
  ceiling: null,
  proportionality: null,
  offsetsPriorRaises: false,
  ...terms,
});

function segment(from: string, to: string, amount: string | null, extra: Partial<PlanningSegment> = {}): PlanningSegment {
  rows += 1;
  return { from: d(from), to: d(to), amount, currency: 'BRL', payUnit: 'monthly', rowId: id(String(rows)), compensable: null, ...extra };
}

function subject(segments: readonly PlanningSegment[], extra: Partial<PlanningSubject> = {}): PlanningSubject {
  rows += 1;
  return { relationshipId: id(`9${rows}`), start: d('2020-03-02'), end: null, applies: true, segments, ...extra };
}

const one = (terms: Partial<ReadjustmentClause>, person: PlanningSubject) => planReadjustmentRows(clause(terms), [person], EFFECT)[0]!;

describe('the readjustment of a base (the full readjustment)', () => {
  it('applies the rate to the base pay in force the day before the effect date and rounds half up to the cent', () => {
    // Numerical example: R$ 3.000,00 on 31/12, 5% from 01/01, becomes R$ 3.150,00.
    const row = one({}, subject([segment('2020-03-02', '2026-11-30', '3000.00')]));
    expect(row).toMatchObject({ state: 'resolved', oldAmount: '3000.00', proposedAmount: '3150.00', currency: 'BRL', payUnit: 'monthly', leaver: false, segments: [] });
    expect(row.explanation.map(line => line.key)).toEqual(['base', 'rate', 'increase']);
    expect(row.explanation[1]!.params).toEqual({ rate: '5' });
    expect(one({ rate: '0.055' }, subject([segment('2020-03-02', '2026-11-30', '2345.67')]))).toMatchObject({ proposedAmount: '2474.68' });
  });

  it('applies the rate to an hourly base as well', () => {
    expect(one({ rate: '0.055' }, subject([segment('2020-03-02', '2026-11-30', '12.50', { payUnit: 'hourly' })]))).toMatchObject({ state: 'resolved', proposedAmount: '13.19', payUnit: 'hourly' });
  });

  it('picks the band of the base for banded percentages, the open band above the others', () => {
    const banded = { rows: [{ qualifiers: { salary_up_to: 5000 }, value: '0.06' }, { qualifiers: { salary_up_to: 10000 }, value: '0.05' }, { qualifiers: {}, value: '0.03' }] };
    expect(one({ rate: banded }, subject([segment('2020-03-02', '2026-11-30', '5000.00')]))).toMatchObject({ proposedAmount: '5300.00', explanation: expect.arrayContaining([{ key: 'band', params: { rate: '6', upTo: '5000' } }]) });
    expect(one({ rate: banded }, subject([segment('2020-03-02', '2026-11-30', '8000.00')]))).toMatchObject({ proposedAmount: '8400.00' });
    expect(one({ rate: banded }, subject([segment('2020-03-02', '2026-11-30', '20000.00')]))).toMatchObject({ proposedAmount: '20600.00', explanation: expect.arrayContaining([{ key: 'band_above', params: { rate: '3', above: '10000' } }]) });
  });

  it('leaves a banded clause for review when no band covers the base, the bands overlap or the base is not monthly', () => {
    const closed = { rows: [{ qualifiers: { salary_up_to: 5000 }, value: '0.06' }] };
    expect(one({ rate: closed }, subject([segment('2020-03-02', '2026-11-30', '6000.00')]))).toMatchObject({ state: 'needs_review', reason: 'no_band', proposedAmount: null });
    const overlapping = { rows: [{ qualifiers: {}, value: '0.06' }, { qualifiers: {}, value: '0.05' }] };
    expect(one({ rate: overlapping }, subject([segment('2020-03-02', '2026-11-30', '6000.00')]))).toMatchObject({ state: 'needs_review', reason: 'bands_overlap' });
    expect(one({ rate: closed }, subject([segment('2020-03-02', '2026-11-30', '12.00', { payUnit: 'hourly' })]))).toMatchObject({ state: 'needs_review', reason: 'band_needs_monthly' });
  });

  it('caps the increase at the ceiling, and takes a fixed amount as the least increase', () => {
    expect(one({ ceiling: { amount: '400.00', currency: 'BRL', unit: 'per_month' } }, subject([segment('2020-03-02', '2026-11-30', '12000.00')])))
      .toMatchObject({ proposedAmount: '12400.00', explanation: expect.arrayContaining([{ key: 'ceiling', params: { amount: '400.00' } }]) });
    expect(one({ fixedAmount: { amount: '150.00', currency: 'BRL', unit: 'per_month' } }, subject([segment('2020-03-02', '2026-11-30', '2000.00')]))).toMatchObject({ proposedAmount: '2150.00' });
    expect(one({ rate: null, fixedAmount: { amount: '150.00', currency: 'BRL', unit: 'per_month' } }, subject([segment('2020-03-02', '2026-11-30', '9000.00')])))
      .toMatchObject({ proposedAmount: '9150.00', explanation: expect.arrayContaining([{ key: 'fixed', params: { amount: '150.00' } }]) });
    expect(one({ ceiling: { amount: '40.00', currency: 'BRL', unit: 'per_month' } }, subject([segment('2020-03-02', '2026-11-30', '12.00', { payUnit: 'hourly' })])))
      .toMatchObject({ state: 'needs_review', reason: 'ceiling_needs_monthly' });
  });
});

describe('proportionality for hires after the previous data-base (needs-validation: br.pay.readjustment-proportionality)', () => {
  it('gives the share the clause states for the month of hire', () => {
    // 6% × 3/12 = 1,5%; R$ 2.000 becomes R$ 2.030 (the clause states 3/12 for April).
    const shares = { rows: [{ qualifiers: { hire_month: 4 }, value: '0.25' }] };
    const row = one({ rate: '0.06', proportionality: shares }, subject([segment('2025-04-20', '2026-11-30', '2000.00')], { start: d('2025-04-20') }));
    expect(row).toMatchObject({ state: 'resolved', proposedAmount: '2030.00' });
    expect(row.explanation).toContainEqual({ key: 'proportional', params: { share: '25', month: '4' } });
  });

  it('stays for review when the clause states no share for the month, or none at all; never a 1/12 guess', () => {
    const hired = () => subject([segment('2025-06-02', '2026-11-30', '2000.00')], { start: d('2025-06-02') });
    expect(one({ proportionality: { rows: [{ qualifiers: { hire_month: 4 }, value: '0.25' }] } }, hired())).toMatchObject({ state: 'needs_review', reason: 'proportionality_row_missing' });
    expect(one({}, hired())).toMatchObject({ state: 'needs_review', reason: 'proportionality_missing' });
    expect(one({ proportionality: '0.5' }, hired())).toMatchObject({ state: 'resolved', proposedAmount: '2050.00' });
  });

  it('does not reduce someone hired on or before the previous data-base', () => {
    expect(one({}, subject([segment('2025-01-01', '2026-11-30', '2000.00')], { start: d('2025-01-01') }))).toMatchObject({ state: 'resolved', proposedAmount: '2100.00' });
  });
});

describe('compensable increases (needs-validation: br.pay.readjustment-offsets)', () => {
  it('offsets a compensable raise since the previous data-base and keeps a merit raise', () => {
    // R$ 3.000 with an advance of R$ 100 in July: 5% of R$ 3.000 is R$ 150, less R$ 100 → R$ 3.150.
    const advance = subject([segment('2020-03-02', '2025-06-30', '3000.00'), segment('2025-07-01', '2026-11-30', '3100.00', { compensable: true })]);
    const row = one({ offsetsPriorRaises: true }, advance);
    expect(row).toMatchObject({ state: 'resolved', oldAmount: '3100.00', proposedAmount: '3150.00', offsets: [{ from: '2025-07-01', amount: '100.00' }] });
    expect(row.explanation.map(line => line.key)).toEqual(['base', 'rate', 'offset', 'increase']);
    const merit = subject([segment('2020-03-02', '2025-06-30', '3000.00'), segment('2025-07-01', '2026-11-30', '3300.00', { compensable: false })]);
    expect(one({ offsetsPriorRaises: true }, merit)).toMatchObject({ proposedAmount: '3465.00', offsets: [] });
  });

  it('never lowers base pay when the offset exceeds the readjustment, and ignores offsets the clause does not allow', () => {
    const large = subject([segment('2020-03-02', '2025-06-30', '3000.00'), segment('2025-07-01', '2026-11-30', '3400.00', { compensable: true })]);
    expect(one({ offsetsPriorRaises: true }, large)).toMatchObject({ proposedAmount: '3400.00', explanation: expect.arrayContaining([{ key: 'increase', params: { amount: '0.00' } }]) });
    expect(one({ offsetsPriorRaises: false }, large)).toMatchObject({ proposedAmount: '3570.00', offsets: [] });
  });
});

describe('a retroactive clause rebuilds every later interval (needs-validation: br.pay.readjustment-retroactive)', () => {
  it('carries the increase into each later row of base pay, a later compensable raise absorbing what it covers', () => {
    const person = subject([
      segment('2020-03-02', '2025-12-31', '3000.00'),
      segment('2026-01-01', '2026-03-31', '3000.00'),
      segment('2026-04-01', '2026-07-31', '3300.00', { compensable: false }),
      segment('2026-08-01', '2026-11-30', '3350.00', { compensable: true }),
    ]);
    // The row of 2026-01-01 is a later row of its own: the rebuild starts there.
    const row = one({ offsetsPriorRaises: true }, person);
    expect(row).toMatchObject({ state: 'resolved', oldAmount: '3000.00', proposedAmount: '3150.00' });
    expect(row.segments.map(item => [item.from, item.oldAmount, item.newAmount])).toEqual([
      ['2026-04-01', '3300.00', '3450.00'],
      ['2026-08-01', '3350.00', '3450.00'],
    ]);
  });

  it('starts from the row in force on the effect date when one starts that day', () => {
    const person = subject([segment('2020-03-02', '2025-12-31', '3000.00'), segment('2026-01-01', '2026-11-30', '3300.00')]);
    expect(one({}, person)).toMatchObject({ oldAmount: '3000.00', proposedAmount: '3450.00', segments: [] });
  });

  it('leaves a row for review when a later interval changes the Pay Unit', () => {
    const person = subject([segment('2020-03-02', '2026-03-31', '3000.00'), segment('2026-04-01', '2026-11-30', '15.00', { payUnit: 'hourly' })]);
    expect(one({}, person)).toMatchObject({ state: 'needs_review', reason: 'unit_changed' });
  });
});

describe('who the rows are for', () => {
  it('excludes a relationship the agreement is not confirmed to cover', () => {
    expect(one({}, subject([segment('2020-03-02', '2026-11-30', '3000.00')], { applies: false }))).toMatchObject({ state: 'excluded', reason: 'not_covered', oldAmount: '3000.00', proposedAmount: null });
  });

  it('marks someone who left after the data-base as a leaver, rebuilt up to the last day (needs-validation: br.pay.readjustment-leavers)', () => {
    const left = subject([segment('2020-03-02', '2025-12-31', '3000.00'), segment('2026-01-01', '2026-05-31', '3000.00')], { end: d('2026-05-31') });
    const row = one({}, left);
    expect(row).toMatchObject({ state: 'resolved', leaver: true, proposedAmount: '3150.00' });
    expect(row.explanation.at(-1)).toEqual({ key: 'leaver', params: { date: '2026-05-31' } });
  });

  it('leaves for review a relationship with no base pay or with variable pay only', () => {
    expect(one({}, subject([]))).toMatchObject({ state: 'needs_review', reason: 'no_base_pay' });
    expect(one({}, subject([segment('2020-03-02', '2026-11-30', null, { payUnit: 'variable_only' })]))).toMatchObject({ state: 'needs_review', reason: 'no_amount' });
  });

  it('answers through the port, one row per relationship', () => {
    const person = subject([segment('2020-03-02', '2026-11-30', '3000.00')]);
    expect(brPayAdjustment.implementation.planRows(clause(), [person, person], EFFECT)).toHaveLength(1);
  });
});
