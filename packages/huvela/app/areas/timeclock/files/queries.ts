/**
 * The files group's composables: the raw marks export of a Recorder, the raw files of an external
 * Recorder and their import, acquisition completeness, and the attribution inbox. The response
 * types mirror the routes under `/api/huvela/ui/timeclock/`.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type Failure, describeFailure, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import { base64OfBytes, bytesOfBase64 } from './bytes';

export interface RawFile {
  readonly fileName: string;
  readonly contentType: 'text/csv';
  readonly layout: string;
  readonly content: string;
  readonly records: number;
  readonly withheld: number;
}

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** Fetches a Recorder's raw marks for a range of local dates and saves the file. */
export function useRawMarksExport() {
  const fetcher = useScreensFetch();
  const pending = ref(false);
  const failure = ref<Failure | null>(null);
  const last = ref<RawFile | null>(null);

  async function download(input: { recorderId: string; from: string; to: string }): Promise<RawFile | null> {
    pending.value = true;
    failure.value = null;
    try {
      const file = await fetcher(`/api/huvela/ui/timeclock/recorders/${input.recorderId}/raw-marks`, { query: { from: input.from, to: input.to } }) as RawFile;
      save(new Blob([file.content], { type: 'text/csv;charset=utf-8' }), file.fileName);
      last.value = file;
      return file;
    }
    catch (error) {
      failure.value = describeFailure(error);
      return null;
    }
    finally {
      pending.value = false;
    }
  }

  return { pending, failure, last, download };
}

// ---------------------------------------------------------------------------------------------
// Raw files of external Recorders

export type FileImportState = 'queued' | 'imported' | 'failed';

export interface SourceFileView {
  readonly id: string;
  readonly recorderId: string;
  readonly fileName: string;
  readonly contentHash: string;
  readonly byteSize: number;
  readonly layout: { readonly code: string; readonly version: string; readonly labelKey: string | null };
  readonly recorderNumber: string | null;
  readonly from: string;
  readonly to: string;
  readonly firstSequence: number | null;
  readonly lastSequence: number | null;
  readonly recordCount: number;
  readonly punchCount: number;
  readonly warnings: readonly { readonly line: number; readonly code: string }[];
  readonly receivedAt: string;
  readonly import: {
    readonly state: FileImportState;
    readonly journalled: number;
    readonly skipped: number;
    readonly unmatched: number;
    readonly firstJournalSequence: number | null;
    readonly lastJournalSequence: number | null;
    readonly failure: { readonly code: string; readonly i18nKey: string } | null;
    readonly endedAt: string | null;
  };
}

export interface ImportReceipt {
  readonly sourceFile: SourceFileView;
  readonly replayed: boolean;
}

/** The raw files of a Recorder with their import, newest first. */
export function useSourceFiles(recorderId: MaybeRefOrGetter<string>): HuvelaQuery<readonly SourceFileView[]> {
  return useHuvelaQuery<{ items: readonly SourceFileView[] }, readonly SourceFileView[]>(() => `/api/huvela/ui/timeclock/recorders/${toValue(recorderId)}/files`, {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

/** Sends a raw file of a Recorder as it is, base64; the server reads it and queues its import. */
export function useFileImport(recorderId: MaybeRefOrGetter<string>) {
  const command = useHuvelaCommand<{ file: { name: string; content: string } }, ImportReceipt>('POST', () => `/api/huvela/ui/timeclock/recorders/${toValue(recorderId)}/files`);
  async function upload(file: File): Promise<ImportReceipt | undefined> {
    const content = base64OfBytes(new Uint8Array(await file.arrayBuffer()));
    return command.run({ file: { name: file.name, content } });
  }
  return { command, upload };
}

/** Saves one raw file as it was received, byte for byte. */
export function useSourceFileDownload() {
  const fetcher = useScreensFetch();
  const failure = ref<Failure | null>(null);
  async function download(sourceFileId: string): Promise<void> {
    failure.value = null;
    try {
      const file = await fetcher(`/api/huvela/ui/timeclock/files/${sourceFileId}/content`) as { fileName: string; content: string };
      save(new Blob([new Uint8Array(bytesOfBase64(file.content))], { type: 'application/octet-stream' }), file.fileName);
    }
    catch (error) {
      failure.value = describeFailure(error);
    }
  }
  return { failure, download };
}

// ---------------------------------------------------------------------------------------------
// Acquisition

export type AcquisitionState = 'complete' | 'waiting' | 'gap' | 'not_due' | 'direct';

export interface AcquisitionDay {
  readonly date: string;
  readonly state: AcquisitionState;
  readonly marks: number;
  readonly unattributed: number;
}

export interface RecorderAcquisition {
  readonly recorder: { readonly id: string; readonly name: string; readonly kind: 'builtin' | 'external_device' | 'external_program'; readonly establishmentId: string | null; readonly classification: string | null };
  readonly coveredThrough: string | null;
  readonly lastImportAt: string | null;
  readonly pendingImports: number;
  readonly failedImports: number;
  readonly sequenceGaps: readonly { readonly after: number; readonly before: number; readonly missing: number; readonly from: string | null; readonly to: string | null }[];
  readonly days: readonly AcquisitionDay[];
  readonly complete: boolean;
}

export interface AcquisitionView {
  readonly from: string;
  readonly to: string;
  readonly recorders: readonly RecorderAcquisition[];
  readonly complete: boolean;
  readonly gaps: number;
}

/** Acquisition of one Recorder, or of the Recorders of an Establishment, over a range of days. */
export function useAcquisition(input: MaybeRefOrGetter<{ recorderId?: string; establishmentId?: string; from: string; to: string }>): HuvelaQuery<AcquisitionView> {
  return useHuvelaQuery<AcquisitionView>('/api/huvela/ui/timeclock/acquisition', {
    query: () => {
      const value = toValue(input);
      return {
        from: value.from,
        to: value.to,
        ...(value.recorderId ? { recorderId: value.recorderId } : {}),
        ...(value.establishmentId ? { establishmentId: value.establishmentId } : {}),
      };
    },
    isEmpty: view => view.recorders.length === 0,
  });
}

// ---------------------------------------------------------------------------------------------
// The attribution inbox

export interface AttributionInboxItem {
  readonly journalId: string;
  readonly recorder: { readonly id: string; readonly name: string; readonly legalEntityId: string; readonly establishmentId: string | null };
  readonly worker: { readonly scheme: string; readonly value: string };
  readonly marks: number;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly firstDate: string;
  readonly lastDate: string;
  readonly reason: 'unknown_identifier' | 'outside_enrolment';
}

export interface AttributionInbox {
  readonly items: readonly AttributionInboxItem[];
  readonly waiting: number;
}

export interface AttributionResult {
  readonly enrolment: { readonly id: string; readonly recorderId: string; readonly worker: { readonly scheme: string; readonly value: string }; readonly relationshipId: string; readonly fromDate: string };
  readonly attributed: number;
  readonly leftOut: number;
}

/** The imported marks waiting for an attribution, one entry per Recorder and worker identifier. */
export function useAttributionInbox(recorderId?: MaybeRefOrGetter<string | null>): HuvelaQuery<AttributionInbox> {
  return useHuvelaQuery<AttributionInbox>('/api/huvela/ui/timeclock/attribution', {
    query: () => {
      const value = recorderId === undefined ? null : toValue(recorderId);
      return value ? { recorderId: value } : {};
    },
    isEmpty: inbox => inbox.items.length === 0,
  });
}

/** Attributes the marks of an inbox entry to a relationship, with a reason. */
export function useAttributePunch(journalId: MaybeRefOrGetter<string>): HuvelaCommand<{ relationshipId: string; reason: string }, AttributionResult> {
  return useHuvelaCommand<{ relationshipId: string; reason: string }, AttributionResult>('POST', () => `/api/huvela/ui/timeclock/attribution/${toValue(journalId)}`);
}
