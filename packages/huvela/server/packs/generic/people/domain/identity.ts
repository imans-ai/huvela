/**
 * The `generic` pack's free-text identifier schemes, as pure rules. Without a pack of its own a
 * country's identifiers are opaque: the value is normalised (spaces and the usual separators
 * removed, letters uppercased) so that the same number typed twice is recognised, and nothing else
 * is checked.
 */

/** The free-text schemes; the Organization may make one of them primary and unique (People settings). */
export const FREE_TEXT_SCHEMES = ['tax_id', 'national_id', 'social_security', 'passport', 'residence_permit', 'driving_licence', 'other'] as const;

const MAX_LENGTH = 64;
const SEPARATORS = /[\s.\-/]+/gu;
const ALLOWED = /^[\p{L}\p{N}]+$/u;

/** The stored form of a free-text value, or `null` when nothing identifying is left or it holds other characters. */
export function normaliseFreeText(raw: string): string | null {
  const value = raw.normalize('NFKC').replace(SEPARATORS, '').toLocaleUpperCase('en');
  if (value.length === 0 || value.length > MAX_LENGTH || !ALLOWED.test(value)) return null;
  return value;
}
