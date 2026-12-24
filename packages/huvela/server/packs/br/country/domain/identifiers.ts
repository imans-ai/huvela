/**
 * Brazilian tax and registration identifiers (ADR 0004): the company and establishment number
 * (CNPJ, alphanumeric since IN RFB 2.229/2024), the person number (CPF, also the registration of
 * an individual employer) and the two other employer registrations the eSocial accepts, the CAEPF
 * (IN RFB 1.828/2018) and the CNO (IN RFB 1.845/2018). Identifiers are strings, never integers.
 * The sources of each check-digit rule are cited
 * by the golden cases beside this file.
 */

export const BR_IDENTIFIER_KINDS = ['cnpj', 'cpf', 'caepf', 'cno'] as const;
export type BrIdentifierKind = (typeof BR_IDENTIFIER_KINDS)[number];

export type BrIdentifierVerdict
  = | { readonly valid: true; readonly value: string; readonly formatted: string; readonly checkDigits: boolean }
    | { readonly valid: false; readonly reason: 'format' | 'check_digits' };

const CNPJ_FIRST_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_SECOND_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/** Every character weighs its ASCII code minus 48: digits as themselves, `A` as 17 (IN RFB 2.229/2024). */
const valueOf = (character: string) => character.charCodeAt(0) - 48;

function mod11(characters: string, weights: readonly number[]): number {
  let sum = 0;
  for (let index = 0; index < characters.length; index += 1) sum += valueOf(characters[index]!) * weights[index]!;
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

/** The two CNPJ check digits of a twelve-character base, as a number from 0 to 99. */
function cnpjDigits(base: string): number {
  const first = mod11(base, CNPJ_FIRST_WEIGHTS);
  return first * 10 + mod11(`${base}${first}`, CNPJ_SECOND_WEIGHTS);
}

function cpfDigits(base: string): number {
  const digit = (text: string, top: number) => {
    let sum = 0;
    for (let index = 0; index < text.length; index += 1) sum += Number(text[index]) * (top - index);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  const first = digit(base, 10);
  return first * 10 + digit(`${base}${first}`, 11);
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

interface Rule {
  readonly shape: RegExp;
  /** Numbers that fit the shape but are never issued. */
  readonly refused?: RegExp;
  /** The check digits of the base, or `null` when the pack does not check them. */
  readonly digits: ((base: string) => string) | null;
  readonly format: (value: string) => string;
}

const RULES: Record<BrIdentifierKind, Rule> = {
  cnpj: {
    shape: /^[0-9A-Z]{12}\d{2}$/,
    refused: /^0{14}$/,
    digits: base => twoDigits(cnpjDigits(base)),
    format: v => `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12)}`,
  },
  cpf: {
    shape: /^\d{11}$/,
    refused: /^(\d)\1{10}$/,
    digits: base => twoDigits(cpfDigits(base)),
    format: v => `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}`,
  },
  caepf: {
    shape: /^\d{14}$/,
    refused: /^0{14}$/,
    digits: base => twoDigits((cnpjDigits(base) + 12) % 100),
    format: v => `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}/${v.slice(9, 12)}-${v.slice(12)}`,
  },
  cno: {
    shape: /^\d{12}$/,
    refused: /^0{12}$/,
    digits: null,
    format: v => `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 10)}/${v.slice(10)}`,
  },
};

/** Removes the separators people type (dots, slashes, hyphens, spaces) and uppercases the letters. */
const normalize = (raw: string) => raw.replace(/[\s./-]/g, '').toUpperCase();

/** Checks an identifier of one kind: its shape and, where the rule is known, its check digits. */
export function checkBrIdentifier(kind: BrIdentifierKind, raw: string): BrIdentifierVerdict {
  const rule = RULES[kind];
  const value = normalize(raw);
  if (!rule.shape.test(value) || rule.refused?.test(value)) return { valid: false, reason: 'format' };
  if (rule.digits && rule.digits(value.slice(0, -2)) !== value.slice(-2)) return { valid: false, reason: 'check_digits' };
  return { valid: true, value, formatted: rule.format(value), checkDigits: rule.digits !== null };
}
