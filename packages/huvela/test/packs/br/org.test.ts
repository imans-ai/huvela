/**
 * Golden cases of the `br` pack's `org.attributes` implementation: the CBO on a Job, checked
 * against the dataset `org.cbo` (Ministry of Labour, CBO 2002, Portaria nº 397 of 9 October 2002)
 * on the fact date, and the occupation group it derives from it (the CBO family).
 */
import { describe, expect, it } from 'vitest';
import { readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { brCbo, brOrgAttributes } from '../../../server/packs/br/org';
import { formatCbo, normaliseCbo } from '../../../server/packs/br/org/domain/cbo';

const day = (text: string) => LocalDate.parse(text);
const port = brOrgAttributes.implementation;
const job = (attributes: Record<string, unknown>) => ({ code: 'ANA-03', title: 'Analista de Recursos Humanos', usableAsFunction: false, attributes, schemaVersion: null });

describe('the CBO of a Job', () => {
  it('ships official titles and marks its version incomplete', () => {
    const version = brCbo.dataset.versions[0]!;
    expect(version.incomplete).toBe('huvela.pack.br.org.datasets.cbo_incomplete');
    expect(version.content.rows.find(row => row.code === '252405')).toEqual({ code: '252405', title: 'Analista de recursos humanos' });
    expect(version.content.rows.every(row => /^\d{6}$/.test(row.code))).toBe(true);
  });

  it('accepts a code of the table in force, typed with or without its separator, and stores the six digits', () => {
    expect(normaliseCbo('2524-05')).toBe('252405');
    expect(formatCbo('252405')).toBe('2524-05');
    expect(port.validateJob(job({ cbo: '2524-05', demandsProfessionalTraining: false, differentiatedCategory: false }), day('2026-11-14')))
      .toEqual({ valid: true, value: { cbo: '252405', demandsProfessionalTraining: false, differentiatedCategory: false }, schemaVersion: '1' });
  });

  it('knows a code on one date and not on another: before CBO 2002 and past the coverage', () => {
    expect(port.validateJob(job({ cbo: '252405' }), day('2002-10-08'))).toEqual({ valid: false, issues: [{ path: ['cbo'], i18nKey: 'huvela.pack.br.org.errors.cbo_not_in_force' }] });
    expect(readDataset(brCbo, day('2028-01-01'))).toMatchObject({ status: 'stale_dataset' });
    expect(port.validateJob(job({ cbo: '252405' }), day('2028-01-01'))).toEqual({ valid: false, issues: [{ path: ['cbo'], i18nKey: 'huvela.pack.br.org.errors.cbo_stale' }] });
  });

  it('refuses a code not in the table, a malformed one, a wrong type and an unknown attribute', () => {
    const on = day('2026-11-14');
    expect(port.validateJob(job({ cbo: '999999' }), on)).toMatchObject({ valid: false, issues: [{ i18nKey: 'huvela.pack.br.org.errors.cbo_unknown' }] });
    expect(port.validateJob(job({ cbo: '2524' }), on)).toMatchObject({ valid: false, issues: [{ i18nKey: 'huvela.pack.br.org.errors.invalid' }] });
    expect(port.validateJob(job({ demandsProfessionalTraining: 'yes' }), on)).toMatchObject({ valid: false, issues: [{ path: ['demandsProfessionalTraining'] }] });
    expect(port.validateJob(job({ union: 'x' }), on)).toMatchObject({ valid: false, issues: [{ i18nKey: 'huvela.pack.br.org.errors.unknown' }] });
    expect(port.validateJob(job({ cbo: '' }), on)).toEqual({ valid: true, value: {}, schemaVersion: '1' });
  });

  it('puts a Job in its CBO family, the first four digits, and in none without a CBO', () => {
    expect(port.occupationGroup({ attributes: { cbo: '252405' } }, day('2026-11-14'))).toBe('2524');
    expect(port.occupationGroup({ attributes: { cbo: '2524-05' } }, day('2026-11-14'))).toBe('2524');
    expect(port.occupationGroup({ attributes: {} }, day('2026-11-14'))).toBeNull();
    expect(port.occupationGroup({ attributes: { cbo: '2524' } }, day('2026-11-14'))).toBeNull();
  });

  it('declares the three fields of its schema', () => {
    expect(port.jobSchema(day('2026-11-14')).fields.map(field => [field.key, field.type])).toEqual([['cbo', 'code'], ['demandsProfessionalTraining', 'boolean'], ['differentiatedCategory', 'boolean']]);
  });
});
