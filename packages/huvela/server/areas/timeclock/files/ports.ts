/**
 * What operation group `files` of the `timeclock` area shares with the Country Packs: the
 * pack-neutral content of a raw file an external Recorder produces, which the pack's
 * `timeclock.recorder` port parses and serialises per layout version (`recorders/ports.ts`).
 * Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * The core never reads a layout: it receives records with instants, foreign sequence numbers and
 * the worker identifier as written, and journals them. The bytes of every imported file are kept
 * as received, so a file is re-exported byte for byte.
 */
import type { Instant, LocalDate, TimeZone } from '../../../kernel/time';

/** A layout a pack reads, with the versions of it that it knows (Brazil: the AFD of Portaria 1510 and of Portaria 671). */
export interface RecorderFileLayout {
  readonly code: string;
  /** Copy key of the layout's name. */
  readonly labelKey: string;
  readonly versions: readonly string[];
}

/** The worker identifier as a file wrote it: a pack scheme code (`cpf`, `pis`) and the value without punctuation. */
export interface WorkerIdentifier {
  readonly scheme: string;
  readonly value: string;
}

/** Where the mark was taken, when the file says (a program's collector); `null` for a clock. */
export type FileCollector = 'mobile' | 'web' | 'desktop' | 'device' | 'other';

interface RecordBase {
  /** The line of the file, from 1. */
  readonly line: number;
  /** The Recorder's own sequence number (NSR in Brazil), kept as received. */
  readonly sequence: number;
  /** When the record happened, as the file says (for a clock adjustment: the time set). */
  readonly at: Instant;
}

/** A worker's mark. */
export interface FilePunch extends RecordBase {
  readonly kind: 'punch';
  readonly worker: WorkerIdentifier;
  /** When the program recorded it, for a program's record; `null` for a clock. */
  readonly recordedAt: Instant | null;
  readonly collector: FileCollector | null;
  /** `null` when the layout does not say. */
  readonly online: boolean | null;
  /** The record's own hash, when the layout carries one. */
  readonly hash: string | null;
}

/** The employer's identification was written or changed on the Recorder. */
export interface FileEmployerChange extends RecordBase {
  readonly kind: 'employer_change';
}

/** The Recorder's clock was set: `before` is the time it showed, `at` the time it was set to. */
export interface FileClockAdjustment extends RecordBase {
  readonly kind: 'clock_adjustment';
  readonly before: Instant;
}

/** A worker was included, changed or excluded on the Recorder. */
export interface FileWorkerEnrolment extends RecordBase {
  readonly kind: 'worker_enrolment';
  readonly operation: 'include' | 'change' | 'exclude';
  readonly worker: WorkerIdentifier;
}

/** A sensitive event of the Recorder, with the layout's event code. */
export interface FileSensitiveEvent extends RecordBase {
  readonly kind: 'sensitive_event';
  readonly event: string;
}

/** One record of a raw file, in the core's terms. */
export type RecorderFileRecord = FilePunch | FileEmployerChange | FileClockAdjustment | FileWorkerEnrolment | FileSensitiveEvent;

/** A whole file: its header and records, in file order. */
export interface RecorderFileContent {
  readonly layout: string;
  readonly version: string;
  readonly employer: { readonly taxId: string; readonly name: string };
  /** The number that identifies the Recorder in the file (a clock's serial, an agreement's registration). */
  readonly recorderNumber: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly generatedAt: Instant | null;
  readonly records: readonly RecorderFileRecord[];
}

/** A problem found in a file: an `error` refuses the file, a `warning` is kept with it. */
export interface RecorderFileProblem {
  /** The line of the file, from 1; `0` for the file as a whole. */
  readonly line: number;
  readonly code: string;
  readonly severity: 'error' | 'warning';
}

export type ParsedRecorderFile
  = | { readonly ok: true; readonly content: RecorderFileContent; readonly warnings: readonly RecorderFileProblem[] }
    | { readonly ok: false; readonly problems: readonly RecorderFileProblem[] };

/** What the pack needs to read or write a file of one Recorder. */
export interface RecorderFileContext {
  /** The Recorder's Recorder Classification (`rep_c`), which decides the checks of some layouts. */
  readonly classification: string | null;
  /** The zone of the Recorder's place, for a layout that writes local times without an offset. */
  readonly zone: TimeZone;
}
