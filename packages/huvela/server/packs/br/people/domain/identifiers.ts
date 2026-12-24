/**
 * The identifier schemes of a Person in Brazil: the CPF, primary and
 * unique, with its check digits (the rule of the `country` sub-folder); the PIS/PASEP (NIS, NIT)
 * with its check digit; and the identity card (RG), the driving licence (CNH), the migrant's
 * national registration (RNM) and the passport, checked for their layout only. Pure.
 *
 * Values are strings, never integers: the
 * stored form drops the separators people type and uppercases letters.
 */
import { checkBrIdentifier } from '../../country/domain/identifiers';

export const BR_PERSON_SCHEMES = ['cpf', 'pis', 'rg', 'cnh', 'rnm', 'passport'] as const;
export type BrPersonScheme = (typeof BR_PERSON_SCHEMES)[number];

export type SchemeVerdict
  = | { readonly valid: true; readonly value: string; readonly formatted: string; readonly checkDigits: boolean }
    | { readonly valid: false; readonly reason: 'unknown_scheme' | 'format' | 'check_digits' };

const SEPARATORS = /[\s./-]+/g;
const normalise = (raw: string) => raw.normalize('NFKC').replace(SEPARATORS, '').toUpperCase();

/**
 * The PIS/PASEP check digit: the ten base digits weighted 3, 2, 9, 8, 7, 6, 5, 4, 3, 2 (from the
 * right, 2 to 9 and again), eleven minus the sum modulo 11, and 0 when that is 10 or 11. Source:
 * Agência Nacional de Saúde Suplementar (ANS), "Algoritmos – Aplicativo de carga SIB-XML", item 7
 * PIS/PASEP (gov.br, 2019).
 */
export function pisDigit(base: string): number {
  let sum = 0;
  let weight = 2;
  for (let index = base.length - 1; index >= 0; index -= 1) {
    sum += Number(base[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const digit = 11 - (sum % 11);
  return digit >= 10 ? 0 : digit;
}

interface LayoutRule {
  readonly shape: RegExp;
  readonly format: (value: string) => string;
}

/**
 * The schemes checked for their layout only: no national rule for their check digits is applied
 * here. The RG is issued by each state with its own layout; the CNH has eleven digits; the RNM and
 * the passport are letters and digits.
 */
const LAYOUT_ONLY: Readonly<Record<'rg' | 'cnh' | 'rnm' | 'passport', LayoutRule>> = {
  rg: { shape: /^[0-9A-Z]{4,14}$/, format: value => value },
  cnh: { shape: /^\d{11}$/, format: value => value },
  rnm: { shape: /^[A-Z0-9]{7,9}$/, format: value => value },
  passport: { shape: /^[A-Z0-9]{6,9}$/, format: value => value },
};

const isScheme = (scheme: string): scheme is BrPersonScheme => (BR_PERSON_SCHEMES as readonly string[]).includes(scheme);

/** Normalises and checks a value of one of the schemes. */
export function checkPersonIdentifier(scheme: string, raw: string): SchemeVerdict {
  if (!isScheme(scheme)) return { valid: false, reason: 'unknown_scheme' };
  if (scheme === 'cpf') return checkBrIdentifier('cpf', raw);
  const value = normalise(raw);
  if (scheme === 'pis') {
    if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return { valid: false, reason: 'format' };
    if (pisDigit(value.slice(0, 10)) !== Number(value[10])) return { valid: false, reason: 'check_digits' };
    return { valid: true, value, formatted: `${value.slice(0, 3)}.${value.slice(3, 8)}.${value.slice(8, 10)}-${value.slice(10)}`, checkDigits: true };
  }
  const rule = LAYOUT_ONLY[scheme];
  if (!rule.shape.test(value)) return { valid: false, reason: 'format' };
  return { valid: true, value, formatted: rule.format(value), checkDigits: false };
}
