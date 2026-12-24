/**
 * Searching the employer structure. A tax identifier or registration number is found with or
 * without its mask: `12.345.678/0001-95`, `12345678000195` and `12345678` all find the same Legal
 * Entity, because both sides are compared on their letters and digits alone. Pure: no I/O.
 */

/** The letters and digits of an identifier, upper-cased (`12.345.678/0001-95` → `12345678000195`). */
export function identifierCore(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
}

/** The shortest search that is tried against identifiers, so that a single digit does not match every record. */
export const IDENTIFIER_SEARCH_MIN = 3;

/**
 * Whether a search word finds an identifier, masked or not: its letters and digits appear in the
 * identifier's. A word with fewer than `IDENTIFIER_SEARCH_MIN` of them, or with no digit at all
 * (a name), never matches an identifier.
 */
export function matchesIdentifier(word: string, identifier: string | null | undefined): boolean {
  if (!identifier) return false;
  const core = identifierCore(word);
  if (core.length < IDENTIFIER_SEARCH_MIN || !/\p{N}/u.test(core)) return false;
  return identifierCore(identifier).includes(core);
}
