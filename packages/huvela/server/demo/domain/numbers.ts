/**
 * A deterministic generator of fictional identifiers with valid check digits, for demo data only:
 * the same key always gives the same number, so a story is identical on every run and in every
 * Organization.
 *
 * - CPF (Brazilian person number): nine digits plus two mod-11 check digits.
 * - CNPJ (Brazilian company number): an eight-character root, a four-character order (`0001` for
 *   the head office) and two check digits. Since July 2026 the Receita Federal issues roots and
 *   orders with capital letters too (IN RFB 2.229/2024); the check digits stay numeric and every
 *   character weighs its ASCII code minus 48, so a numeric CNPJ is computed exactly as before.
 * - NIF (Portuguese tax number): nine digits, the last a mod-11 check digit; the first digit says
 *   whether it is a person (`1`, `2`) or a company (`5`).
 *
 * The numbers are random-looking, not taken from a test range (neither the Receita Federal nor the
 * Portuguese tax authority publishes one): the story's company numbers were checked against public
 * registries when the story was written, and the demo Organization never transmits them.
 * Identifiers are strings: the CNPJ is alphanumeric.
 */

const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A pseudo-random sequence seeded by a key (FNV-1a, then xorshift32). Pure and stable. */
function digitsFor(key: string): () => number {
  let state = 0x811C9DC5;
  for (let index = 0; index < key.length; index += 1) {
    state ^= key.charCodeAt(index);
    state = Math.imul(state, 0x01000193) >>> 0;
  }
  if (state === 0) state = 0x9E3779B9;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state;
  };
}

const valueOf = (character: string) => character.charCodeAt(0) - 48;

function mod11Digit(characters: string, weights: readonly number[]): number {
  let sum = 0;
  for (let index = 0; index < characters.length; index += 1) sum += valueOf(characters[index]!) * weights[index]!;
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

// ---------------------------------------------------------------------------------------------
// CPF

function cpfCheckDigits(base: string): string {
  const first = (() => {
    let sum = 0;
    for (let index = 0; index < 9; index += 1) sum += Number(base[index]) * (10 - index);
    const digit = (sum * 10) % 11;
    return digit === 10 ? 0 : digit;
  })();
  const withFirst = `${base}${first}`;
  let sum = 0;
  for (let index = 0; index < 10; index += 1) sum += Number(withFirst[index]) * (11 - index);
  const second = (sum * 10) % 11;
  return `${first}${second === 10 ? 0 : second}`;
}

/** Whether `value` is a well-formed CPF (eleven digits, valid check digits, not one repeated digit). */
export function isValidCpf(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  return cpfCheckDigits(value.slice(0, 9)) === value.slice(9);
}

/** The fictional CPF of a story key: eleven digits, unformatted. */
export function fictionalCpf(key: string): string {
  const next = digitsFor(`cpf:${key}`);
  let base = '';
  do {
    base = Array.from({ length: 9 }, () => String(next() % 10)).join('');
  } while (/^(\d)\1{8}$/.test(base));
  return `${base}${cpfCheckDigits(base)}`;
}

// ---------------------------------------------------------------------------------------------
// CNPJ

const CNPJ_FIRST_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_SECOND_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

function cnpjCheckDigits(base: string): string {
  const first = mod11Digit(base, CNPJ_FIRST_WEIGHTS);
  return `${first}${mod11Digit(`${base}${first}`, CNPJ_SECOND_WEIGHTS)}`;
}

/** Whether `value` is a well-formed CNPJ, numeric or alphanumeric (twelve characters plus two check digits). */
export function isValidCnpj(value: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(value) || /^0{14}$/.test(value)) return false;
  return cnpjCheckDigits(value.slice(0, 12)) === value.slice(12);
}

/** The fictional CNPJ root (eight characters) of a story key. Alphanumeric roots contain at least one letter. */
export function fictionalCnpjRoot(key: string, options: { alphanumeric?: boolean } = {}): string {
  const next = digitsFor(`cnpj:${key}`);
  const alphabet = options.alphanumeric ? ALPHANUMERIC : ALPHANUMERIC.slice(0, 10);
  for (;;) {
    const root = Array.from({ length: 8 }, () => alphabet[next() % alphabet.length]!).join('');
    if (root[0] === '0') continue;
    if (options.alphanumeric && !/[A-Z]/.test(root)) continue;
    return root;
  }
}

/** A complete CNPJ from a root and an establishment order (`1` is the head office, `0001`). */
export function cnpjOf(root: string, order: number): string {
  if (!/^[0-9A-Z]{8}$/.test(root)) throw new TypeError(`A CNPJ root has eight digits or capital letters, not "${root}"`);
  if (!Number.isInteger(order) || order < 1 || order > 9999) throw new TypeError(`An establishment order is 1 to 9999, not ${order}`);
  const base = `${root}${String(order).padStart(4, '0')}`;
  return `${base}${cnpjCheckDigits(base)}`;
}

/** The fictional CNPJ of a story key: its head office (`0001`) unless `order` says otherwise. */
export function fictionalCnpj(key: string, options: { alphanumeric?: boolean; order?: number } = {}): string {
  return cnpjOf(fictionalCnpjRoot(key, options), options.order ?? 1);
}

// ---------------------------------------------------------------------------------------------
// NIF (Portugal)

const NIF_WEIGHTS = [9, 8, 7, 6, 5, 4, 3, 2] as const;

function nifCheckDigit(base: string): number {
  let sum = 0;
  for (let index = 0; index < 8; index += 1) sum += Number(base[index]) * NIF_WEIGHTS[index]!;
  const check = 11 - (sum % 11);
  return check >= 10 ? 0 : check;
}

/** Whether `value` is a well-formed Portuguese NIF (nine digits, valid check digit). */
export function isValidNif(value: string): boolean {
  return /^\d{9}$/.test(value) && nifCheckDigit(value) === Number(value[8]);
}

/** The fictional NIF of a story key, for a person (`2…`) or a company (`5…`). */
export function fictionalNif(key: string, holder: 'person' | 'company'): string {
  const next = digitsFor(`nif:${key}`);
  const base = `${holder === 'person' ? '2' : '5'}${Array.from({ length: 7 }, () => String(next() % 10)).join('')}`;
  return `${base}${nifCheckDigit(base)}`;
}
