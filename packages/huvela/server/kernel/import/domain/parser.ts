/**
 * The parser seam: the one place that turns an uploaded file into a table of header and rows. Every
 * other part of the kernel reads `ParsedFile` and knows nothing of formats.
 *
 * Adapters shipped: CSV (`csv.ts`). A workbook adapter is added here, behind the same type, when
 * the workspace's dependency catalog admits a spreadsheet library; until then a workbook is refused
 * as `unsupported_format`, and no spreadsheet parser is written by hand.
 */
import { CsvError, type CsvRow, parseCsv } from './csv';

/** Limits on what a customer may upload: the files are untrusted. */
export const UPLOAD_LIMITS = {
  /** Bytes per file. */
  maxFileBytes: 5 * 1024 * 1024,
  /** Files per run. */
  maxFiles: 10,
  /** Data rows per file. */
  maxRows: 20_000,
  /** Data rows per run, over every file. */
  maxRunRows: 50_000,
  maxColumns: 200,
} as const;

export interface ParsedFile {
  readonly format: 'csv';
  readonly encoding: string;
  readonly header: readonly string[];
  readonly rows: readonly CsvRow[];
  /** Whether decimals in the file are written with a comma. */
  readonly decimalComma: boolean;
}

export type ParseFailure = 'unsupported_format' | 'too_large' | 'empty' | 'unterminated_quote' | 'too_many_rows' | 'too_many_columns';

export type ParseResult = { readonly file: ParsedFile } | { readonly failure: ParseFailure; readonly line: number | null };

const CSV_NAMES = /\.(csv|txt)$/i;

/** Parses one uploaded file by its name's extension, within `UPLOAD_LIMITS`. */
export function parseUpload(name: string, bytes: Uint8Array): ParseResult {
  if (bytes.byteLength > UPLOAD_LIMITS.maxFileBytes) return { failure: 'too_large', line: null };
  if (!CSV_NAMES.test(name)) return { failure: 'unsupported_format', line: null };
  try {
    const table = parseCsv(bytes, { maxRows: UPLOAD_LIMITS.maxRows, maxColumns: UPLOAD_LIMITS.maxColumns });
    return { file: { format: 'csv', encoding: table.encoding, header: table.header, rows: table.rows, decimalComma: table.decimalComma } };
  }
  catch (error) {
    if (error instanceof CsvError) return { failure: error.reason, line: error.line };
    throw error;
  }
}
