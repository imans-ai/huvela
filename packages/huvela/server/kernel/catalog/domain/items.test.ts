import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { activeOn, checkOrganizationCode, normalizeLabels, resolveLabel, usableFor } from './items';

const day = (text: string) => LocalDate.parse(text);

describe('label resolution', () => {
  const labels = { 'pt-br': 'Acordo mútuo', 'en': 'Mutual agreement', 'es': 'Acuerdo mutuo' };

  it('takes the reader\'s locale first', () => {
    expect(resolveLabel(labels, 'es', 'pt-br')).toBe('Acuerdo mutuo');
  });

  it('then the same language in another region', () => {
    expect(resolveLabel({ 'pt-br': 'Acordo mútuo', 'en': 'Mutual agreement' }, 'pt-pt', 'en')).toBe('Acordo mútuo');
  });

  it('then the Organization\'s default data locale', () => {
    expect(resolveLabel({ 'pt-br': 'Acordo mútuo', 'en': 'Mutual agreement' }, 'es', 'pt-br')).toBe('Acordo mútuo');
  });

  it('then any label, the same one every time', () => {
    expect(resolveLabel({ 'pt-br': 'Acordo mútuo', 'en': 'Mutual agreement' }, 'es', 'fr')).toBe('Mutual agreement');
    expect(resolveLabel({ 'pt-br': 'Acordo mútuo', 'en': 'Mutual agreement' }, null, null)).toBe('Mutual agreement');
  });

  it('is null when the Organization stored no label', () => {
    expect(resolveLabel({}, 'en', 'pt-br')).toBeNull();
    expect(resolveLabel({ en: '  ' }, 'en', 'pt-br')).toBeNull();
  });
});

describe('labels as stored', () => {
  it('trims, drops empty ones and lowercases locales', () => {
    expect(normalizeLabels({ 'pt-BR': ' Acordo ', 'en': '' })).toEqual({ labels: { 'pt-br': 'Acordo' } });
  });

  it('needs at least one label, a locale code and a short text', () => {
    expect(normalizeLabels({ en: ' ' })).toEqual({ refused: 'label_required' });
    expect(normalizeLabels({ 'not a locale': 'x' })).toEqual({ refused: 'label_locale' });
    expect(normalizeLabels({ en: 'x'.repeat(201) })).toEqual({ refused: 'label_length' });
  });
});

describe('an Organization Item\'s code', () => {
  const official = new Set(['01', '02', 'acordo']);

  it('cannot take the code of an Official Item', () => {
    expect(checkOrganizationCode('02', official)).toBe('official_code');
    expect(checkOrganizationCode('acordo', official)).toBe('official_code');
  });

  it('has the shape of a code', () => {
    expect(checkOrganizationCode('Acordo Mútuo', official)).toBe('invalid_code');
    expect(checkOrganizationCode('', official)).toBe('invalid_code');
    expect(checkOrganizationCode('tecnico_profissional', official)).toBeNull();
  });
});

describe('active dates', () => {
  it('holds from the first day until the day before the end', () => {
    const item = { activeFrom: day('2026-01-01'), activeUntil: day('2026-07-01') };
    expect(activeOn(item, day('2025-12-31'))).toBe(false);
    expect(activeOn(item, day('2026-01-01'))).toBe(true);
    expect(activeOn(item, day('2026-06-30'))).toBe(true);
    expect(activeOn(item, day('2026-07-01'))).toBe(false);
    expect(activeOn({ activeFrom: day('2026-01-01'), activeUntil: null }, day('2099-01-01'))).toBe(true);
  });
});

describe('a required mapping', () => {
  const codes = new Set(['01', '02']);
  const requiring = { code: 'br', mappingRequired: true, officialCodes: codes };

  it('is enforced where the pack requires it', () => {
    expect(usableFor({ mapping: null }, requiring)).toBe(false);
    expect(usableFor({ mapping: { pack: 'br', code: '02', version: '2024.1' } }, requiring)).toBe(true);
  });

  it('must be to that pack, and to a code in the table in force', () => {
    expect(usableFor({ mapping: { pack: 'generic', code: '02', version: '1' } }, requiring)).toBe(false);
    expect(usableFor({ mapping: { pack: 'br', code: '09', version: '2020.1' } }, requiring)).toBe(false);
  });

  it('is not asked where the pack does not require it', () => {
    expect(usableFor({ mapping: null }, { code: 'generic', mappingRequired: false, officialCodes: new Set() })).toBe(true);
  });
});
