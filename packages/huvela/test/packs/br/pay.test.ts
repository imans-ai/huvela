/**
 * The `br` pack's pay datasets: the natures of eSocial Tabela 03 and the incidence code lists a Pay
 * Element Classification names (social security, income tax, FGTS). Golden values are the
 * essential eSocial codes (consigned credit, 13th salary), checked against the official tables the
 * datasets ship.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION, br } from '../../../server/packs/br';
import { brElementNatures, brFgtsIncidences, brIncomeTaxIncidences, brPayDatasets, brSocialSecurityIncidences, codeOn } from '../../../server/packs/br/pay';

const day = (text: string) => LocalDate.parse(text);
const natures = brElementNatures.dataset.versions[0]!.content;
const socialSecurity = brSocialSecurityIncidences.dataset.versions[0]!.content;
const incomeTax = brIncomeTaxIncidences.dataset.versions[0]!.content;
const fgts = brFgtsIncidences.dataset.versions[0]!.content;

function copy(locale: string): Record<string, unknown> {
  const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
  const tree: Record<string, unknown> = {};
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(from)) {
      const held = into[key];
      if (value && typeof value === 'object' && held && typeof held === 'object') merge(held as Record<string, unknown>, value as Record<string, unknown>);
      else into[key] = value;
    }
  };
  for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) merge(tree, JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as Record<string, unknown>);
  return tree;
}

const lookup = (tree: Record<string, unknown>, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);

describe('the br pay datasets', () => {
  it('names each dataset in kebab-case under pay, with a version, coverage, hash and sources', () => {
    expect(brPayDatasets.map(statutory => statutory.dataset.key)).toEqual(['pay.element-natures', 'pay.social-security-incidences', 'pay.income-tax-incidences', 'pay.fgts-incidences']);
    for (const statutory of brPayDatasets) {
      expect(statutory.pack).toBe(br);
      for (const version of statutory.dataset.versions) {
        expect(version.version).toBe('S-1.3-2026-10-20');
        expect(version.coverageUntil).toBe('2027-12-31');
        expect(version.hash).toBe(contentHash(version.content));
        expect(version.sources.length).toBeGreaterThan(0);
        expect(version.incomplete).toBeNull();
      }
    }
  });

  it('cites the publication of every entry', () => {
    expect(natures.rows.every(row => row.source === 'eSocial S-1.3, Anexo I, Tabela 03')).toBe(true);
    expect(socialSecurity.rows.every(row => row.source === 'eSocial S-1.3, S-1010, codIncCP')).toBe(true);
    expect(incomeTax.rows.every(row => row.source === 'eSocial S-1.3, Anexo I, Tabela 21')).toBe(true);
    expect(fgts.rows.every(row => row.source === 'eSocial S-1.3, S-1010, codIncFGTS')).toBe(true);
  });

  it.each(brPayDatasets.map(statutory => [statutory.dataset.key, statutory] as const))('resolves %s inside its coverage and answers stale past it', (_key, statutory) => {
    const inside = readDataset(statutory, day('2026-11-14'));
    expect(inside).toMatchObject({ status: 'found', pin: { pack: 'br', release: br.release, key: statutory.dataset.key, version: 'S-1.3-2026-10-20' } });
    expect(readDataset(statutory, day('2028-01-01'))).toEqual({ status: 'stale_dataset', key: statutory.dataset.key, pack: 'br', release: br.release, coverageUntil: day('2027-12-31') });
  });

  it('answers that no version is in force before the first one', () => {
    expect(readDataset(brIncomeTaxIncidences, day('2015-09-30'))).toMatchObject({ status: 'unsupported', reason: 'before_first_version' });
    expect(readDataset(brElementNatures, day('2013-12-31'))).toMatchObject({ status: 'unsupported', reason: 'before_first_version' });
  });
});

describe('Tabela 03, the natures', () => {
  it('ships four-digit codes whose periods never overlap', () => {
    expect(natures.table).toBe('03');
    expect(natures.rows.every(row => /^\d{4}$/.test(row.code))).toBe(true);
    for (const row of natures.rows) {
      const overlapping = natures.rows.filter(other => other !== row && other.code === row.code
        && (other.validTo === null || row.validFrom <= other.validTo)
        && (row.validTo === null || other.validFrom <= row.validTo));
      expect(overlapping, row.code).toEqual([]);
    }
  });

  // The essential eSocial natures of Tabela 03.
  it.each([
    ['1000', 'Salário, vencimento, soldo'],
    ['1003', 'Horas extraordinárias'],
    ['1010', 'Salário in natura - Pagos em bens ou serviços'],
    ['1012', 'Descanso semanal remunerado - DSR e feriado'],
    ['1202', 'Adicional de insalubridade'],
    ['1203', 'Adicional de periculosidade'],
    ['1204', 'Adicional de transferência'],
    ['1205', 'Adicional noturno'],
    ['1207', 'Comissões, porcentagens, produção'],
    ['1211', 'Gratificações'],
    ['1300', 'PLR - Participação em Lucros ou Resultados'],
    ['1603', 'Ajuda de custo'],
    ['1650', 'Diárias de viagem'],
    ['2501', 'Prêmios'],
    ['3501', 'Remuneração por prestação de serviços'],
    ['3506', 'Retiradas (pró-labore) de diretores não empregados'],
    ['3508', 'Retiradas (pró-labore) de proprietários ou sócios'],
    ['4050', 'Salário-maternidade'],
    ['4051', 'Salário-maternidade - 13° salário'],
    ['5001', '13º salário'],
    ['9201', 'Contribuição previdenciária'],
    ['9203', 'Imposto de Renda Retido na Fonte'],
    ['9207', 'Faltas'],
    ['9210', 'DSR s/faltas e atrasos'],
    ['9213', 'Pensão alimentícia'],
    ['9216', 'Desconto de vale-transporte'],
    ['9219', 'Desconto de assistência médica ou odontológica - Plano coletivo empresarial'],
    ['9230', 'Contribuição sindical laboral'],
    ['9232', 'Contribuição sindical - Assistencial'],
    ['9253', 'Empréstimos eConsignado - Desconto'],
    ['9908', 'FGTS - Depósito'],
  ])('has the nature %s the pay rules need, in force on 2026-11-14', (code, name) => {
    expect(codeOn(natures, code, '2026-11-14')?.name).toBe(name);
  });

  it('knows a code on one date and not on another', () => {
    expect(codeOn(natures, '1002', '2024-04-30')?.name).toBe('Descanso semanal remunerado - DSR');
    expect(codeOn(natures, '1002', '2024-05-01')).toBeUndefined();
    expect(codeOn(natures, '9253', '2024-06-30')).toBeUndefined();
    expect(codeOn(natures, '9253', '2024-07-01')?.validFrom).toBe('2024-07-01');
    expect(codeOn(natures, '1016', '2025-12-31')?.validTo).toBe('2025-12-31');
    expect(codeOn(natures, '1016', '2026-01-01')?.validFrom).toBe('2026-01-01');
    expect(codeOn(natures, '0000', '2026-11-14')).toBeUndefined();
  });

  it('marks the natures that admit the insured-only social security codes 15 and 16', () => {
    expect(codeOn(natures, '1000', '2026-11-14')?.insuredOnlyIncidence).toBe(false);
    expect(natures.rows.some(row => row.insuredOnlyIncidence)).toBe(true);
  });
});

describe('the incidence code lists', () => {
  // eSocial Tabela 03 and the S-1010 rules for the consigned credit (`esocial_consigned_nature`).
  it('carry the consigned-credit classification: nature 9253 with CP 00, IRRF 9 and FGTS 31', () => {
    expect(codeOn(socialSecurity, '00', '2026-11-14')?.description).toBe('Não é base de cálculo');
    expect(codeOn(incomeTax, '9', '2026-11-14')?.description).toMatch(/^Verba transitada pela folha de pagamento de natureza diversa de rendimento/);
    expect(codeOn(fgts, '31', '2026-11-14')?.description).toBe('Desconto eConsignado');
    expect(fgts.validation.join(' ')).toContain('A utilização do código [31] é obrigatória e exclusiva quando natRubr = [9253].');
  });

  // The 13th salary's FGTS incidence is 12 (S-1010, codIncFGTS).
  it('carry the 13th salary incidences', () => {
    expect(codeOn(fgts, '12', '2026-11-14')?.description).toBe('Base de cálculo do FGTS 13° salário');
    expect(codeOn(socialSecurity, '12', '2026-11-14')).toMatchObject({ group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: '13º salário' });
    expect(codeOn(incomeTax, '12', '2026-11-14')).toMatchObject({ group: 'Rendimento tributável (base de cálculo do IR)', description: '13º salário' });
  });

  it('fill the S-1010 fields with one- to four-digit codes, unique on any date', () => {
    expect([socialSecurity.field, incomeTax.field, fgts.field]).toEqual(['codIncCP', 'codIncIRRF', 'codIncFGTS']);
    for (const content of [socialSecurity, incomeTax, fgts]) {
      expect(content.rows.every(row => /^\d{1,4}$/.test(row.code))).toBe(true);
      const today = content.rows.filter(row => codeOn(content, row.code, '2026-11-14') === row).map(row => row.code);
      expect(new Set(today).size).toBe(today.length);
    }
  });

  it('mark the codes that need a proceeding, as the layout validates', () => {
    const needing = (content: typeof socialSecurity) => content.rows.filter(row => row.requiresProceeding).map(row => row.code);
    expect(needing(socialSecurity)).toEqual(['91', '92', '93', '94', '95', '96', '97', '98']);
    expect(needing(fgts)).toEqual(['91', '92', '93']);
    expect(needing(incomeTax).every(code => /^9\d$|^9\d{3}$/.test(code))).toBe(true);
    expect(needing(incomeTax)).toContain('9011');
  });

  it('follow Tabela 21\'s dates for income tax, and are undated for social security and FGTS', () => {
    expect(codeOn(incomeTax, '15', '2021-06-30')?.description).toBe('Rendimentos Recebidos Acumuladamente - RRA');
    expect(codeOn(incomeTax, '15', '2021-07-01')).toBeUndefined();
    expect(codeOn(incomeTax, '68', '2023-05-01')?.description).toBe('Desconto simplificado mensal');
    expect([...socialSecurity.rows, ...fgts.rows].every(row => row.validFrom === null && row.validTo === null)).toBe(true);
  });
});

describe('the br pay datasets\' copy and validation list', () => {
  it.each(['pt-br', 'en', 'es'])('names every dataset in %s', (locale) => {
    const tree = copy(locale);
    expect(brPayDatasets.map(statutory => statutory.labelKey).filter(key => typeof lookup(tree, key) !== 'string')).toEqual([]);
  });

  it('lists the undated field domains for a specialist', () => {
    expect(BR_NEEDS_VALIDATION.map(entry => entry.id)).toContain('br.pay.incidence-dates');
  });
});
