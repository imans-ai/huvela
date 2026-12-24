/**
 * Columns of a sheet: what a registration may declare, the checks a registration passes, and how a
 * cell's text becomes a typed value or an issue. Pure.
 */
import type { DataClass } from '../../audit';
import { LocalDate } from '../../time';

/** The value types a column may have. A closed list: there is no password type. */
export const COLUMN_TYPES = ['text', 'integer', 'decimal', 'date', 'boolean', 'option'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface SheetColumn {
  /** Stable code, `snake_case`; the template writes it next to the header. */
  readonly code: string;
  readonly type: ColumnType;
  /** The Data Class of the personal data the column holds; `null` when it holds none. */
  readonly dataClass: DataClass | null;
  readonly required?: boolean;
  /** i18n key of the header, in the owning module's locale file. */
  readonly headerKey: string;
  /** For `option`: the accepted codes. */
  readonly options?: readonly string[];
  /** For `text`: the longest accepted value (default 500). */
  readonly maxLength?: number;
}

/** A cell's typed value: text, a whole number, a decimal as exact text (`"1234.56"`), a date, a flag. */
export type CellValue = string | number | boolean | null;

/** A problem with one row (or one cell of it). Never carries a value from the file. */
export interface RowIssue {
  /** The column it is about, if one. */
  readonly column: string | null;
  /** A kernel code (`required`, `invalid_date`…) or the owner's i18n key (`huvela.<module>.…`). */
  readonly code: string;
  readonly severity: 'error' | 'warning';
  /** Values for the copy: codes, counts, row numbers; never cell contents. */
  readonly params?: Readonly<Record<string, string | number>>;
}

const CODE = /^[a-z][a-z0-9_]*$/;
const SHEET_CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_-]*$/;
const I18N_KEY = /^huvela\.[a-z0-9_.-]+$/i;
const DEFAULT_MAX_LENGTH = 500;

/**
 * Column codes that would carry a credential or a Host User: no sheet may import them (ADR 0018).
 * Matched as whole words of the code.
 */
const FORBIDDEN_WORDS = ['password', 'passwd', 'pwd', 'passphrase', 'senha', 'contrasena', 'secret', 'token', 'login', 'username', 'user'];

export function forbiddenColumn(code: string): boolean {
  const words = code.split('_');
  return words.some(word => FORBIDDEN_WORDS.includes(word));
}

/** Why a registration is refused, or `null`. */
export function registrationProblem(sheet: {
  code: string;
  columns: readonly SheetColumn[];
  matchKeys: readonly string[];
  dependsOn?: readonly string[];
  labelKey: string;
}, isDataClass: (value: unknown) => boolean): string | null {
  if (!SHEET_CODE.test(sheet.code)) return `A sheet code is <module>.<name>, not "${sheet.code}"`;
  if (!I18N_KEY.test(sheet.labelKey)) return `Sheet ${sheet.code}: labelKey is an huvela.* i18n key`;
  if (sheet.columns.length === 0) return `Sheet ${sheet.code} has no columns`;
  const seen = new Set<string>();
  for (const column of sheet.columns) {
    if (!CODE.test(column.code)) return `Sheet ${sheet.code}: a column code is snake_case, not "${column.code}"`;
    if (seen.has(column.code)) return `Sheet ${sheet.code}: column ${column.code} is declared twice`;
    seen.add(column.code);
    if (forbiddenColumn(column.code)) return `Sheet ${sheet.code}: column ${column.code} would import a password or a Host User, which is never importable`;
    if (!(COLUMN_TYPES as readonly string[]).includes(column.type)) return `Sheet ${sheet.code}: column ${column.code} has an unknown type`;
    if (column.dataClass !== null && !isDataClass(column.dataClass)) return `Sheet ${sheet.code}: column ${column.code} has an unknown Data Class`;
    if (!I18N_KEY.test(column.headerKey)) return `Sheet ${sheet.code}: column ${column.code} needs an huvela.* headerKey`;
    if (column.type === 'option' && !(column.options && column.options.length > 0)) return `Sheet ${sheet.code}: option column ${column.code} lists no options`;
  }
  if (sheet.matchKeys.length === 0) return `Sheet ${sheet.code} has no match key`;
  for (const key of sheet.matchKeys) {
    const column = sheet.columns.find(item => item.code === key);
    if (!column) return `Sheet ${sheet.code}: match key ${key} is not one of its columns`;
    if (!column.required) return `Sheet ${sheet.code}: match key ${key} must be a required column`;
  }
  for (const dependency of sheet.dependsOn ?? []) {
    if (!SHEET_CODE.test(dependency)) return `Sheet ${sheet.code} depends on "${dependency}", which is not a sheet code`;
    if (dependency === sheet.code) return `Sheet ${sheet.code} depends on itself`;
  }
  return null;
}

const TRUE = ['true', 'yes', 'y', 'sim', 's', 'si', 'sí', 'verdadeiro', 'verdadero', '1', 'x'];
const FALSE = ['false', 'no', 'n', 'não', 'nao', 'falso', '0'];

/** `1.234,56` (comma decimals) or `1,234.56` as exact text `1234.56`; `null` when it is not a number. */
export function parseDecimal(text: string, decimalComma: boolean): string | null {
  const compact = text.replace(/[\s\u00A0]/g, '');
  const [thousands, decimal] = decimalComma ? ['.', ','] : [',', '.'];
  const pattern = decimalComma
    ? /^[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/
    : /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;
  if (!pattern.test(compact)) return null;
  const normalised = compact.split(thousands).join('').replace(decimal, '.').replace(/^\+/, '');
  const [whole, fraction] = normalised.split('.');
  const trimmed = whole!.replace(/^(-?)0+(?=\d)/, '$1');
  return fraction === undefined ? trimmed : `${trimmed}.${fraction}`;
}

/** `2026-11-14` or `14/11/2026` (day first, never month first) as a date; `null` otherwise. */
export function parseDate(text: string): LocalDate | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dayFirst = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text);
  const parts = iso ? [iso[1], iso[2], iso[3]] : dayFirst ? [dayFirst[3], dayFirst[2], dayFirst[1]] : null;
  if (!parts) return null;
  const candidate = `${parts[0]}-${parts[1]!.padStart(2, '0')}-${parts[2]!.padStart(2, '0')}`;
  return LocalDate.is(candidate) ? candidate : null;
}

/** A cell read by its column's type: the value, or the issue that refuses it. */
export function readCell(column: SheetColumn, text: string | null | undefined, decimalComma: boolean): { value: CellValue } | { issue: RowIssue } {
  const raw = (text ?? '').trim();
  const issue = (code: string, params?: Record<string, string | number>): { issue: RowIssue } => ({
    issue: { column: column.code, code, severity: 'error', ...(params ? { params } : {}) },
  });
  if (raw === '') return column.required ? issue('required') : { value: null };
  switch (column.type) {
    case 'text': {
      const max = column.maxLength ?? DEFAULT_MAX_LENGTH;
      return raw.length > max ? issue('too_long', { max }) : { value: raw };
    }
    case 'integer': {
      const decimal = parseDecimal(raw, decimalComma);
      if (decimal === null || decimal.includes('.') || !Number.isSafeInteger(Number(decimal))) return issue('invalid_integer');
      return { value: Number(decimal) };
    }
    case 'decimal': {
      const decimal = parseDecimal(raw, decimalComma);
      return decimal === null ? issue('invalid_decimal') : { value: decimal };
    }
    case 'date': {
      const date = parseDate(raw);
      return date === null ? issue('invalid_date') : { value: date };
    }
    case 'boolean': {
      const lower = raw.toLowerCase();
      if (TRUE.includes(lower)) return { value: true };
      if (FALSE.includes(lower)) return { value: false };
      return issue('invalid_boolean');
    }
    case 'option': {
      const found = (column.options ?? []).find(option => option.toLowerCase() === raw.toLowerCase());
      return found === undefined ? issue('unknown_option') : { value: found };
    }
  }
}

/** Every cell of a row read by its columns: the typed values and the issues. */
export function readRow(columns: readonly SheetColumn[], cells: Readonly<Record<string, string | null>>, decimalComma: boolean): {
  values: Record<string, CellValue>;
  issues: RowIssue[];
} {
  const values: Record<string, CellValue> = {};
  const issues: RowIssue[] = [];
  for (const column of columns) {
    const read = readCell(column, cells[column.code], decimalComma);
    if ('issue' in read) {
      issues.push(read.issue);
      values[column.code] = null;
    }
    else {
      values[column.code] = read.value;
    }
  }
  return { values, issues };
}
