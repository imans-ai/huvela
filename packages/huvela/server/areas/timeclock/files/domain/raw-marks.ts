/**
 * The raw marks file: a Recorder's journal in Huvela's own layout, for a `managerial` Recorder or a
 * pack without statutory files. It is never named or formatted as an AFD: the first line says so.
 * Pure: rows in, text out.
 */

export const RAW_MARKS_LAYOUT = 'huvela-raw-marks-v1';

export const RAW_MARKS_BANNER = `# ${RAW_MARKS_LAYOUT}: raw marks of a Huvela Recorder. Not an AFD and not a statutory file; no legal effect.`;

export const RAW_MARKS_COLUMNS = [
  'sequence', 'kind', 'recorded_at', 'punched_at', 'local_date', 'local_time', 'time_zone', 'offset_seconds', 'collector', 'transport', 'online',
  'worker_scheme', 'worker_value', 'relationship_id', 'annotations', 'evidence_commitment', 'prev_hash', 'hash',
] as const;

export type RawMarksRow = Readonly<Record<(typeof RAW_MARKS_COLUMNS)[number], string | number | boolean | null | readonly string[]>>;

function cell(value: RawMarksRow[keyof RawMarksRow]): string {
  if (value === null) return '';
  const text = Array.isArray(value) ? value.join('|') : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The file's text: the banner, a line naming the Recorder, the range and how many records the reader may not see, the header and one line per record. */
export function rawMarksText(input: { recorderName: string; classificationCode: string | null; from: string; to: string; withheld: number; rows: readonly RawMarksRow[] }): string {
  const lines = [
    RAW_MARKS_BANNER,
    `# recorder=${cell(input.recorderName)}; classification=${input.classificationCode ?? 'none'}; from=${input.from}; to=${input.to}; withheld=${input.withheld}`,
    RAW_MARKS_COLUMNS.join(','),
    ...input.rows.map(row => RAW_MARKS_COLUMNS.map(column => cell(row[column])).join(',')),
  ];
  return `${lines.join('\r\n')}\r\n`;
}
