/**
 * The `br` pack's statutory calendar (`agenda.statutory-calendar`): every deadline cites the law or
 * act it comes from, falls in one of the Agenda Families, names its copy in the three locales, and
 * says what could not be confirmed. Version `2026.2` is the reviewed correction of the first. The
 * dates it gives on a Brazilian Legal Entity's calendar are checked in `test/kernel/agenda`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AGENDA_FAMILIES } from '../../../server/kernel/agenda';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';
import { brStatutoryCalendar } from '../../../server/packs/br/agenda';

const versions = brStatutoryCalendar.dataset.versions;

function copy(locale: string): unknown {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../../../i18n/locales/${locale}/pack-br-agenda.json`, import.meta.url)), 'utf8'));
}

function at(tree: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
}

describe('the br statutory calendar', () => {
  it('cites the source and the legal reference of every deadline', () => {
    for (const version of versions) {
      expect(version.sources.length).toBeGreaterThan(0);
      for (const deadline of version.content.deadlines) {
        expect(deadline.source.trim(), deadline.code).not.toBe('');
        expect(deadline.reference, deadline.code).toMatch(/CLT|Lei |IN RFB|eSocial|Receita Federal/);
      }
    }
  });

  it('marks what could not be confirmed, and leaves confirmed only what the law and the official manuals confirm', () => {
    const [first, checked] = versions;
    const confirmed = (version: typeof first) => version!.content.deadlines.filter(deadline => deadline.unconfirmed === null).map(deadline => deadline.code);
    expect(confirmed(first)).toEqual(['salary_payment']);
    expect(confirmed(checked)).toEqual(['salary_payment', 'esocial_periodic', 'dctfweb_filing']);
    for (const deadline of versions.flatMap(version => version.content.deadlines)) {
      if (deadline.unconfirmed !== null) expect(deadline.unconfirmed.trim(), deadline.code).not.toBe('');
    }
  });

  it('lists every unconfirmed deadline of the checked version, and the RAIS left out, under specialist validation', () => {
    const file = readFileSync(fileURLToPath(new URL('../../../server/packs/br/agenda/calendar.ts', import.meta.url)), 'utf8');
    const ids = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));
    const markers: Record<string, string> = {
      fgts_monthly: 'br.agenda.fgts-monthly',
      contributions_payment: 'br.agenda.contributions-payment',
      efd_reinf_monthly: 'br.agenda.efd-reinf-monthly',
      thirteenth_first_instalment: 'br.agenda.thirteenth-shift',
      thirteenth_second_instalment: 'br.agenda.thirteenth-shift',
      income_statement: 'br.agenda.income-statement',
    };
    const unconfirmed = versions.at(-1)!.content.deadlines.filter(deadline => deadline.unconfirmed !== null).map(deadline => deadline.code);
    expect(unconfirmed.sort()).toEqual(Object.keys(markers).sort());
    for (const id of [...Object.values(markers), 'br.agenda.rais', 'br.agenda.fiscal-business-day']) {
      expect(file, id).toContain(`needs-validation: ${id}`);
      expect(ids, id).toContain(id);
    }
  });

  it('corrects the first version over the same dates: the eSocial periodic events move to the next business day', () => {
    const [first, checked] = versions;
    expect(checked).toMatchObject({ version: '2026.2', validFrom: first!.validFrom, validTo: null });
    expect(checked!.publishedAt > first!.publishedAt).toBe(true);
    for (const version of versions) expect(version.hash, version.version).toBe(contentHash(version.content));
    const reading = readDataset(brStatutoryCalendar, LocalDate.parse('2026-10-01'));
    expect(reading.status === 'found' && reading.pin.version).toBe('2026.2');
    const periodic = checked!.content.deadlines.find(deadline => deadline.code === 'esocial_periodic');
    expect(periodic).toMatchObject({ rule: { kind: 'day_of_month', day: 15, months: 1, shift: 'later' }, source: expect.stringContaining('MOS S-1.3') });
    expect(checked!.content.deadlines.find(deadline => deadline.code === 'dctfweb_filing')).toMatchObject({ rule: { kind: 'last_business_day', months: 1 }, source: expect.stringContaining('IN RFB 2.248/2025') });
    expect(checked!.content.deadlines.map(deadline => deadline.code)).toEqual(first!.content.deadlines.map(deadline => deadline.code));
  });

  it('falls in the Agenda Families and has its copy in every locale', () => {
    for (const version of versions) {
      for (const family of version.content.families) expect(AGENDA_FAMILIES).toContain(family.code);
      for (const deadline of version.content.deadlines) {
        expect(version.content.families.map(family => family.code)).toContain(deadline.family);
        for (const locale of ['pt-br', 'en', 'es']) {
          for (const part of ['title', 'rule']) {
            expect(at(copy(locale), `${version.content.labelPrefix}.deadlines.${deadline.code}.${part}`), `${locale} ${deadline.code}.${part}`).toEqual(expect.any(String));
          }
        }
      }
    }
  });

  it('keys every occurrence by the pack and the code, so that the obligations area can take it over', () => {
    for (const version of versions) {
      const codes = version.content.deadlines.map(deadline => deadline.code);
      expect(new Set(codes).size, version.version).toBe(codes.length);
      for (const code of codes) expect(code).toMatch(/^[a-z][a-z0-9_]*$/);
    }
  });
});
