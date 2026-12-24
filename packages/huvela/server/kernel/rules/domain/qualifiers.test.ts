/**
 * Qualified Rule Parameters, pure: the closed schema, qualifier values and rows
 * checked against it, the stored form, and how `decide` narrows rows to the one that matches before
 * the pack ranks anything, refusing to compare money across currencies or units.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../ids';
import { LocalDate } from '../../time';
import { type FloorCheck, type OfferedCandidate, type ParameterRules, type PrecedenceInput, type RuleParameter, decide } from './decide';
import { type QualifierSchema, checkQualifierSchema, decodeRuleEntry, encodeRuleEntry, matchingRows, parseQualifierValues, parseRuleEntry } from './qualifiers';
import { type MoneyValue, compareRuleValues } from './values';

const day = (text: string) => LocalDate.parse(text);
const JOB_A = '00000000-0000-4000-8000-00000000000a' as Id;
const JOB_B = '00000000-0000-4000-8000-00000000000b' as Id;
const schema: QualifierSchema = checkQualifierSchema('test.floor', {
  job: { kind: 'id' },
  hours_band: { kind: 'code', values: ['h44', 'h36'] },
  hire_month: { kind: 'integer', min: 1, max: 12 },
});
const floor: RuleParameter = { key: 'test.floor', type: 'money', unit: 'per_month', labelKey: 'x', qualifiers: schema, example: false };
const brl = (amount: string, unit: MoneyValue['unit'] = 'per_month'): MoneyValue => ({ amount, currency: 'BRL', unit });

describe('the qualifier schema', () => {
  it('is closed: snake_case names, known kinds, distinct codes, ordered bounds', () => {
    expect(schema).toEqual({ job: { kind: 'id' }, hours_band: { kind: 'code', values: ['h44', 'h36'] }, hire_month: { kind: 'integer', min: 1, max: 12 } });
    expect(() => checkQualifierSchema('test.x', { 'Hours-Band': { kind: 'id' } })).toThrow(/snake_case/);
    expect(() => checkQualifierSchema('test.x', { band: { kind: 'code', values: ['a', 'a'] } })).toThrow(/distinct/);
    expect(() => checkQualifierSchema('test.x', { month: { kind: 'integer', min: 12, max: 1 } })).toThrow(/bounds/);
    expect(() => checkQualifierSchema('test.x', { other: { kind: 'text' } as never })).toThrow(/kind/);
  });

  it('checks qualifier values: unknown names and values of the wrong kind are refused at their path', () => {
    expect(parseQualifierValues(schema, { job: JOB_A, hire_month: 3 })).toEqual({ hire_month: 3, job: JOB_A });
    expect(parseQualifierValues(schema, undefined)).toEqual({});
    const refusal = (raw: unknown, code: string, path: (string | number)[]) =>
      expect(() => parseQualifierValues(schema, raw)).toThrow(expect.objectContaining({ code: 'invalid_input', i18nKey: `huvela.rules.errors.${code}`, details: { issues: [expect.objectContaining({ path })] } }));
    refusal({ grade: 'g1' }, 'qualifier_unknown', ['qualifiers', 'grade']);
    refusal({ job: 'not-an-id' }, 'qualifier_value', ['qualifiers', 'job']);
    refusal({ hours_band: 'h40' }, 'qualifier_value', ['qualifiers', 'hours_band']);
    refusal({ hire_month: 13 }, 'qualifier_value', ['qualifiers', 'hire_month']);
    refusal({ hire_month: '3' }, 'qualifier_value', ['qualifiers', 'hire_month']);
    refusal(['job'], 'qualifiers', ['qualifiers']);
  });
});

describe('qualified entries', () => {
  it('take one value or rows; rows are stored as JSON and read back', () => {
    expect(parseRuleEntry(floor, { amount: '1700', currency: 'BRL', unit: 'per_month' })).toEqual(brl('1700.00'));
    const entry = parseRuleEntry(floor, { rows: [{ qualifiers: { job: JOB_A }, value: brl('2500') }, { qualifiers: {}, value: brl('1800') }] });
    expect(entry).toEqual({ rows: [{ qualifiers: { job: JOB_A }, value: brl('2500.00') }, { qualifiers: {}, value: brl('1800.00') }] });
    expect(decodeRuleEntry(floor, encodeRuleEntry(entry))).toEqual(entry);
    expect(decodeRuleEntry(floor, encodeRuleEntry(brl('1700.00')))).toEqual(brl('1700.00'));
  });

  it('refuse empty rows, repeated qualifiers, rows on an unqualified parameter and a row value of the wrong type', () => {
    const premium: RuleParameter = { key: 'test.premium', type: 'rate', unit: 'fraction', labelKey: 'x', qualifiers: {}, example: false };
    expect(() => parseRuleEntry(floor, { rows: [] })).toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.rows_required' }));
    expect(() => parseRuleEntry(floor, { rows: [{ qualifiers: { job: JOB_A }, value: brl('1') }, { qualifiers: { job: JOB_A }, value: brl('2') }] }))
      .toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.row_repeated', details: { issues: [expect.objectContaining({ path: ['value', 'rows', 1, 'qualifiers'] })] } }));
    expect(() => parseRuleEntry(premium, { rows: [{ qualifiers: {}, value: '0.5' }] })).toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.rows_unqualified' }));
    expect(() => parseRuleEntry(floor, { rows: [{ qualifiers: {}, value: '1700' }] }))
      .toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.value_money', details: { issues: [expect.objectContaining({ path: ['value', 'rows', 0, 'value'] })] } }));
  });

  it('match a row when every qualifier it names has the value asked', () => {
    const rows = [
      { qualifiers: { job: JOB_A }, value: brl('1') },
      { qualifiers: { job: JOB_A, hours_band: 'h36' }, value: brl('2') },
      { qualifiers: {}, value: brl('3') },
    ];
    expect(matchingRows(rows, { job: JOB_B })).toEqual([2]);
    expect(matchingRows(rows, { job: JOB_A, hours_band: 'h44' })).toEqual([0, 2]);
    expect(matchingRows(rows.slice(0, 2), {})).toEqual([]);
  });
});

describe('decide over rows and money', () => {
  const FLOOR = brl('1621.00');
  const rules: ParameterRules = {
    datasetKey: null,
    statutory: null,
    statutoryLabelKey: null,
    precedence: (input: PrecedenceInput) => {
      const floorChecks: FloorCheck[] = input.candidates.filter(item => item.value !== null).map(item => ({
        candidateId: item.id,
        bound: 'minimum',
        limit: FLOOR,
        passed: (compareRuleValues('money', item.value!, FLOOR) ?? -1) >= 0,
        reference: 'Lei de teste art. 1',
      }));
      return { status: 'resolved', winner: input.candidates[0]!.id, floorChecks };
    },
  };
  const offered = (value: OfferedCandidate['value']): OfferedCandidate => ({
    id: 'company_policy:1',
    source: 'company_policy',
    value,
    validFrom: day('2026-01-01'),
    validTo: null,
    origin: { labelKey: 'x', label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts: {},
  });
  const run = (value: OfferedCandidate['value'], qualifiers = {}) =>
    decide({ parameter: floor, date: day('2026-11-14'), qualifiers, rules, statutory: { status: 'none' }, gathered: [offered(value)] });
  const rows = { rows: [{ qualifiers: { job: JOB_A }, value: brl('2500.00') }, { qualifiers: { hours_band: 'h44' }, value: brl('2000.00') }] };

  it('narrows rows to the one that matches and keeps it on the winner', () => {
    const result = run(rows, { job: JOB_A, hours_band: 'h36' });
    expect(result).toMatchObject({ status: 'resolved', value: brl('2500.00') });
    expect(result.winner).toMatchObject({ id: 'company_policy:1#0', row: { index: 0, qualifiers: { job: JOB_A } } });
  });

  it('needs review without a matching row and is a conflict with two', () => {
    expect(run(rows, { job: JOB_B })).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_qualified_row' });
    expect(run(rows, { job: JOB_A, hours_band: 'h44' })).toMatchObject({
      status: 'conflict', reasonKey: 'huvela.rules.reasons.overlapping_rows', conflict: ['company_policy:1#0', 'company_policy:1#1'],
    });
  });

  it('marks a floor check between amounts of different units or currencies and answers needs_review, whatever the pack said', () => {
    const result = run(brl('15.00', 'per_hour'));
    expect(result).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.unit_mismatch', value: null });
    expect(result.floorChecks).toEqual([expect.objectContaining({ passed: false, mismatch: true })]);
    expect(run({ amount: '3000.00', currency: 'EUR', unit: 'per_month' })).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.unit_mismatch' });
    expect(run(brl('1600.00'))).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
    expect(run(brl('1700.00'))).toMatchObject({ status: 'resolved', floorChecks: [expect.objectContaining({ passed: true })] });
  });
});
