/**
 * The check of a pack-typed part against its description: only described fields are kept, each of
 * its kind, required ones present, a dependent field asked only when its switch is on; a country
 * with no description keeps an empty part.
 */
import { describe, expect, it } from 'vitest';
import { type RecordDescription, checkPart } from './records';

const description: RecordDescription = {
  kind: 'tax_profile',
  code: null,
  labelKey: 'huvela.test.profile',
  needsValidation: [],
  fields: [
    { key: 'concurrent', kind: 'boolean', required: true, labelKey: 'huvela.test.concurrent' },
    { key: 'indicator', kind: 'code', options: ['1', '2', '3'], required: true, when: 'concurrent', labelKey: 'huvela.test.indicator' },
    { key: 'cnae', kind: 'digits', length: 7, required: false, labelKey: 'huvela.test.cnae' },
    { key: 'fap', kind: 'decimal', min: 0.5, max: 2, required: false, labelKey: 'huvela.test.fap' },
    { key: 'year', kind: 'year', required: false, labelKey: 'huvela.test.year' },
  ],
};

const issues = (raw: unknown) => checkPart(description, raw).issues.map(issue => `${issue.field.join('.')}:${issue.labelKey.split('.').at(-1)}`);

describe('a pack part', () => {
  it('keeps the described fields only, shaped by kind', () => {
    expect(checkPart(description, { concurrent: true, indicator: '2', cnae: '29.30-1/01', fap: '1,15', year: 2026, other: 'dropped' }).value)
      .toEqual({ concurrent: true, indicator: '2', cnae: '2930101', fap: '1.15', year: '2026' });
    expect(checkPart(description, { concurrent: false }).value).toEqual({ concurrent: false });
  });

  it('asks a dependent field only when its switch is on', () => {
    expect(issues({ concurrent: true })).toEqual(['packData.indicator:required']);
    expect(issues({ concurrent: false })).toEqual([]);
    expect(issues({})).toEqual([]);
  });

  it('refuses a value of the wrong kind or outside its bounds', () => {
    expect(issues({ concurrent: 'yes' })).toEqual(['packData.concurrent:boolean']);
    expect(issues({ concurrent: true, indicator: '4' })).toEqual(['packData.indicator:code']);
    expect(issues({ cnae: '123' })).toEqual(['packData.cnae:digits']);
    expect(issues({ fap: '2.5' })).toEqual(['packData.fap:decimal']);
    expect(issues({ year: '26' })).toEqual(['packData.year:year']);
  });

  it('is empty, and only empty, where no pack types the record', () => {
    expect(checkPart(null, {})).toEqual({ value: {}, issues: [] });
    expect(checkPart(null, { anything: 1 }).issues.map(issue => issue.labelKey)).toEqual(['huvela.pay.tax.errors.records_only']);
  });
});
