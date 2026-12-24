/**
 * The `br` pack's dataset `time-off.absence-types`: the eSocial
 * Tabela 18 motive code of every statutory type, checked line by line against the layout S-1.3
 * (cons. até NT 07/2026) and the MOS S-1.3. The golden table below is a transcription of the
 * official lines the dataset uses, with their dates; a code the dataset carries must be one of them
 * and in force over the whole version. Not legal advice.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';
import { brAbsenceTypes, brAbsenceTypesDataset } from '../../../server/packs/br/time-off';

const d = (text: string) => LocalDate.parse(text);
const versions = brAbsenceTypesDataset.dataset.versions;

/** Tabela 18, S-1.3 (cons. até NT 07/2026 rev. 24/09/2026): the lines the dataset uses. */
const TABELA_18: readonly { code: string; from: string; to: string | null }[] = [
  { code: '01', from: '2014-01-01', to: null },
  { code: '03', from: '2014-01-01', to: null },
  { code: '15', from: '2014-01-01', to: null },
  { code: '16', from: '2014-01-01', to: null },
  { code: '17', from: '2014-01-01', to: null },
  { code: '21', from: '2014-01-01', to: null },
  { code: '24', from: '2014-01-01', to: null },
  { code: '29', from: '2014-01-01', to: null },
  { code: '30', from: '2014-01-01', to: '2021-07-18' },
  { code: '46', from: '2027-01-01', to: null },
];

/** The motive of each statutory type on a date in the version from 2021-07-19 to 2026-12-31. */
const GOLDEN_2026: Readonly<Record<string, string | null>> = {
  'br.vacation': '15',
  'br.intern_recess': '15',
  'br.sickness': '03',
  'br.work_accident': '01',
  'br.maternity': '17',
  'br.paternity': null,
  'br.bereavement': null,
  'br.marriage': null,
  'br.blood_donation': null,
  'br.electoral_registration': null,
  'br.military_service': '29',
  'br.prenatal_appointment': null,
  'br.child_medical_followup': null,
  'br.partner_prenatal': null,
  'br.cancer_screening': null,
  'br.paid_leave': '16',
  'br.unpaid_leave': '21',
  'br.unjustified': null,
  'br.disciplinary_suspension': null,
  'br.officer_suspension': null,
  'br.union_mandate': '24',
};

/** Types without a motive because Tabela 18 lists none (MOS S-2230 item 2.2: not reported). */
const NOT_LISTED = [
  'br.paternity', 'br.bereavement', 'br.marriage', 'br.blood_donation', 'br.electoral_registration', 'br.prenatal_appointment',
  'br.child_medical_followup', 'br.partner_prenatal', 'br.cancer_screening', 'br.unjustified', 'br.disciplinary_suspension',
];

function motivesOn(on: string): Record<string, string | null> {
  const reading = readDataset(brAbsenceTypesDataset, d(on));
  if (reading.status !== 'found') throw new Error(`no version on ${on}`);
  return Object.fromEntries(reading.content.types.map(type => [type.code, type.officialCode]));
}

const versionOn = (on: string) => {
  const reading = readDataset(brAbsenceTypesDataset, d(on));
  return reading.status === 'found' ? reading.pin.version : reading.status;
};

describe('br time-off.absence-types', () => {
  it('validates every version with its hash, and keeps the first version for the dates before Tabela 18', () => {
    for (const version of versions) expect(version.hash, version.version).toBe(contentHash(version.content));
    expect(versionOn('2013-12-31')).toBe('2026-11-14');
    expect(motivesOn('2013-12-31')).toMatchObject({ 'br.vacation': '15', 'br.paid_leave': '16', 'br.sickness': null });
    expect(versionOn('2014-01-01')).toBe('2026-11-15.2014');
    expect(versionOn('2021-07-18')).toBe('2026-11-15.2014');
    expect(versionOn('2021-07-19')).toBe('2026-11-15.2021');
    expect(versionOn('2026-12-31')).toBe('2026-11-15.2021');
    expect(versionOn('2027-01-01')).toBe('2026-11-15.2027');
    expect(versionOn('2028-01-01')).toBe('stale_dataset');
  });

  it('gives the golden motive of every statutory type, and the changes of 2021 and 2027', () => {
    expect(motivesOn('2026-11-15')).toEqual(GOLDEN_2026);
    expect(motivesOn('2020-06-01')).toEqual({ ...GOLDEN_2026, 'br.disciplinary_suspension': '30' });
    expect(motivesOn('2027-03-01')).toEqual({ ...GOLDEN_2026, 'br.paternity': '46' });
  });

  it('carries only codes of Tabela 18 in force over the whole version', () => {
    for (const version of versions.filter(entry => entry.version !== '2026-11-14')) {
      for (const type of version.content.types) {
        if (type.officialCode === null) continue;
        const line = TABELA_18.find(entry => entry.code === type.officialCode);
        expect(line, `${version.version} ${type.code}`).toBeDefined();
        if (!line) continue;
        expect(version.validFrom >= d(line.from), `${version.version} ${type.code}`).toBe(true);
        if (line.to !== null) expect(version.validTo !== null && version.validTo <= d(line.to), `${version.version} ${type.code}`).toBe(true);
      }
    }
  });

  it('has the types vacation and leaves use in every checked version', () => {
    for (const version of versions.filter(entry => entry.version !== '2026-11-14')) {
      const codes = version.content.types.map(type => type.code);
      for (const code of ['br.vacation', 'br.sickness', 'br.work_accident', 'br.maternity', 'br.paternity', 'br.intern_recess']) expect(codes, version.version).toContain(code);
      expect(new Set(codes).size).toBe(codes.length);
    }
    const reading = brAbsenceTypes.implementation.packTypes(d('2026-11-15'));
    expect(reading.status === 'found' && reading.types.find(type => type.code === 'br.intern_recess')).toMatchObject({ category: 'vacation', officialCode: '15', legalSource: 'Lei 11.788/2008, art. 13' });
  });

  it('cites Tabela 18 and the MOS, explains every empty code, and stays marked incomplete', () => {
    const marked = readFileSync(fileURLToPath(new URL('../../../server/packs/br/time-off/datasets/absence-types.ts', import.meta.url)), 'utf8');
    const ids = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));
    for (const id of ['br.time-off.officer-suspension-motive', 'br.time-off.unpaid-leave-motive']) {
      expect(marked).toContain(`needs-validation: ${id}`);
      expect(ids).toContain(id);
    }
    const empty = Object.entries(GOLDEN_2026).filter(([, code]) => code === null).map(([code]) => code);
    expect(empty.filter(code => !NOT_LISTED.includes(code))).toEqual(['br.officer_suspension']);
    for (const version of versions.filter(entry => entry.version !== '2026-11-14')) {
      expect(version.sources.map(source => source.title).join(' | ')).toMatch(/Tabela 18.*Manual de Orientação do eSocial/);
      expect(version.incomplete).toBe('huvela.pack.br.time_off.datasets.absence_types_checked');
    }
  });

  it('has the copy of the new type and of the incomplete note in every locale', () => {
    for (const locale of ['pt-br', 'en', 'es']) {
      const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
      const file = readdirSync(folder).find(name => name === 'pack-br-time-off.json');
      const tree = JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as { huvela: { pack: { br: { time_off: { types: Record<string, unknown>; datasets: Record<string, unknown> } } } } };
      const copy = tree.huvela.pack.br.time_off;
      expect(copy.types.intern_recess, locale).toEqual(expect.any(String));
      expect(copy.datasets.absence_types_checked, locale).toEqual(expect.any(String));
    }
  });
});
