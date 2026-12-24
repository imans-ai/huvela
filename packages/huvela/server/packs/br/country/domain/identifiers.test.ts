/**
 * Golden cases of the Brazilian identifier validators. Each block cites where its check-digit rule
 * comes from; the eSocial validates these identifiers (CPF, CNPJ, CAEPF, CNO), which are strings,
 * never integers.
 */
import { describe, expect, it } from 'vitest';
import { checkBrIdentifier } from './identifiers';

describe('CNPJ (company and establishment number)', () => {
  // Rule: module 11 over the twelve base characters (weights 5..2, 9..2) and then over thirteen
  // (6..2, 9..2); since IN RFB 2.229/2024 the base may hold capital letters, each worth its ASCII
  // code minus 48, and the check digits stay numeric. Serpro, "Cálculo do DV do CNPJ
  // alfanumérico" (serpro.gov.br), whose worked example is 12.ABC.345/01DE-35.
  it('accepts numeric CNPJs, formatted or not, and gives them back unformatted and formatted', () => {
    expect(checkBrIdentifier('cnpj', '11.222.333/0001-81')).toEqual({ valid: true, value: '11222333000181', formatted: '11.222.333/0001-81', checkDigits: true });
    expect(checkBrIdentifier('cnpj', ' 11222333000181 ')).toMatchObject({ valid: true, value: '11222333000181' });
  });

  it('accepts alphanumeric CNPJs, the Receita Federal worked example included, in any letter case', () => {
    expect(checkBrIdentifier('cnpj', '12.ABC.345/01DE-35')).toEqual({ valid: true, value: '12ABC34501DE35', formatted: '12.ABC.345/01DE-35', checkDigits: true });
    expect(checkBrIdentifier('cnpj', '12abc34501de35')).toMatchObject({ valid: true, value: '12ABC34501DE35' });
  });

  it('refuses wrong check digits, letters in the check digits, a wrong length and all zeros', () => {
    expect(checkBrIdentifier('cnpj', '11.222.333/0001-82')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkBrIdentifier('cnpj', '12.ABC.345/01DE-36')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkBrIdentifier('cnpj', '12ABC34501DE3A')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cnpj', '1122233300018')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cnpj', '00000000000000')).toEqual({ valid: false, reason: 'format' });
  });
});

describe('CPF (person number, also the registration of an individual employer)', () => {
  // Rule: module 11 over the nine base digits with weights 10..2, then over ten with 11..2; a
  // remainder giving 10 becomes 0. Receita Federal's CPF check digits; eleven equal digits pass
  // the arithmetic but are not issued.
  it('accepts a valid CPF and formats it', () => {
    expect(checkBrIdentifier('cpf', '529.982.247-25')).toEqual({ valid: true, value: '52998224725', formatted: '529.982.247-25', checkDigits: true });
  });

  it('refuses wrong check digits, letters, a wrong length and eleven equal digits', () => {
    expect(checkBrIdentifier('cpf', '529.982.247-24')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkBrIdentifier('cpf', '5299822472A')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cpf', '5299822472')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cpf', '111.111.111-11')).toEqual({ valid: false, reason: 'format' });
  });
});

describe('CAEPF (economic activity of an individual, an employer registration)', () => {
  // Register: IN RFB 1.828/2018: the holder's CPF base (nine digits), a three-digit sequence and
  // two check digits. Rule: the CNPJ module-11 digits over the twelve base digits, then 12 added to
  // the two-digit result, modulo 100. Source: Agência Nacional de Saúde Suplementar (ANS),
  // "Algoritmos – Aplicativo de carga SIB-XML" (gov.br, 2019), item 8 CAEPF. Oracle: the
  // `validation-br` package, CAEPF.checksum('411422600001') is '01' (the plain module-11 digits are
  // 89).
  it('accepts a valid CAEPF and formats it', () => {
    expect(checkBrIdentifier('caepf', '411.422.600/001-01')).toEqual({ valid: true, value: '41142260000101', formatted: '411.422.600/001-01', checkDigits: true });
  });

  it('refuses the plain module-11 digits without the added 12, letters and a wrong length', () => {
    expect(checkBrIdentifier('caepf', '41142260000189')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkBrIdentifier('caepf', '4114226000010A')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('caepf', '4114226000010')).toEqual({ valid: false, reason: 'format' });
  });
});

describe('CNO (national register of construction works, an establishment registration)', () => {
  // Register: IN RFB 1.845/2018; the number keeps the twelve-digit layout of the CEI it replaced
  // (XX.XXX.XXXXX/XX). No official text of its check-digit rule was found, so the pack checks the
  // layout only and says so (`checkDigits: false` and a capability note).
  it('accepts twelve digits, formatted or not, without claiming to have checked digits', () => {
    expect(checkBrIdentifier('cno', '90.012.34567/80')).toEqual({ valid: true, value: '900123456780', formatted: '90.012.34567/80', checkDigits: false });
  });

  it('refuses another length, letters and all zeros', () => {
    expect(checkBrIdentifier('cno', '90012345678')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cno', '9001234567AB')).toEqual({ valid: false, reason: 'format' });
    expect(checkBrIdentifier('cno', '000000000000')).toEqual({ valid: false, reason: 'format' });
  });
});
