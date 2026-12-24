/**
 * The CSV adapter behind the parser seam (`parser.ts`): one sheet per file, as spreadsheets export
 * it. No spreadsheet library is in the workspace catalog, so the workbook adapter comes later behind
 * the same seam; this file never grows into a workbook parser.
 *
 * - Encoding: UTF-8, with or without a byte-order mark; a file that is not valid UTF-8 is read as
 *   Windows-1252, which is what a spreadsheet saves as "CSV" on a Portuguese or Spanish desktop.
 * - Delimiter: comma, semicolon or tab, whichever the header line uses most outside quotes. A
 *   semicolon-separated file is taken to write decimals with a comma (`1.234,56`), as Brazilian
 *   spreadsheets export them.
 * - Quotes as RFC 4180: a quoted field may hold the delimiter, line breaks and doubled quotes.
 * - Blank lines are skipped; every row keeps the line number it started on, for issues.
 */

export type Delimiter = ',' | ';' | '\t';
export type Encoding = 'utf-8' | 'windows-1252';

export interface CsvRow {
  /** The line the row starts on, counting the header as line 1. */
  readonly line: number;
  readonly cells: readonly string[];
}

export interface CsvTable {
  readonly encoding: Encoding;
  readonly delimiter: Delimiter;
  /** Whether decimals are written with a comma (a semicolon-separated file). */
  readonly decimalComma: boolean;
  readonly header: readonly string[];
  readonly rows: readonly CsvRow[];
}

/** Why a file could not be read at all. */
export type CsvFailure = 'empty' | 'unterminated_quote' | 'too_many_rows' | 'too_many_columns';

export class CsvError extends Error {
  readonly reason: CsvFailure;
  readonly line: number | null;

  constructor(reason: CsvFailure, line: number | null = null) {
    super(`csv: ${reason}${line === null ? '' : ` at line ${line}`}`);
    this.name = 'CsvError';
    this.reason = reason;
    this.line = line;
  }
}

export interface CsvLimits {
  /** Data rows, header excluded. */
  readonly maxRows: number;
  readonly maxColumns: number;
}

const BOM = [0xEF, 0xBB, 0xBF];

/** The text of a file: UTF-8 (a byte-order mark dropped), else Windows-1252. */
export function decodeText(bytes: Uint8Array): { text: string; encoding: Encoding } {
  const hasBom = BOM.every((byte, index) => bytes[index] === byte);
  const body = hasBom ? bytes.subarray(BOM.length) : bytes;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' };
  }
  catch {
    return { text: new TextDecoder('windows-1252').decode(body), encoding: 'windows-1252' };
  }
}

/** The delimiter the first line uses most, outside quotes; comma on a tie or none. */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && char in counts) counts[char as Delimiter] += 1;
  }
  const order: Delimiter[] = [',', ';', '\t'];
  return order.reduce((best, candidate) => (counts[candidate] > counts[best] ? candidate : best), ',');
}

/** Splits CSV text into records of fields, with the line each record starts on. */
function records(text: string, delimiter: Delimiter, limits: CsvLimits): CsvRow[] {
  const out: CsvRow[] = [];
  let field = '';
  let cells: string[] = [];
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRecord = () => {
    cells.push(field);
    field = '';
    if (cells.length > limits.maxColumns) throw new CsvError('too_many_columns', start);
    if (cells.some(cell => cell.trim() !== '')) {
      if (out.length > limits.maxRows) throw new CsvError('too_many_rows', start);
      out.push({ line: start, cells });
    }
    cells = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      }
      else if (char === '"') {
        quoted = false;
      }
      else {
        if (char === '\n') line += 1;
        field += char;
      }
      continue;
    }
    if (char === '"' && field.trim() === '') {
      field = '';
      quoted = true;
    }
    else if (char === delimiter) {
      cells.push(field);
      field = '';
    }
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      endRecord();
      line += 1;
      start = line;
    }
    else {
      field += char;
    }
  }
  if (quoted) throw new CsvError('unterminated_quote', start);
  if (field !== '' || cells.length > 0) endRecord();
  return out;
}

/** Reads a CSV file: its encoding, delimiter, header and data rows, within the limits. */
export function parseCsv(bytes: Uint8Array, limits: CsvLimits): CsvTable {
  const { text, encoding } = decodeText(bytes);
  const delimiter = detectDelimiter(text);
  const all = records(text, delimiter, limits);
  const [header, ...rows] = all;
  if (!header) throw new CsvError('empty');
  return {
    encoding,
    delimiter,
    decimalComma: delimiter === ';',
    header: header.cells.map(cell => cell.trim()),
    rows: rows.map(row => ({ line: row.line, cells: row.cells.map(cell => cell.trim()) })),
  };
}
