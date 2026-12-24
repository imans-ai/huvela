/**
 * The Punch Receipt: a view rendered from the journal row, shown at once after the punch and listed
 * on the worker's page for at least the last 48 hours. Under a `managerial` Recorder (every
 * built-in Recorder in Brazil while no registration is complete) it is a "punch confirmation" that
 * says it is not a statutory receipt; it is `draft` whenever the Recorder's claim is not formal.
 * The HTML file the worker can keep is rendered on the client from this view.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { type RecorderRow, type RecorderView, recorderView } from '../recorders/recorders';
import type { PunchAnnotation } from './domain/annotations';
import type { Collector, Direction, Transport } from './schema';
import type { JournalRow } from './append';

export interface ReceiptView {
  readonly journalId: Id;
  readonly relationshipId: Id | null;
  readonly recorder: Pick<RecorderView, 'id' | 'name' | 'kind' | 'classification' | 'legalEntityName'>;
  readonly sequence: number;
  readonly hash: string;
  readonly prevHash: string;
  readonly punchedAt: Instant;
  readonly recordedAt: Instant;
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timeZone: TimeZone;
  readonly offsetSeconds: number;
  readonly collector: Collector | null;
  readonly transport: Transport | null;
  readonly online: boolean;
  readonly declaredDirection: Direction | null;
  readonly annotations: readonly PunchAnnotation[];
  /** Whether Capture Evidence was kept for this punch (never its content). */
  readonly hasEvidence: boolean;
  readonly worker: { readonly displayName: string | null; readonly registrationNumber: string | null };
  readonly employer: { readonly name: string; readonly taxId: string };
  /** `true` unless the Recorder's claim is formal: every receipt of a managerial Recorder is a draft confirmation. */
  readonly draft: boolean;
}

/** The receipts of journal rows (punches only), with their Recorders' labels and the worker's name. */
export async function receiptsOf(ctx: OperationContext, input: {
  rows: readonly Pick<JournalRow, 'id' | 'recorderId' | 'relationshipId' | 'personId' | 'sequence' | 'hash' | 'prevHash' | 'recordedAt' | 'punchedAt' | 'localDate' | 'localTime' | 'timeZone' | 'offsetSeconds' | 'collector' | 'transport' | 'online' | 'declaredDirection' | 'annotations' | 'evidenceCommitment' | 'workerValue' | 'workerScheme' | 'legalEntityId'>[];
  recorders: ReadonlyMap<Id, RecorderRow>;
}): Promise<ReceiptView[]> {
  const personIds = [...new Set(input.rows.map(row => row.personId).filter((id): id is Id => id !== null))];
  const names = personIds.length === 0 ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds, purpose: 'formal' });
  const recorderViews = new Map<Id, RecorderView>();
  const employers = new Map<Id, { name: string; taxId: string }>();
  const views: ReceiptView[] = [];
  for (const row of input.rows) {
    if (row.punchedAt === null || row.localDate === null || row.localTime === null || row.timeZone === null) continue;
    let recorder = recorderViews.get(row.recorderId);
    if (!recorder) {
      const recorderRow = input.recorders.get(row.recorderId);
      if (!recorderRow) continue;
      recorder = await recorderView(ctx, recorderRow, row.localDate);
      recorderViews.set(row.recorderId, recorder);
    }
    let employer = employers.get(row.legalEntityId);
    if (!employer) {
      const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
      employer = { name: entity.legalName, taxId: entity.taxIdFormatted };
      employers.set(row.legalEntityId, employer);
    }
    views.push({
      journalId: row.id,
      relationshipId: row.relationshipId,
      recorder: { id: recorder.id, name: recorder.name, kind: recorder.kind, classification: recorder.classification, legalEntityName: recorder.legalEntityName },
      sequence: row.sequence,
      hash: row.hash,
      prevHash: row.prevHash,
      punchedAt: row.punchedAt,
      recordedAt: row.recordedAt,
      localDate: row.localDate,
      localTime: row.localTime,
      timeZone: row.timeZone,
      offsetSeconds: row.offsetSeconds ?? 0,
      collector: row.collector,
      transport: row.transport,
      online: row.online ?? true,
      declaredDirection: row.declaredDirection,
      annotations: row.annotations ?? [],
      hasEvidence: row.evidenceCommitment !== null,
      worker: {
        displayName: row.personId === null ? null : names.get(row.personId) ?? null,
        registrationNumber: row.workerScheme === 'registration_number' ? row.workerValue : null,
      },
      employer,
      draft: !(recorder.classification?.formal ?? false),
    });
  }
  return views;
}
