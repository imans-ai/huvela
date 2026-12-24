/**
 * The AFD (Arquivo Fonte de Dados), Brazil's raw file of a time recorder, read and written per
 * layout version. Pure: bytes in, records out, and back.
 *
 * Versions: `004` and `003` (Portaria MTP 671/2021, Anexo V, CPF and ISO date-times with an offset)
 * and `1510` (the legacy layout of Portaria MTE 1510/2009, PIS and local dates without an offset,
 * still produced by older clocks). The version is read from the file itself: a 671 header writes
 * it, a 1510 header has none and is 232 positions long. Text in ISO 8859-1, one fixed-width record
 * per line, ordered by NSR. Source: the official AFD layout PDF of the
 * Ministério do Trabalho of 2026-07-31, layout "004" (Portaria MTP 671/2021, art. 81); not legal
 * advice.
 *
 * needs-validation: br.timeclock.afd-positions
 * needs-validation: br.timeclock.afd-crc
 * needs-validation: br.timeclock.afd-1510-cpf
 */
import type {
  FileCollector, ParsedRecorderFile, RecorderFileContent, RecorderFileContext, RecorderFileProblem, RecorderFileRecord, WorkerIdentifier,
} from '../../../../areas/timeclock';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';

export const AFD_LAYOUT = 'afd';

/** The versions this pack reads, newest first. */
export const AFD_VERSIONS = ['004', '003', '1510'] as const;
export type AfdVersion = (typeof AFD_VERSIONS)[number];

/** A field: its name, its width, and whether it is numeric (zero-padded on the left) or text (space-padded on the right). */
type Field = readonly [name: string, width: number, kind: 'n' | 'a'];

const NSR: Field = ['nsr', 9, 'n'];
const TYPE: Field = ['type', 1, 'n'];
const CRC: Field = ['crc', 4, 'a'];
const STAMP: Field = ['at', 24, 'a'];

/** Portaria 671, Anexo V: the fields of each record type, in order. */
const LAYOUT_671: Readonly<Record<string, readonly Field[]>> = {
  1: [NSR, TYPE, ['employerKind', 1, 'n'], ['employerId', 14, 'a'], ['cno', 14, 'n'], ['employerName', 150, 'a'], ['recorderNumber', 17, 'n'], ['from', 10, 'a'], ['to', 10, 'a'], ['generatedAt', 24, 'a'], ['version', 3, 'a'], ['makerKind', 1, 'n'], ['makerId', 14, 'n'], ['model', 30, 'a'], CRC],
  2: [NSR, TYPE, STAMP, ['responsible', 14, 'n'], ['employerKind', 1, 'n'], ['employerId', 14, 'a'], ['cno', 14, 'n'], ['employerName', 150, 'a'], ['place', 100, 'a'], CRC],
  3: [NSR, TYPE, STAMP, ['worker', 12, 'n'], CRC],
  4: [NSR, TYPE, ['before', 24, 'a'], STAMP, ['responsible', 11, 'n'], CRC],
  5: [NSR, TYPE, STAMP, ['operation', 1, 'a'], ['worker', 12, 'n'], ['name', 52, 'a'], ['other', 4, 'a'], ['responsible', 11, 'n'], CRC],
  6: [NSR, TYPE, STAMP, ['event', 2, 'n']],
  7: [NSR, TYPE, STAMP, ['worker', 12, 'n'], ['recordedAt', 24, 'a'], ['collector', 2, 'n'], ['offline', 1, 'n'], ['hash', 64, 'a']],
  9: [['nsr', 9, 'n'], ['count2', 9, 'n'], ['count3', 9, 'n'], ['count4', 9, 'n'], ['count5', 9, 'n'], ['count6', 9, 'n'], ['count7', 9, 'n'], TYPE],
};

/** Portaria 1510, Anexo I. */
const LAYOUT_1510: Readonly<Record<string, readonly Field[]>> = {
  1: [NSR, TYPE, ['employerKind', 1, 'n'], ['employerId', 14, 'a'], ['cei', 12, 'n'], ['employerName', 150, 'a'], ['recorderNumber', 17, 'n'], ['from', 8, 'n'], ['to', 8, 'n'], ['generatedDate', 8, 'n'], ['generatedTime', 4, 'n']],
  2: [NSR, TYPE, ['date', 8, 'n'], ['time', 4, 'n'], ['employerKind', 1, 'n'], ['employerId', 14, 'a'], ['cei', 12, 'n'], ['employerName', 150, 'a'], ['place', 100, 'a']],
  3: [NSR, TYPE, ['date', 8, 'n'], ['time', 4, 'n'], ['worker', 12, 'n']],
  4: [NSR, TYPE, ['beforeDate', 8, 'n'], ['beforeTime', 4, 'n'], ['date', 8, 'n'], ['time', 4, 'n']],
  5: [NSR, TYPE, ['date', 8, 'n'], ['time', 4, 'n'], ['operation', 1, 'a'], ['worker', 12, 'n'], ['name', 52, 'a']],
  9: [['nsr', 9, 'n'], ['count2', 9, 'n'], ['count3', 9, 'n'], ['count4', 9, 'n'], ['count5', 9, 'n'], TYPE],
};

const width = (fields: readonly Field[]) => fields.reduce((sum, [, size]) => sum + size, 0);

/** The 671 record types whose last field is a CRC-16 over the positions before it. */
const WITH_CRC = new Set(['1', '2', '3', '4', '5']);

const COLLECTORS: Readonly<Record<string, FileCollector>> = { '01': 'mobile', '02': 'web', '03': 'desktop', '04': 'device', '05': 'other' };
const COLLECTOR_CODES: Readonly<Record<FileCollector, string>> = { mobile: '01', web: '02', desktop: '03', device: '04', other: '05' };
const OPERATIONS = { I: 'include', A: 'change', E: 'exclude' } as const;
const OPERATION_CODES = { include: 'I', change: 'A', exclude: 'E' } as const;

/** The literal a 671 file of an alternative or program recorder writes where the detached signature would be (art. 88 §2). */
export const DETACHED_SIGNATURE = 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S';

const MAX_PROBLEMS = 50;

// ---------------------------------------------------------------------------------------------
// Text, CRC and fields

/** CRC-16/KERMIT (polynomial 0x1021 reflected, initial 0) of a line's ISO 8859-1 bytes, as four upper-case hex digits. */
export function crc16Kermit(text: string): string {
  let crc = 0;
  for (let index = 0; index < text.length; index += 1) {
    crc ^= text.charCodeAt(index) & 0xff;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** ISO 8859-1 bytes to text, one character per byte. */
export function latin1Text(bytes: Uint8Array): string {
  let text = '';
  for (let index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]!);
  return text;
}

/** Text to ISO 8859-1 bytes; a character outside it becomes `?`. */
export function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    bytes[index] = code > 0xff ? 0x3f : code;
  }
  return bytes;
}

function readFields(line: string, fields: readonly Field[]): Record<string, string> {
  const values: Record<string, string> = {};
  let at = 0;
  for (const [name, size, kind] of fields) {
    const raw = line.slice(at, at + size);
    values[name] = kind === 'a' ? raw.trimEnd() : raw;
    at += size;
  }
  return values;
}

function writeFields(values: Readonly<Record<string, string>>, fields: readonly Field[]): string {
  return fields.map(([name, size, kind]) => {
    const value = (values[name] ?? '').slice(0, size);
    return kind === 'n' ? value.padStart(size, '0') : value.padEnd(size, ' ');
  }).join('');
}

const digits = (text: string) => /^\d+$/.test(text);

// ---------------------------------------------------------------------------------------------
// Dates and times

const STAMP_671 = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})([+-])(\d{2})(\d{2})$/;

function stamp671(text: string): Instant | null {
  const match = STAMP_671.exec(text);
  if (!match) return null;
  try {
    return Instant.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[5]}${match[6]}:${match[7]}`);
  }
  catch {
    return null;
  }
}

function date671(text: string): LocalDate | null {
  try {
    return LocalDate.parse(text);
  }
  catch {
    return null;
  }
}

function date1510(text: string): LocalDate | null {
  if (!/^\d{8}$/.test(text)) return null;
  try {
    return LocalDate.of(Number(text.slice(4, 8)), Number(text.slice(2, 4)), Number(text.slice(0, 2)));
  }
  catch {
    return null;
  }
}

function stamp1510(date: string, time: string, zone: TimeZone): Instant | null {
  const day = date1510(date);
  if (day === null || !/^\d{4}$/.test(time)) return null;
  try {
    return Instant.fromLocal(day, LocalTime.of(Number(time.slice(0, 2)), Number(time.slice(2, 4))), zone);
  }
  catch {
    return null;
  }
}

/** `AAAA-MM-ddThh:mm:00±hhmm` in the zone; seconds are written as `00` (the layout keeps minutes). */
function write671(at: Instant, zone: TimeZone): string {
  const local = Instant.inZone(at, zone);
  const offset = Math.abs(local.offsetSeconds);
  const sign = local.offsetSeconds < 0 ? '-' : '+';
  const hours = String(Math.floor(offset / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((offset % 3600) / 60)).padStart(2, '0');
  return `${local.date}T${local.time.slice(0, 5)}:00${sign}${hours}${minutes}`;
}

function write1510Date(date: LocalDate): string {
  const [year, month, day] = date.split('-');
  return `${day}${month}${year}`;
}

function write1510(at: Instant, zone: TimeZone): { date: string; time: string } {
  const local = Instant.inZone(at, zone);
  return { date: write1510Date(local.date), time: local.time.slice(0, 5).replace(':', '') };
}

// ---------------------------------------------------------------------------------------------
// Reading

/** The version a header line declares, or `null` when it is none this pack knows. */
export function afdVersionOf(header: string): AfdVersion | null {
  if (!header.startsWith('000000000') || header[9] !== '1') return null;
  const declared = header.slice(250, 253);
  if (header.length === width(LAYOUT_671[1]!) && (declared === '003' || declared === '004')) return declared;
  if (header.length === width(LAYOUT_1510[1]!)) return '1510';
  return null;
}

function workerOf(field: string, version: AfdVersion): WorkerIdentifier | null {
  if (!/^\d{12}$/.test(field)) return null;
  if (version !== '1510') return { scheme: 'cpf', value: field.slice(1) };
  // A 1510 clock writes the PIS; a worker without one is written as `9` followed by the CPF.
  return field.startsWith('9') ? { scheme: 'cpf', value: field.slice(1) } : { scheme: 'pis', value: field.slice(1) };
}

/** Reads an AFD of any version this pack knows. Errors refuse the file; warnings are kept with it. */
export function parseAfd(bytes: Uint8Array, context: RecorderFileContext): ParsedRecorderFile {
  const problems: RecorderFileProblem[] = [];
  const problem = (line: number, code: string, severity: 'error' | 'warning' = 'error') => {
    if (problems.length < MAX_PROBLEMS) problems.push({ line, code, severity });
  };
  const lines = latin1Text(bytes).split(/\r\n|\n|\r/);
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  if (lines.length === 0) return { ok: false, problems: [{ line: 0, code: 'empty_file', severity: 'error' }] };

  const header = lines[0]!;
  const version = afdVersionOf(header);
  if (version === null) {
    const code = header.startsWith('000000000') && header[9] === '1' ? 'unknown_layout' : 'missing_header';
    return { ok: false, problems: [{ line: 1, code, severity: 'error' }] };
  }
  const layout = version === '1510' ? LAYOUT_1510 : LAYOUT_671;
  const checkCrc = version !== '1510' && context.classification === 'rep_a';
  const crcOk = (line: string) => line.slice(-4) === crc16Kermit(line.slice(0, -4));

  const head = readFields(header, layout[1]!);
  if (checkCrc && !crcOk(header)) problem(1, 'crc_mismatch', 'warning');
  const from = version === '1510' ? date1510(head.from!) : date671(head.from!);
  const to = version === '1510' ? date1510(head.to!) : date671(head.to!);
  if (from === null || to === null || LocalDate.compare(from, to) > 0) problem(1, 'bad_range');
  const generatedAt = version === '1510' ? stamp1510(head.generatedDate!, head.generatedTime!, context.zone) : stamp671(head.generatedAt!);

  const records: RecorderFileRecord[] = [];
  const counts: Record<string, number> = {};
  const seen = new Set<number>();
  let previous = 0;
  let trailer: Record<string, string> | null = null;
  for (let index = 1; index < lines.length; index += 1) {
    const text = lines[index]!;
    const line = index + 1;
    if (trailer !== null) {
      // After the trailer, only the signature (or its placeholder) may follow.
      if (index !== lines.length - 1) problem(line, 'after_trailer');
      continue;
    }
    if (text.startsWith('999999999')) {
      const fields = layout[9]!;
      if (text.length !== width(fields) || !text.endsWith('9')) problem(line, 'bad_length');
      else trailer = readFields(text, fields);
      continue;
    }
    const type = text[9] ?? '';
    const fields = type === '1' || type === '9' ? undefined : layout[type];
    if (!fields) {
      problem(line, 'unknown_record_type');
      continue;
    }
    if (text.length !== width(fields)) {
      problem(line, 'bad_length');
      continue;
    }
    const values = readFields(text, fields);
    if (!digits(values.nsr!)) {
      problem(line, 'bad_sequence');
      continue;
    }
    const sequence = Number(values.nsr);
    if (seen.has(sequence)) {
      problem(line, 'duplicate_sequence');
      continue;
    }
    if (sequence <= previous) problem(line, 'sequence_order', 'warning');
    seen.add(sequence);
    previous = Math.max(previous, sequence);
    if (checkCrc && WITH_CRC.has(type) && !crcOk(text)) problem(line, 'crc_mismatch', 'warning');
    counts[type] = (counts[type] ?? 0) + 1;

    const at = version === '1510' ? stamp1510(values.date!, values.time!, context.zone) : stamp671(values.at!);
    if (at === null) {
      problem(line, 'bad_date');
      continue;
    }
    const record = recordOf({ type, values, line, sequence, at, version, zone: context.zone });
    if (typeof record === 'string') {
      problem(line, record);
      continue;
    }
    if (from !== null && to !== null) {
      const day = Instant.inZone(record.at, context.zone).date;
      if (LocalDate.compare(day, from) < 0 || LocalDate.compare(day, to) > 0) problem(line, 'outside_range', 'warning');
    }
    records.push(record);
  }
  if (trailer === null) problem(lines.length, 'missing_trailer', 'warning');
  else {
    const types = version === '1510' ? ['2', '3', '4', '5'] : ['2', '3', '4', '5', '6', '7'];
    if (types.some(type => Number(trailer![`count${type}`]) !== (counts[type] ?? 0))) problem(lines.length, 'trailer_counts', 'warning');
  }

  if (problems.some(item => item.severity === 'error') || from === null || to === null) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    content: {
      layout: AFD_LAYOUT,
      version,
      employer: { taxId: head.employerId!.trim(), name: head.employerName!.trim() },
      recorderNumber: /^0*$/.test(head.recorderNumber!) ? null : head.recorderNumber!.replace(/^0+(?=.)/, ''),
      from,
      to,
      generatedAt,
      records,
    },
    warnings: problems,
  };
}

function recordOf(input: {
  type: string;
  values: Readonly<Record<string, string>>;
  line: number;
  sequence: number;
  at: Instant;
  version: AfdVersion;
  zone: TimeZone;
}): RecorderFileRecord | string {
  const { type, values, line, sequence, at, version } = input;
  const base = { line, sequence, at };
  switch (type) {
    case '2':
      return { ...base, kind: 'employer_change' };
    case '3': {
      const worker = workerOf(values.worker!, version);
      if (worker === null) return 'bad_worker_identifier';
      return { ...base, kind: 'punch', worker, recordedAt: null, collector: null, online: null, hash: null };
    }
    case '4': {
      const before = version === '1510' ? stamp1510(values.beforeDate!, values.beforeTime!, input.zone) : stamp671(values.before!);
      if (before === null) return 'bad_date';
      return { ...base, kind: 'clock_adjustment', before };
    }
    case '5': {
      const worker = workerOf(values.worker!, version);
      const operation = OPERATIONS[values.operation as keyof typeof OPERATIONS];
      if (worker === null) return 'bad_worker_identifier';
      if (!operation) return 'bad_operation';
      return { ...base, kind: 'worker_enrolment', operation, worker };
    }
    case '6':
      return { ...base, kind: 'sensitive_event', event: values.event! };
    case '7': {
      const worker = workerOf(values.worker!, version);
      const recordedAt = stamp671(values.recordedAt!);
      const collector = COLLECTORS[values.collector!];
      if (worker === null) return 'bad_worker_identifier';
      if (recordedAt === null) return 'bad_date';
      if (!collector || (values.offline !== '0' && values.offline !== '1')) return 'bad_collector';
      return { ...base, kind: 'punch', worker, recordedAt, collector, online: values.offline === '0', hash: values.hash! };
    }
    default:
      return 'unknown_record_type';
  }
}

// ---------------------------------------------------------------------------------------------
// Writing

function workerField(worker: WorkerIdentifier, version: AfdVersion): string {
  if (version === '1510' && worker.scheme === 'cpf') return `9${worker.value}`;
  return worker.value;
}

/** Writes an AFD in the content's version, with CRLF line ends, in ISO 8859-1. Every 671 CRC is CRC-16/KERMIT. */
export function serialiseAfd(content: RecorderFileContent, context: RecorderFileContext): Uint8Array {
  const version = AFD_VERSIONS.find(item => item === content.version);
  if (!version) throw new TypeError(`An AFD of version ${content.version} cannot be written`);
  const layout = version === '1510' ? LAYOUT_1510 : LAYOUT_671;
  const zone = context.zone;
  const withCrc = (text: string) => `${text.slice(0, -4)}${crc16Kermit(text.slice(0, -4))}`;
  const employerKind = content.employer.taxId.length === 14 ? '1' : '2';
  const lines: string[] = [];

  if (version === '1510') {
    const generated = content.generatedAt === null ? { date: '', time: '' } : write1510(content.generatedAt, zone);
    lines.push(writeFields({
      nsr: '0', type: '1', employerKind, employerId: content.employer.taxId, employerName: content.employer.name, recorderNumber: content.recorderNumber ?? '',
      from: write1510Date(content.from), to: write1510Date(content.to), generatedDate: generated.date, generatedTime: generated.time,
    }, layout[1]!));
  }
  else {
    lines.push(withCrc(writeFields({
      nsr: '0', type: '1', employerKind, employerId: content.employer.taxId, employerName: content.employer.name, recorderNumber: content.recorderNumber ?? '',
      from: content.from, to: content.to, generatedAt: content.generatedAt === null ? '' : write671(content.generatedAt, zone), version, makerKind: '1',
    }, layout[1]!)));
  }

  const counts: Record<string, number> = {};
  for (const record of content.records) {
    const type = typeOf(record);
    const fields = layout[type];
    if (!fields) throw new TypeError(`An AFD of version ${version} has no record of type ${type}`);
    counts[type] = (counts[type] ?? 0) + 1;
    const values: Record<string, string> = { nsr: String(record.sequence), type };
    if (version === '1510') {
      Object.assign(values, write1510(record.at, zone));
      if (record.kind === 'clock_adjustment') {
        const before = write1510(record.before, zone);
        Object.assign(values, { beforeDate: before.date, beforeTime: before.time });
      }
    }
    else {
      values.at = write671(record.at, zone);
      if (record.kind === 'clock_adjustment') values.before = write671(record.before, zone);
    }
    if (record.kind === 'employer_change') Object.assign(values, { employerKind, employerId: content.employer.taxId, employerName: content.employer.name });
    if (record.kind === 'punch') {
      values.worker = workerField(record.worker, version);
      if (type === '7') {
        Object.assign(values, {
          recordedAt: write671(record.recordedAt ?? record.at, zone),
          collector: COLLECTOR_CODES[record.collector ?? 'other'],
          offline: record.online === false ? '1' : '0',
          hash: record.hash ?? '',
        });
      }
    }
    if (record.kind === 'worker_enrolment') Object.assign(values, { worker: workerField(record.worker, version), operation: OPERATION_CODES[record.operation] });
    if (record.kind === 'sensitive_event') values.event = record.event;
    const line = writeFields(values, fields);
    lines.push(version !== '1510' && WITH_CRC.has(type) ? withCrc(line) : line);
  }

  const types = version === '1510' ? ['2', '3', '4', '5'] : ['2', '3', '4', '5', '6', '7'];
  const trailer: Record<string, string> = { nsr: '999999999', type: '9' };
  for (const type of types) trailer[`count${type}`] = String(counts[type] ?? 0);
  lines.push(writeFields(trailer, layout[9]!));
  if (version !== '1510' && (context.classification === 'rep_a' || context.classification === 'rep_p')) lines.push(DETACHED_SIGNATURE);
  return latin1Bytes(`${lines.join('\r\n')}\r\n`);
}

function typeOf(record: RecorderFileRecord): string {
  switch (record.kind) {
    case 'employer_change':
      return '2';
    case 'punch':
      return record.recordedAt === null ? '3' : '7';
    case 'clock_adjustment':
      return '4';
    case 'worker_enrolment':
      return '5';
    case 'sensitive_event':
      return '6';
  }
}
