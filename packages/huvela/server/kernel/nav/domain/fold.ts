/**
 * Folding search text: PGlite loads no extension, so `unaccent` is not available and diacritics are
 * stripped in application code. A search source stores the folded form of what it matches against,
 * made by this same function, and matches the folded query.
 */

const MARKS = /\p{M}+/gu;
const SPACES = /\s+/gu;

/** Lower case, diacritics stripped (NFD), runs of white space as one space, trimmed. */
export function foldSearchText(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').toLowerCase().replace(SPACES, ' ').trim();
}
