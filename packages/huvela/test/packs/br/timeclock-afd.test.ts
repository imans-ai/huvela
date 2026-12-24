/**
 * Golden cases of the `br` pack's AFD reader and writer: one fictional file of each layout version
 * the pack reads (Portaria MTP 671/2021 Anexo V versions 003 and 004, and the legacy layout of
 * Portaria MTE 1510/2009), written here field by field from the published layouts, and what the
 * reader gives back. Source: Portaria MTP 671/2021 art. 81 and the official layouts; widths pending
 * validation (`br.timeclock.afd-positions`). Every number is fictional.
 */
import { describe, expect, it } from 'vitest';
import { brRecorder } from '../../../server/packs/br/timeclock';
import { crc16Kermit, latin1Bytes, latin1Text, parseAfd, serialiseAfd } from '../../../server/packs/br/timeclock/domain/afd';
import type { RecorderFileContent } from '../../../server/areas/timeclock/ports';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';

const MANAUS = TimeZone.parse('America/Manaus');
const CNPJ = cnpjOf(fictionalCnpjRoot('afd-golden'), 2);
const CPF_ANA = fictionalCpf('afd-golden:ana');
const CPF_BENTO = fictionalCpf('afd-golden:bento');
const PIS_CAIO = '12058444207';
const NAME = 'Alfa Ponto Indústria Ltda.';

/** Numeric field: zero-padded on the left. */
const n = (value: string | number, width: number) => String(value).padStart(width, '0');
/** Text field: space-padded on the right. */
const a = (value: string, width: number) => value.padEnd(width, ' ');
/** A 671 record whose last four positions are its CRC-16/KERMIT. */
const crc = (text: string) => `${text}${crc16Kermit(text)}`;
const file = (lines: readonly string[]) => latin1Bytes(`${lines.join('\r\n')}\r\n`);
const at = (text: string) => Instant.parse(text);
const context = (classification: string) => ({ classification, zone: MANAUS });

/** Version 003 (a conventional clock): employer, enrolment, two marks, a clock adjustment, a sensitive event. */
const v003 = [
  crc(`${n(0, 9)}1` + `1${a(CNPJ, 14)}${n(0, 14)}${a(NAME, 150)}${n('4004330000001', 17)}2026-11-022026-11-06` + `2026-11-07T07:00:00-0400003` + `1${n(0, 14)}${a('RX-1', 30)}`),
  crc(`${n(1, 9)}2` + `2026-11-02T07:30:00-0400${n(0, 14)}1${a(CNPJ, 14)}${n(0, 14)}${a(NAME, 150)}${a('Fábrica Manaus', 100)}`),
  crc(`${n(2, 9)}5` + `2026-11-02T07:40:00-0400I${n(CPF_ANA, 12)}${a('ANA PRADO', 52)}${a('', 4)}${n(0, 11)}`),
  crc(`${n(3, 9)}3` + `2026-11-03T06:01:00-0400${n(CPF_ANA, 12)}`),
  crc(`${n(4, 9)}3` + `2026-11-03T14:22:00-0400${n(CPF_ANA, 12)}`),
  crc(`${n(5, 9)}4` + `2026-11-04T08:00:00-04002026-11-04T08:02:00-0400${n(0, 11)}`),
  `${n(6, 9)}6` + `2026-11-05T03:10:00-040002`,
  `999999999${n(1, 9)}${n(2, 9)}${n(1, 9)}${n(1, 9)}${n(1, 9)}${n(0, 9)}9`,
];

/** Version 004 (an alternative system): a mark of a program with its collector, the signature placeholder, and one record whose CRC is wrong. */
const v004 = [
  crc(`${n(0, 9)}1` + `1${a(CNPJ, 14)}${n(0, 14)}${a(NAME, 150)}${n('46219000001234', 17)}2026-11-032026-11-03` + `2026-11-04T07:00:00-0400004` + `1${n(0, 14)}${a('', 30)}`),
  `${n(10, 9)}3` + `2026-11-03T06:00:00-0400${n(CPF_BENTO, 12)}FFFF`,
  `${n(11, 9)}7` + `2026-11-03T14:20:00-0400${n(CPF_BENTO, 12)}2026-11-03T14:20:05-0400021${'ab'.repeat(32)}`,
  `999999999${n(0, 9)}${n(1, 9)}${n(0, 9)}${n(0, 9)}${n(0, 9)}${n(1, 9)}9`,
  'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S',
];

/** Portaria 1510 (an older clock): local times without an offset, a PIS, and a worker without a PIS written as 9 and the CPF. */
const v1510 = [
  `${n(0, 9)}1` + `1${a(CNPJ, 14)}${n(0, 12)}${a(NAME, 150)}${n('00012345678901234', 17)}0211202606112026` + `071120260700`,
  `${n(1, 9)}3` + `031120260601${n(PIS_CAIO, 12)}`,
  `${n(2, 9)}3` + `031120261422` + `9${CPF_ANA}`,
  `${n(3, 9)}5` + `021120260740I${n(PIS_CAIO, 12)}${a('CAIO LIMA', 52)}`,
  `999999999${n(0, 9)}${n(2, 9)}${n(0, 9)}${n(1, 9)}9`,
];

describe('the layout of the fixtures', () => {
  it('has the widths of each record type', () => {
    expect(v003.map(line => line.length)).toEqual([302, 331, 118, 50, 50, 73, 36, 64]);
    expect(v004.slice(0, 4).map(line => line.length)).toEqual([302, 50, 137, 64]);
    expect(v1510.map(line => line.length)).toEqual([232, 34, 34, 87, 46]);
  });

  it('computes CRC-16/KERMIT (check value of "123456789": 2189)', () => {
    expect(crc16Kermit('123456789')).toBe('2189');
    expect(crc16Kermit('')).toBe('0000');
  });

  it('keeps a file in ISO 8859-1, one byte per character', () => {
    const bytes = latin1Bytes('Fábrica');
    expect([...bytes]).toEqual([0x46, 0xe1, 0x62, 0x72, 0x69, 0x63, 0x61]);
    expect(latin1Text(bytes)).toBe('Fábrica');
  });
});

describe('reading version 003 of Portaria 671', () => {
  const parsed = parseAfd(file(v003), context('rep_c'));

  it('reads the header and every record, with the instants of the file\'s offsets', () => {
    expect(parsed).toEqual({
      ok: true,
      warnings: [],
      content: {
        layout: 'afd',
        version: '003',
        employer: { taxId: CNPJ, name: NAME },
        recorderNumber: '4004330000001',
        from: LocalDate.parse('2026-11-02'),
        to: LocalDate.parse('2026-11-06'),
        generatedAt: at('2026-11-07T11:00:00Z'),
        records: [
          { line: 2, sequence: 1, at: at('2026-11-02T11:30:00Z'), kind: 'employer_change' },
          { line: 3, sequence: 2, at: at('2026-11-02T11:40:00Z'), kind: 'worker_enrolment', operation: 'include', worker: { scheme: 'cpf', value: CPF_ANA } },
          { line: 4, sequence: 3, at: at('2026-11-03T10:01:00Z'), kind: 'punch', worker: { scheme: 'cpf', value: CPF_ANA }, recordedAt: null, collector: null, online: null, hash: null },
          { line: 5, sequence: 4, at: at('2026-11-03T18:22:00Z'), kind: 'punch', worker: { scheme: 'cpf', value: CPF_ANA }, recordedAt: null, collector: null, online: null, hash: null },
          { line: 6, sequence: 5, at: at('2026-11-04T12:02:00Z'), kind: 'clock_adjustment', before: at('2026-11-04T12:00:00Z') },
          { line: 7, sequence: 6, at: at('2026-11-05T07:10:00Z'), kind: 'sensitive_event', event: '02' },
        ],
      },
    });
  });

  it('writes the same records back, byte for byte for what the content carries', () => {
    if (!parsed.ok) throw new Error('not parsed');
    const written = latin1Text(serialiseAfd(parsed.content, context('rep_c'))).split('\r\n');
    // The content keeps no model, responsible CPF or place: the writer leaves them blank or zero.
    expect(written[3]).toBe(v003[3]);
    expect(written[4]).toBe(v003[4]);
    expect(written[6]).toBe(v003[6]);
    expect(written[7]).toBe(v003[7]);
    expect(written.at(-1)).toBe('');
    expect(parseAfd(latin1Bytes(written.join('\r\n')), context('rep_c'))).toEqual(parsed);
  });
});

describe('reading version 004 of Portaria 671', () => {
  it('reads a program\'s mark with its recording time, collector and hash, and keeps a wrong CRC as a warning of a REP-A file', () => {
    const parsed = parseAfd(file(v004), context('rep_a'));
    expect(parsed).toMatchObject({
      ok: true,
      warnings: [{ line: 2, code: 'crc_mismatch', severity: 'warning' }],
      content: {
        version: '004',
        recorderNumber: '46219000001234',
        records: [
          { sequence: 10, kind: 'punch', at: at('2026-11-03T10:00:00Z'), worker: { scheme: 'cpf', value: CPF_BENTO }, recordedAt: null },
          { sequence: 11, kind: 'punch', at: at('2026-11-03T18:20:00Z'), recordedAt: at('2026-11-03T18:20:05Z'), collector: 'web', online: false, hash: 'ab'.repeat(32) },
        ],
      },
    });
  });

  it('does not check the CRC of a conventional clock', () => {
    expect(parseAfd(file(v004), context('rep_c'))).toMatchObject({ ok: true, warnings: [] });
  });
});

describe('reading the layout of Portaria 1510', () => {
  const parsed = parseAfd(file(v1510), context('rep_c'));

  it('reads local times in the Recorder\'s zone, the PIS, and a CPF written after a 9', () => {
    expect(parsed).toMatchObject({
      ok: true,
      warnings: [],
      content: {
        version: '1510',
        recorderNumber: '12345678901234',
        from: '2026-11-02',
        to: '2026-11-06',
        generatedAt: at('2026-11-07T11:00:00Z'),
        records: [
          { sequence: 1, kind: 'punch', at: at('2026-11-03T10:01:00Z'), worker: { scheme: 'pis', value: PIS_CAIO } },
          { sequence: 2, kind: 'punch', at: at('2026-11-03T18:22:00Z'), worker: { scheme: 'cpf', value: CPF_ANA } },
          { sequence: 3, kind: 'worker_enrolment', operation: 'include', worker: { scheme: 'pis', value: PIS_CAIO } },
        ],
      },
    });
  });

  it('writes the marks back as the clock did', () => {
    if (!parsed.ok) throw new Error('not parsed');
    const written = latin1Text(serialiseAfd(parsed.content, context('rep_c'))).split('\r\n');
    expect(written.slice(1, 3)).toEqual(v1510.slice(1, 3));
    expect(written[4]).toBe(v1510[4]);
    expect(parseAfd(latin1Bytes(written.join('\r\n')), context('rep_c'))).toEqual(parsed);
  });
});

describe('what refuses a file, and what is only kept as a warning', () => {
  const codes = (lines: readonly string[]) => {
    const parsed = parseAfd(file(lines), context('rep_c'));
    return parsed.ok ? parsed.warnings.map(item => `${item.line}:${item.code}:${item.severity}`) : parsed.problems.map(item => `${item.line}:${item.code}:${item.severity}`);
  };

  it('refuses an empty file, a file without a header and a header of no known version', () => {
    expect(parseAfd(new Uint8Array(), context('rep_c'))).toEqual({ ok: false, problems: [{ line: 0, code: 'empty_file', severity: 'error' }] });
    expect(codes(v003.slice(1))).toEqual(['1:missing_header:error']);
    expect(codes([`${v003[0]!.slice(0, 250)}999${v003[0]!.slice(253)}`, ...v003.slice(1)])).toEqual(['1:unknown_layout:error']);
  });

  it('refuses a record of the wrong length, of an unknown type, with an impossible date, a repeated number or a bad identifier', () => {
    expect(codes([v003[0]!, v003[3]!.slice(0, 49), ...v003.slice(4)])).toContain('2:bad_length:error');
    expect(codes([v003[0]!, `${n(9, 9)}8${'0'.repeat(40)}`, ...v003.slice(4)])).toContain('2:unknown_record_type:error');
    expect(codes([v003[0]!, crc(`${n(3, 9)}3` + `2026-02-30T06:01:00-0400${n(CPF_ANA, 12)}`), ...v003.slice(4)])).toContain('2:bad_date:error');
    expect(codes([v003[0]!, v003[3]!, v003[3]!, v003[7]!])).toContain('3:duplicate_sequence:error');
    expect(codes([v003[0]!, crc(`${n(3, 9)}3` + `2026-11-03T06:01:00-0400${'A'.repeat(12)}`), v003[7]!])).toContain('2:bad_worker_identifier:error');
  });

  it('keeps an unordered number, a mark outside the header\'s range, wrong trailer counts and a missing trailer as warnings', () => {
    expect(codes([v003[0]!, v003[4]!, v003[3]!, v003[7]!])).toEqual(['3:sequence_order:warning', '4:trailer_counts:warning']);
    expect(codes([v003[0]!, crc(`${n(3, 9)}3` + `2026-11-09T06:01:00-0400${n(CPF_ANA, 12)}`)])).toEqual(['2:outside_range:warning', '2:missing_trailer:warning']);
  });
});

describe('the port', () => {
  const port = brRecorder.implementation;

  it('names the AFD and its versions, newest first', () => {
    expect(port.fileLayouts(LocalDate.parse('2026-11-14'))).toEqual([{ code: 'afd', labelKey: 'huvela.pack.br.timeclock.layouts.afd', versions: ['004', '003', '1510'] }]);
  });

  it('takes the employer of a file as the Legal Entity when the CNPJ root is the same', () => {
    expect(port.sameEmployer(CNPJ, cnpjOf(fictionalCnpjRoot('afd-golden'), 1))).toBe(true);
    expect(port.sameEmployer(CNPJ, cnpjOf(fictionalCnpjRoot('another-employer'), 1))).toBe(false);
    expect(port.sameEmployer('', '')).toBe(false);
  });

  it('parses and writes through the port', () => {
    const parsed = port.parseFile(file(v003), context('rep_c'));
    if (!parsed.ok) throw new Error('not parsed');
    const content: RecorderFileContent = parsed.content;
    expect(port.parseFile(port.serialiseFile(content, context('rep_c')), context('rep_c'))).toEqual(parsed);
  });
});
