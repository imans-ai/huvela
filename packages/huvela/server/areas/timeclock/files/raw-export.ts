/**
 * The raw marks export ("`timeclock` server entry point" `exportRawFile`): a Recorder's journal
 * over a range of local dates, in Huvela's own layout, labelled as not an AFD. Huvela does not
 * produce an AFD of its own marks; the files of an external Recorder are re-exported byte for byte
 * by `sourceFileContent`.
 *
 * Read through the access module with `huvela.timeclock.manage`, so the access log records who
 * exported whose marks; a mark of someone outside the reader's population is left out, and the
 * file says how many records it leaves out.
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { readJournalRange } from '../journal/range';
import { findRecorder } from '../recorders/recorders';
import { RAW_MARKS_LAYOUT, type RawMarksRow, rawMarksText } from './domain/raw-marks';

export interface RawFile {
  readonly fileName: string;
  readonly contentType: 'text/csv';
  readonly layout: typeof RAW_MARKS_LAYOUT;
  readonly content: string;
  readonly records: number;
  /** Marks of people outside the reader's population, left out of the file. */
  readonly withheld: number;
}

/** A Recorder's raw marks between two local dates (inclusive), as a CSV in Huvela's layout. */
export const exportRawFile = defineQuery('timeclock.exportRawFile', async (ctx, input: { recorderId: Id; from: LocalDate; to: LocalDate }): Promise<RawFile> => {
  const recorder = await findRecorder(ctx, input.recorderId);
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const range = await readJournalRange(ctx, recorder, { from, to });
  const lines: RawMarksRow[] = range.lines.map(row => ({
    sequence: row.sequence,
    kind: row.kind,
    recorded_at: row.recordedAt,
    punched_at: row.punchedAt,
    local_date: row.localDate,
    local_time: row.localTime,
    time_zone: row.timeZone,
    offset_seconds: row.offsetSeconds,
    collector: row.collector,
    transport: row.transport,
    online: row.online,
    worker_scheme: row.workerScheme,
    worker_value: row.workerValue,
    relationship_id: row.relationshipId,
    annotations: row.annotations,
    evidence_commitment: row.evidenceCommitment,
    prev_hash: row.prevHash,
    hash: row.hash,
  }));
  return {
    fileName: `raw-marks-${recorder.id}-${from}-${to}.csv`,
    contentType: 'text/csv',
    layout: RAW_MARKS_LAYOUT,
    content: rawMarksText({ recorderName: recorder.name, classificationCode: recorder.classification, from, to, withheld: range.withheld, rows: lines }),
    records: lines.length,
    withheld: range.withheld,
  };
});
