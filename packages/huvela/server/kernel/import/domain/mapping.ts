/**
 * Column mapping: which sheet column each header of an uploaded file feeds. Pure.
 *
 * A header is matched by the stable column code first (the template writes it in brackets after
 * the localised header, `Nome [name]`, and a bare code matches too), then by the localised header
 * the screen sent, compared without case, accents or extra spaces. Each column is fed by one header
 * at most. The mapping is kept on the run and may be corrected by hand.
 */

/** One header's column code, or `null` when the header feeds nothing. */
export type ColumnMapping = readonly (string | null)[];

export interface MappingColumn {
  readonly code: string;
  readonly required?: boolean;
}

/** Lower case, no accents, single spaces: how headers are compared. */
export function normaliseHeader(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
}

const BRACKETED = /\[\s*([a-z][a-z0-9_]*)\s*\]\s*$/i;

/** The column code a header names explicitly (`Nome [name]` or `name`), if any. */
function codeIn(header: string, codes: ReadonlySet<string>): string | null {
  const bracketed = BRACKETED.exec(header);
  if (bracketed && codes.has(bracketed[1]!.toLowerCase())) return bracketed[1]!.toLowerCase();
  const bare = header.trim().toLowerCase();
  return codes.has(bare) ? bare : null;
}

/**
 * Proposes a mapping for a file's headers: by code first, then by localised header
 * (`labels[code]`). A column already taken is not proposed again.
 */
export function proposeMapping(headers: readonly string[], columns: readonly MappingColumn[], labels: Readonly<Record<string, string>> = {}): ColumnMapping {
  const codes = new Set(columns.map(column => column.code));
  const taken = new Set<string>();
  const mapping: (string | null)[] = headers.map(() => null);
  headers.forEach((header, index) => {
    const code = codeIn(header, codes);
    if (code && !taken.has(code)) {
      mapping[index] = code;
      taken.add(code);
    }
  });
  const byLabel = new Map<string, string>();
  for (const column of columns) {
    const label = labels[column.code];
    if (label) byLabel.set(normaliseHeader(label), column.code);
    byLabel.set(normaliseHeader(column.code), column.code);
  }
  headers.forEach((header, index) => {
    if (mapping[index] !== null) return;
    const code = byLabel.get(normaliseHeader(header.replace(BRACKETED, '')));
    if (code && !taken.has(code)) {
      mapping[index] = code;
      taken.add(code);
    }
  });
  return mapping;
}

/** What is wrong with a mapping for a sheet, as issue codes with the column they are about. */
export function mappingProblems(mapping: ColumnMapping, columns: readonly MappingColumn[]): { code: 'unknown_column' | 'mapped_twice' | 'required_unmapped'; column: string }[] {
  const problems: { code: 'unknown_column' | 'mapped_twice' | 'required_unmapped'; column: string }[] = [];
  const known = new Set(columns.map(column => column.code));
  const seen = new Set<string>();
  for (const code of mapping) {
    if (code === null) continue;
    if (!known.has(code)) problems.push({ code: 'unknown_column', column: code });
    else if (seen.has(code)) problems.push({ code: 'mapped_twice', column: code });
    seen.add(code);
  }
  for (const column of columns) {
    if (column.required && !seen.has(column.code)) problems.push({ code: 'required_unmapped', column: column.code });
  }
  return problems;
}

/** A data row's cells by column code, through the mapping (cells beyond the headers are ignored). */
export function cellsByColumn(mapping: ColumnMapping, cells: readonly string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  mapping.forEach((code, index) => {
    if (code === null) return;
    const cell = cells[index];
    out[code] = cell === undefined || cell === '' ? null : cell;
  });
  return out;
}

/**
 * Which sheet a file most likely feeds: the one whose code is the file's name, else the one whose
 * columns its headers name most (by code), when at least one required column is named; `null`
 * when nothing fits or two sheets fit equally.
 */
export function guessSheet(fileName: string, headers: readonly string[], sheets: readonly { code: string; columns: readonly MappingColumn[] }[], labels: Readonly<Record<string, Readonly<Record<string, string>>>> = {}): string | null {
  const base = fileName.replace(/\.[^.]*$/, '').trim().toLowerCase();
  const named = sheets.find(sheet => sheet.code === base);
  if (named) return named.code;
  let best: { code: string; score: number } | null = null;
  let tie = false;
  for (const sheet of sheets) {
    const mapping = proposeMapping(headers, sheet.columns, labels[sheet.code]);
    const mapped = new Set(mapping.filter((code): code is string => code !== null));
    if (!sheet.columns.some(column => column.required && mapped.has(column.code))) continue;
    const score = mapped.size;
    if (!best || score > best.score) {
      best = { code: sheet.code, score };
      tie = false;
    }
    else if (score === best.score) {
      tie = true;
    }
  }
  return best && !tie ? best.code : null;
}
