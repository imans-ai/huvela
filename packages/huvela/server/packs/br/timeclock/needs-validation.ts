/**
 * The `br` pack's needs-validation entries for the time recorder's raw files, part of the pack's
 * list (`./needs-validation.ts`). The AFD layouts need specialist validation; these are the
 * readings the parser encodes. Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

const POINT = 'The AFD layouts and their versions, read and kept as received.';

export const BR_TIMECLOCK_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.timeclock.aej-draft',
    point: 'AEJ registration scope, treatment-source codes, bank entries and signing.',
    reading: 'Exports one Establishment and Time Period in layout 002. Derives entry and exit from closed pairing; documents exclusions separately; only posted credits and debits are bank movements.',
    source: 'Portaria MTP 671/2021 arts. 82–88.',
    confirm: 'Establishment registration scope, field widths and formats, mark source and reason codes, treatment of payouts and the employer signature reading of art. 86 §2.',
  },
  {
    id: 'br.timeclock.afd-positions',
    point: POINT,
    reading: 'The AFD of Portaria 671 is read with the widths of its Anexo V for record types 1 to 7 and 9 (header 302 positions, type 3 50, type 7 137, trailer 64), the same for layout versions 003 and 004; the AFD of Portaria 1510 with the widths of its Anexo I (header 232, type 3 34, trailer 46).',
    source: 'The field order of the official layout "004" PDF of 2026-07-31; the widths of each field follow the published layouts as read by the parser\'s author.',
    confirm: 'Every field width of both layouts against the official PDFs in force, and whether version 004 changed any width or record type of version 003.',
  },
  {
    id: 'br.timeclock.afd-crc',
    point: POINT,
    reading: 'The CRC-16 of records 1 to 5 is checked as CRC-16/KERMIT (four upper-case hexadecimal digits) only for a REP-A, and a mismatch is a warning kept with the file, never a refusal; a REP-C file is not checked; files the pack writes carry CRC-16/KERMIT.',
    source: 'The official AFD layout ("CRC-16/KERMIT para REP-A e REP-P"); the variant a REP-C uses is set by the INMETRO requirements, which were not read.',
    confirm: 'The CRC variant and byte order of each recorder type, and whether a mismatch should refuse the file.',
  },
  {
    id: 'br.timeclock.afd-1510-cpf',
    point: POINT,
    reading: 'A 1510 file writes the worker\'s PIS in twelve positions; a value starting with 9 is read as that digit followed by the worker\'s CPF.',
    source: 'Manufacturers\' notes on clocks adapted after the end of the PIS (Portaria 671, art. 96 §2); no official text of the convention was read.',
    confirm: 'The convention clocks use for a worker without a PIS, including the variant that starts with 8 and carries part of the CPF.',
  },
];
