/**
 * Importing the raw files of external Recorders (ADR 0041): a plant clock's AFD becomes records of
 * the Recorder's own journal, in the Recorder's gapless sequence and both hash chains, keeping the
 * clock's numbers and the file's bytes as received.
 *
 * - `importRecorderFile(ctx, { recorderId, file })`: the upload. It reads the file through the
 *   pack (layout and version from the file itself; errors refuse it, warnings stay with it), checks
 *   that it is this employer's and this clock's, keeps the bytes in private storage, records the
 *   Source File and queues the job. The same bytes again for the same Recorder are a no-op that
 *   answers the first upload (`replayed`). Host Permission `huvela.timeclock.manage` (the route's).
 * - The job (`FILE_IMPORT_JOB`, `fileImportJob`) journals the file: every record whose foreign
 *   number the Recorder has not journalled yet, in the file's order (an overlapping export adds
 *   nothing twice), under the Recorder's row lock. A mark is attributed at once when the Recorder
 *   knows its worker identifier (an enrolment decided in the attribution inbox, from its date on,
 *   while the relationship is in force); otherwise it waits in the inbox with no relationship. A
 *   failure is recorded on the import, never retried.
 * - `sourceFiles(ctx, { recorderId })`, `sourceFileContent(ctx, { sourceFileId })`: the files of a
 *   Recorder with their import, and one file byte for byte (the re-export).
 */
import { createHash } from 'node:crypto';
import type { AppJobHandler } from '@imans/app-kit/server';
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError, loggable } from '../../../kernel/errors';
import {
  type CommandContext, type Context, type OperationContext, type Provision, afterCommit, contextForJob, defineCommand, defineQuery,
} from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { reportWrite } from '../../../kernel/periods';
import { getLegalEntity, timeZoneFor } from '../../../kernel/structure';
import { type Clock, Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { type JournalRow, appendRecord, sequenceState, suspendSequence } from '../journal/append';
import { DUPLICATE_WINDOW, type PunchAnnotation } from '../journal/domain/annotations';
import { punchRecorded, punchStream } from '../journal/events';
import { journalEntryKind } from '../journal/kinds';
import { legalPlace } from '../journal/punch';
import { type Collector, timeclockJournal } from '../journal/schema';
import { type RecorderPolicy, type RecorderRow, findRecorder, recorderPolicy } from '../recorders/recorders';
import { timeclockRecorder } from '../recorders/schema';
import { importCompleted } from './events';
import { sourceFileKind } from './kinds';
import type { RecorderFileContent, RecorderFileProblem, RecorderFileRecord } from './ports';
import {
  type FileImportFailure, type FileImportState, type FileWarning, timeclockFileImport, timeclockRecorderEnrolment, timeclockSourceFile,
} from './schema';

/** The background job that journals one Source File. */
export const FILE_IMPORT_JOB = 'huvela.timeclock.import-file';

/** The largest file accepted (a year of a large plant's clock fits). */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

const ERRORS = 'huvela.timeclock.files.errors';
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

type SourceFileRow = typeof timeclockSourceFile.$inferSelect;
type FileImportRow = typeof timeclockFileImport.$inferSelect;
type EnrolmentRow = typeof timeclockRecorderEnrolment.$inferSelect;

function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'unsupported', rule: string, field: string | null = null, params: Record<string, string | number> = {}, extra: object = {}): HuvelaError {
  const i18nKey = `${ERRORS}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `timeclock files: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }], ...extra } : { rule, ...extra },
  });
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const storageKeyOf = (recorderId: Id, fileId: Id) => `huvela/timeclock/source-files/${recorderId}/${fileId}`;
const actorOf = (ctx: OperationContext) => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);
/** A clock's serial or an agreement's registration, compared without punctuation or leading zeros. */
const numberKey = (value: string) => value.replace(/[^0-9A-Za-z]/g, '').replace(/^0+(?=.)/, '').toUpperCase();

// ---------------------------------------------------------------------------------------------
// Views

export interface FileImportView {
  readonly state: FileImportState;
  readonly journalled: number;
  readonly skipped: number;
  readonly unmatched: number;
  readonly firstJournalSequence: number | null;
  readonly lastJournalSequence: number | null;
  readonly failure: FileImportFailure | null;
  readonly endedAt: Instant | null;
}

export interface SourceFileView {
  readonly id: Id;
  readonly recorderId: Id;
  readonly fileName: string;
  readonly contentHash: string;
  readonly byteSize: number;
  readonly layout: { readonly code: string; readonly version: string; readonly labelKey: string | null };
  readonly recorderNumber: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly firstSequence: number | null;
  readonly lastSequence: number | null;
  readonly recordCount: number;
  readonly punchCount: number;
  readonly warnings: readonly FileWarning[];
  readonly receivedAt: Instant;
  readonly import: FileImportView;
}

function importView(row: FileImportRow): FileImportView {
  return {
    state: row.state,
    journalled: row.journalled,
    skipped: row.skipped,
    unmatched: row.unmatched,
    firstJournalSequence: row.firstJournalSequence,
    lastJournalSequence: row.lastJournalSequence,
    failure: row.failure,
    endedAt: row.endedAt,
  };
}

function fileView(row: SourceFileRow, imported: FileImportRow, policy: RecorderPolicy, on: LocalDate): SourceFileView {
  const layout = policy.files?.fileLayouts(on).find(item => item.code === row.layout) ?? null;
  return {
    id: row.id,
    recorderId: row.recorderId,
    fileName: row.fileName,
    contentHash: row.contentHash,
    byteSize: row.byteSize,
    layout: { code: row.layout, version: row.layoutVersion, labelKey: layout?.labelKey ?? null },
    recorderNumber: row.recorderNumber,
    from: row.fileFrom,
    to: row.fileTo,
    firstSequence: row.firstSequence,
    lastSequence: row.lastSequence,
    recordCount: row.recordCount,
    punchCount: row.punchCount,
    warnings: row.warnings,
    receivedAt: row.receivedAt,
    import: importView(imported),
  };
}

async function importOf(ctx: OperationContext, sourceFileId: Id, lock = false): Promise<FileImportRow | null> {
  const query = ctx.tx.select().from(timeclockFileImport)
    .where(and(eq(timeclockFileImport.organizationId, ctx.organization.id), eq(timeclockFileImport.sourceFileId, sourceFileId)));
  const [row] = lock ? await query.for('update') : await query;
  return row ?? null;
}

async function findSourceFile(ctx: OperationContext, id: Id): Promise<SourceFileRow> {
  const [row] = await ctx.tx.select().from(timeclockSourceFile)
    .where(and(eq(timeclockSourceFile.organizationId, ctx.organization.id), eq(timeclockSourceFile.id, id)));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'timeclock_source_file' }, message: 'timeclock: no such source file' });
  return row;
}

async function viewOf(ctx: OperationContext, row: SourceFileRow): Promise<SourceFileView> {
  const on = today(ctx.clock, TimeZone.utc);
  const imported = await importOf(ctx, row.id);
  if (!imported) throw new TypeError('timeclock: a source file without its import');
  return fileView(row, imported, await recorderPolicy(ctx, { legalEntityId: row.legalEntityId, on }), on);
}

/** The zone of a Recorder's place: its Establishment's, else its Legal Entity's. */
export async function recorderZone(ctx: OperationContext, recorder: RecorderRow, on: LocalDate): Promise<TimeZone> {
  return (await timeZoneFor(ctx, { legalEntityId: recorder.legalEntityId, establishmentId: recorder.establishmentId, on })).zone;
}

// ---------------------------------------------------------------------------------------------
// The upload

export interface ImportRecorderFileInput {
  readonly recorderId: Id;
  readonly file: { readonly name: string; readonly content: string };
}

export interface ImportReceipt {
  readonly sourceFile: SourceFileView;
  /** `true` when these bytes had already been received for this Recorder: nothing new was done. */
  readonly replayed: boolean;
}

function bytesOf(content: unknown): Uint8Array {
  const compact = typeof content === 'string' ? content.replace(/\s+/g, '') : '';
  if (compact.length === 0) throw refuse('invalid_input', 'file_empty', 'file');
  if (compact.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw refuse('invalid_input', 'file_too_large', 'file', { megabytes: MAX_FILE_BYTES / (1024 * 1024) });
  if (!BASE64.test(compact)) throw refuse('invalid_input', 'file_unreadable', 'file');
  return new Uint8Array(Buffer.from(compact, 'base64'));
}

/** The first problems of a refused file, for the form to list (lines and codes only, never content). */
const problemsOf = (problems: readonly RecorderFileProblem[]) => problems.filter(item => item.severity === 'error').slice(0, 20).map(({ line, code }) => ({ line, code }));

function sequencesOf(content: RecorderFileContent): { first: number | null; last: number | null } {
  const numbers = content.records.map(record => record.sequence);
  return numbers.length === 0 ? { first: null, last: null } : { first: Math.min(...numbers), last: Math.max(...numbers) };
}

/** Receives a raw file of an external Recorder and queues its import. */
export const importRecorderFile = defineCommand('timeclock.importRecorderFile', async (ctx, input: ImportRecorderFileInput): Promise<ImportReceipt> => {
  const recorder = await findRecorder(ctx, input.recorderId);
  if (recorder.kind === 'builtin') throw refuse('domain_rule_violated', 'builtin_recorder', 'recorderId');
  if (recorder.state === 'closed') throw refuse('domain_rule_violated', 'recorder_closed', 'recorderId');
  const name = typeof input.file?.name === 'string' ? input.file.name.trim() : '';
  if (name === '' || name.length > 200) throw refuse('invalid_input', 'file_name_required', 'file');
  const bytes = bytesOf(input.file.content);
  const hash = sha256(bytes);

  const earlier = await sourceFileByHash(ctx, recorder.id, hash);
  if (earlier) return replay(ctx, earlier);

  const on = today(ctx.clock, TimeZone.utc);
  const policy = await recorderPolicy(ctx, { legalEntityId: recorder.legalEntityId, on });
  if (policy.files === null) throw refuse('unsupported', 'files_unsupported');
  const parsed = policy.files.parseFile(bytes, { classification: recorder.classification, zone: await recorderZone(ctx, recorder, on) });
  if (!parsed.ok) {
    const problems = problemsOf(parsed.problems);
    throw refuse('invalid_input', 'file_refused', 'file', { count: problems.length, line: problems[0]?.line ?? 0 }, { problems });
  }
  const content = parsed.content;
  const entity = await getLegalEntity(ctx, { id: recorder.legalEntityId });
  if (!policy.files.sameEmployer(content.employer.taxId, entity.taxId)) throw refuse('domain_rule_violated', 'employer_mismatch', 'file');
  const expected = recorder.backing?.reference ?? recorder.externalIdentity?.serial ?? null;
  if (expected !== null && content.recorderNumber !== null && numberKey(expected) !== numberKey(content.recorderNumber)) {
    throw refuse('domain_rule_violated', 'recorder_mismatch', 'file', { number: content.recorderNumber });
  }

  const id = newId();
  const storageKey = storageKeyOf(recorder.id, id);
  const sequences = sequencesOf(content);
  const [created] = await ctx.tx.insert(timeclockSourceFile).values({
    id,
    organizationId: ctx.organization.id,
    recorderId: recorder.id,
    legalEntityId: recorder.legalEntityId,
    establishmentId: recorder.establishmentId,
    fileName: name,
    storageKey,
    contentHash: hash,
    byteSize: bytes.length,
    layout: content.layout,
    layoutVersion: content.version,
    recorderNumber: content.recorderNumber,
    fileFrom: content.from,
    fileTo: content.to,
    firstSequence: sequences.first,
    lastSequence: sequences.last,
    recordCount: content.records.length,
    punchCount: content.records.filter(record => record.kind === 'punch').length,
    warnings: parsed.warnings.slice(0, 50).map(({ line, code }) => ({ line, code })),
    receivedAt: ctx.clock.now(),
    receivedBy: actorOf(ctx),
  }).onConflictDoNothing().returning();
  if (!created) {
    const raced = await sourceFileByHash(ctx, recorder.id, hash);
    if (raced) return replay(ctx, raced);
    throw new TypeError('timeclock: the source file was neither stored nor found');
  }
  const [queued] = await ctx.tx.insert(timeclockFileImport).values({
    organizationId: ctx.organization.id,
    sourceFileId: created.id,
    recorderId: recorder.id,
    state: 'queued',
  }).returning();
  await ctx.storage.put({ key: storageKey, contentType: 'text/plain', body: bytes });
  await recordAuditEvent(ctx, {
    action: 'timeclock.file.received',
    subject: { kind: sourceFileKind, id: created.id, legalEntityId: recorder.legalEntityId },
    changes: [
      { table: timeclockSourceFile, id: created.id, fields: [timeclockSourceFile.contentHash, timeclockSourceFile.layoutVersion, timeclockSourceFile.recordCount] },
      { table: timeclockFileImport, id: queued!.id, fields: [{ column: timeclockFileImport.state, from: null, to: 'queued' }] },
    ],
  });
  enqueue(ctx, created.id);
  return { sourceFile: fileView(created, queued!, policy, on), replayed: false };
});

async function sourceFileByHash(ctx: OperationContext, recorderId: Id, hash: string): Promise<SourceFileRow | null> {
  const [row] = await ctx.tx.select().from(timeclockSourceFile).where(and(
    eq(timeclockSourceFile.organizationId, ctx.organization.id),
    eq(timeclockSourceFile.recorderId, recorderId),
    eq(timeclockSourceFile.contentHash, hash),
  ));
  return row ?? null;
}

/** The same bytes again: nothing is stored or journalled; the first upload is the answer. */
async function replay(ctx: CommandContext, row: SourceFileRow): Promise<ImportReceipt> {
  await recordAuditEvent(ctx, {
    action: 'timeclock.file.resubmitted',
    subject: { kind: sourceFileKind, id: row.id, legalEntityId: row.legalEntityId },
  });
  return { sourceFile: await viewOf(ctx, row), replayed: true };
}

function enqueue(ctx: CommandContext, sourceFileId: Id): void {
  afterCommit(ctx, async () => {
    try {
      await ctx.jobs.enqueue(FILE_IMPORT_JOB, { sourceFileId }, { idempotencyKey: `timeclock-file:${sourceFileId}` });
    }
    catch (error) {
      console.warn(`[huvela] could not enqueue ${FILE_IMPORT_JOB} for source file ${sourceFileId}`, loggable(error));
    }
  });
}

// ---------------------------------------------------------------------------------------------
// The job

/** The enrolment a worker identifier on a Recorder means on a date: of the enrolments in the order they were decided, the last one that starts on or before it. */
export function matchEnrolment(enrolments: readonly EnrolmentRow[], worker: { scheme: string; value: string }, date: LocalDate): EnrolmentRow | null {
  let best: EnrolmentRow | null = null;
  for (const item of enrolments) {
    if (item.workerScheme === worker.scheme && item.workerValue === worker.value && item.fromDate <= date) best = item;
  }
  return best;
}

const inForce = (facts: EmploymentFacts, date: LocalDate) => facts.start <= date && (facts.end === null || facts.end >= date);

class NotQueued extends Error {}

/**
 * Journals a queued Source File: every record whose foreign number the Recorder has not journalled
 * yet, under the Recorder's row lock, then marks the import `imported`. Run by the job.
 */
export const journalSourceFile = defineCommand('timeclock.journalSourceFile', async (ctx, input: { sourceFileId: Id }): Promise<FileImportView> => {
  const imported = await importOf(ctx, input.sourceFileId, true);
  if (!imported || imported.state !== 'queued') throw new NotQueued();
  const file = await findSourceFile(ctx, input.sourceFileId);
  // One import of a Recorder at a time: the foreign numbers are checked and journalled under its lock.
  const [recorder] = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, file.recorderId)))
    .for('update');
  if (!recorder) throw new HuvelaError('not_found', { params: { subject: 'timeclock_recorder' }, message: 'timeclock: no such Recorder' });

  const stored = await ctx.storage.read(file.storageKey);
  if (!stored) throw refuse('domain_rule_violated', 'file_missing');
  const bytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
  const on = today(ctx.clock, TimeZone.utc);
  const policy = await recorderPolicy(ctx, { legalEntityId: recorder.legalEntityId, on });
  const zone = await recorderZone(ctx, recorder, on);
  const parsed = policy.files?.parseFile(bytes, { classification: recorder.classification, zone });
  if (!parsed?.ok) throw refuse('domain_rule_violated', 'file_unreadable');

  const records = [...parsed.content.records].sort((a, b) => a.sequence - b.sequence);
  const known = await journalledSequences(ctx, recorder.id, records);
  const enrolments = await ctx.tx.select().from(timeclockRecorderEnrolment)
    .where(and(eq(timeclockRecorderEnrolment.organizationId, ctx.organization.id), eq(timeclockRecorderEnrolment.recorderId, recorder.id)))
    .orderBy(asc(timeclockRecorderEnrolment.decidedAt), asc(timeclockRecorderEnrolment.createdAt));
  const facts = new Map<Id, EmploymentFacts | null>();
  const lastMark = new Map<string, Instant>();
  const collector: Collector = recorder.kind === 'external_device' ? 'device' : 'other';
  let journalled = 0;
  let skipped = 0;
  let unmatched = 0;
  let first: number | null = null;
  let last: number | null = null;
  for (const record of records) {
    if (known.has(record.sequence)) {
      skipped += 1;
      continue;
    }
    const row = record.kind === 'punch'
      ? await journalImportedPunch(ctx, { recorder, file, record, zone, collector, enrolments, facts, lastMark })
      : await appendRecord(ctx, { recorderId: recorder.id, kind: record.kind, recordedAt: ctx.clock.now(), payload: eventPayload(recorder, file, record) });
    if (record.kind === 'punch' && row.relationshipId === null) unmatched += 1;
    journalled += 1;
    first ??= row.sequence;
    last = row.sequence;
  }

  const [done] = await ctx.tx.update(timeclockFileImport).set({
    state: 'imported',
    journalled,
    skipped,
    unmatched,
    firstJournalSequence: first,
    lastJournalSequence: last,
    endedAt: ctx.clock.now(),
    version: sql`${timeclockFileImport.version} + 1`,
  }).where(and(eq(timeclockFileImport.organizationId, ctx.organization.id), eq(timeclockFileImport.id, imported.id))).returning();
  await publish(ctx, importCompleted, {
    subject: { kind: sourceFileKind, id: file.id },
    legalEntityId: file.legalEntityId,
    occurredAt: ctx.clock.now(),
    data: { sourceFileId: file.id, recorderId: recorder.id, fromSequence: first, toSequence: last },
  });
  await recordAuditEvent(ctx, {
    action: 'timeclock.file.imported',
    subject: { kind: sourceFileKind, id: file.id, legalEntityId: file.legalEntityId },
    changes: [{
      table: timeclockFileImport,
      id: imported.id,
      fields: [{ column: timeclockFileImport.state, from: 'queued', to: 'imported' }, timeclockFileImport.journalled, timeclockFileImport.unmatched],
    }],
  });
  return importView(done!);
});

/** The foreign numbers among a file's records that the Recorder has already journalled. */
async function journalledSequences(ctx: OperationContext, recorderId: Id, records: readonly RecorderFileRecord[]): Promise<Set<number>> {
  if (records.length === 0) return new Set();
  const rows = await ctx.tx.select({ sequence: timeclockJournal.foreignSequence }).from(timeclockJournal).where(and(
    eq(timeclockJournal.organizationId, ctx.organization.id),
    eq(timeclockJournal.recorderId, recorderId),
    isNotNull(timeclockJournal.foreignSequence),
    gte(timeclockJournal.foreignSequence, records[0]!.sequence),
    lte(timeclockJournal.foreignSequence, records.at(-1)!.sequence),
  ));
  return new Set(rows.map(row => row.sequence!));
}

function eventPayload(recorder: RecorderRow, file: SourceFileRow, record: Exclude<RecorderFileRecord, { kind: 'punch' }>) {
  const details: Record<string, string> = { occurredAt: record.at };
  if (record.kind === 'clock_adjustment') details.before = record.before;
  if (record.kind === 'worker_enrolment') details.operation = record.operation;
  if (record.kind === 'sensitive_event') details.event = record.event;
  return {
    legalEntityId: recorder.legalEntityId,
    transport: 'import' as const,
    workerScheme: record.kind === 'worker_enrolment' ? record.worker.scheme : null,
    workerValue: record.kind === 'worker_enrolment' ? record.worker.value : null,
    foreignSequence: record.sequence,
    sourceFileId: file.id,
    sourceLine: record.line,
    payload: details,
  };
}

async function journalImportedPunch(ctx: CommandContext, input: {
  recorder: RecorderRow;
  file: SourceFileRow;
  record: Extract<RecorderFileRecord, { kind: 'punch' }>;
  zone: TimeZone;
  collector: Collector;
  enrolments: readonly EnrolmentRow[];
  facts: Map<Id, EmploymentFacts | null>;
  lastMark: Map<string, Instant>;
}): Promise<JournalRow> {
  const { recorder, record } = input;
  const placeDate = Instant.inZone(record.at, input.zone).date;
  const enrolment = matchEnrolment(input.enrolments, record.worker, placeDate);
  let relationship: EmploymentFacts | null = null;
  if (enrolment) {
    if (!input.facts.has(enrolment.relationshipId)) input.facts.set(enrolment.relationshipId, await people(ctx).employment(ctx, { relationshipId: enrolment.relationshipId }));
    const found = input.facts.get(enrolment.relationshipId) ?? null;
    if (found !== null && found.legalEntityId === recorder.legalEntityId && inForce(found, placeDate)) relationship = found;
  }
  const zone = relationship === null
    ? input.zone
    : (await legalPlace(ctx, { relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId, at: record.at })).zone;
  const local = Instant.inZone(record.at, zone);
  const key = `${record.worker.scheme}:${record.worker.value}`;
  const previous = input.lastMark.get(key);
  const annotations: PunchAnnotation[] = previous !== undefined && Math.abs(Instant.durationBetween(previous, record.at).toSeconds()) < DUPLICATE_WINDOW.toSeconds()
    ? ['probable_duplicate']
    : [];
  input.lastMark.set(key, record.at);
  const foreign: Record<string, string> = {};
  if (record.recordedAt !== null) foreign.foreignRecordedAt = record.recordedAt;
  if (record.hash !== null) foreign.foreignHash = record.hash;
  const row = await appendRecord(ctx, {
    recorderId: recorder.id,
    kind: 'punch',
    recordedAt: ctx.clock.now(),
    payload: {
      punchedAt: record.at,
      timeZone: zone,
      offsetSeconds: local.offsetSeconds,
      localDate: local.date,
      localTime: local.time,
      collector: record.collector ?? input.collector,
      transport: 'import',
      online: record.online,
      identification: null,
      deviceId: null,
      idempotencyKey: null,
      declaredDirection: null,
      workerScheme: record.worker.scheme,
      workerValue: record.worker.value,
      personId: relationship?.personId ?? null,
      relationshipId: relationship?.relationshipId ?? null,
      legalEntityId: recorder.legalEntityId,
      annotations,
      evidenceCommitment: null,
      punchPolicyVersionId: null,
      foreignSequence: record.sequence,
      sourceFileId: input.file.id,
      sourceLine: record.line,
      payload: Object.keys(foreign).length === 0 ? null : foreign,
    },
  });
  if (relationship !== null) {
    await reportWrite(ctx, {
      stream: punchStream.name,
      subjectId: relationship.relationshipId,
      from: local.date,
      to: LocalDate.addDays(local.date, 1),
      cause: { kind: 'punch', id: row.id },
    });
  }
  await publish(ctx, punchRecorded, {
    subject: { kind: journalEntryKind, id: row.id },
    legalEntityId: recorder.legalEntityId,
    occurredAt: record.at,
    data: { journalId: row.id, recorderId: recorder.id, relationshipId: relationship?.relationshipId ?? null, localDate: local.date },
  });
  return row;
}

/** After a job's transaction rolled back: the failure, in a transaction of its own. */
export const recordImportFailure = defineCommand('timeclock.recordImportFailure', async (ctx, input: { sourceFileId: Id; failure: FileImportFailure }): Promise<void> => {
  const imported = await importOf(ctx, input.sourceFileId, true);
  if (!imported || imported.state !== 'queued') throw new NotQueued();
  if (input.failure.i18nKey === 'huvela.timeclock.journal.errors.recorder_suspended') {
    const sequence = await sequenceState(ctx, imported.recorderId);
    if (sequence.gap) await suspendSequence(ctx, sequence.recorder);
  }
  await ctx.tx.update(timeclockFileImport).set({
    state: 'failed',
    failure: input.failure,
    endedAt: ctx.clock.now(),
    version: sql`${timeclockFileImport.version} + 1`,
  }).where(and(eq(timeclockFileImport.organizationId, ctx.organization.id), eq(timeclockFileImport.id, imported.id)));
  const [file] = await ctx.tx.select({ legalEntityId: timeclockSourceFile.legalEntityId }).from(timeclockSourceFile)
    .where(and(eq(timeclockSourceFile.organizationId, ctx.organization.id), eq(timeclockSourceFile.id, input.sourceFileId)));
  await recordAuditEvent(ctx, {
    action: 'timeclock.file.import_failed',
    subject: { kind: sourceFileKind, id: input.sourceFileId, ...(file ? { legalEntityId: file.legalEntityId } : {}) },
    changes: [{ table: timeclockFileImport, id: imported.id, fields: [{ column: timeclockFileImport.state, from: 'queued', to: 'failed' }] }],
  });
});

function failureOf(error: unknown): FileImportFailure {
  if (HuvelaError.is(error)) return { code: error.code, i18nKey: error.i18nKey };
  return { code: 'unexpected', i18nKey: `${ERRORS}.import_failed` };
}

/** Runs the import of one Source File in a job context; a failure is recorded on the import, a file no longer queued is left alone. */
export async function runFileImport(ctx: Context, sourceFileId: Id): Promise<void> {
  try {
    await journalSourceFile(ctx, { sourceFileId });
  }
  catch (error) {
    if (error instanceof NotQueued) return;
    if (!HuvelaError.is(error)) console.error(`[huvela] import of source file ${sourceFileId} failed`, loggable(error));
    try {
      await recordImportFailure(ctx, { sourceFileId, failure: failureOf(error) });
    }
    catch (again) {
      if (!(again instanceof NotQueued)) throw again;
    }
  }
}

/** The job's handler; `clock` and `provide` are for tests and the demo (a job reads the system clock and the registered people port otherwise). */
export function fileImportJob(options: { clock?: Clock; provide?: readonly Provision[] } = {}): AppJobHandler {
  return async (job) => {
    const ctx = contextForJob(job, { name: FILE_IMPORT_JOB, ...(options.clock ? { clock: options.clock } : {}), ...(options.provide ? { provide: options.provide } : {}) });
    await runFileImport(ctx, Id.parse(String(job.payload.sourceFileId)));
  };
}

// ---------------------------------------------------------------------------------------------
// Reads

/** The files of a Recorder, newest first, with their import. Host Permission `huvela.timeclock.manage`; a file is the Recorder's, not a person's. */
export const sourceFiles = defineQuery('timeclock.sourceFiles', async (ctx, input: { recorderId: Id }): Promise<{ readonly items: readonly SourceFileView[] }> => {
  const recorder = await findRecorder(ctx, input.recorderId);
  const rows = await ctx.tx.select({ file: timeclockSourceFile, imported: timeclockFileImport }).from(timeclockSourceFile)
    .innerJoin(timeclockFileImport, and(eq(timeclockFileImport.organizationId, timeclockSourceFile.organizationId), eq(timeclockFileImport.sourceFileId, timeclockSourceFile.id)))
    .where(and(eq(timeclockSourceFile.organizationId, ctx.organization.id), eq(timeclockSourceFile.recorderId, recorder.id)))
    .orderBy(desc(timeclockSourceFile.receivedAt), desc(timeclockSourceFile.id));
  const on = today(ctx.clock, TimeZone.utc);
  const policy = await recorderPolicy(ctx, { legalEntityId: recorder.legalEntityId, on });
  return { items: rows.map(({ file, imported }) => fileView(file, imported, policy, on)) };
});

/** One file of a Recorder as it was received, byte for byte (base64), for the inspector or the employer's own archive. */
export const sourceFileContent = defineQuery('timeclock.sourceFileContent', async (ctx, input: { sourceFileId: Id }): Promise<{
  readonly fileName: string;
  readonly contentHash: string;
  readonly content: string;
}> => {
  const file = await findSourceFile(ctx, input.sourceFileId);
  const stored = await ctx.storage.read(file.storageKey);
  if (!stored) throw refuse('domain_rule_violated', 'file_missing');
  const bytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
  return { fileName: file.fileName, contentHash: file.contentHash, content: Buffer.from(bytes).toString('base64') };
});

/** The imports of a Recorder whose files cover a range of local dates, oldest first: what acquisition reads. */
export async function importedFilesOf(ctx: OperationContext, recorderIds: readonly Id[]): Promise<{ file: SourceFileRow; imported: FileImportRow }[]> {
  if (recorderIds.length === 0) return [];
  return ctx.tx.select({ file: timeclockSourceFile, imported: timeclockFileImport }).from(timeclockSourceFile)
    .innerJoin(timeclockFileImport, and(eq(timeclockFileImport.organizationId, timeclockSourceFile.organizationId), eq(timeclockFileImport.sourceFileId, timeclockSourceFile.id)))
    .where(and(eq(timeclockSourceFile.organizationId, ctx.organization.id), inArray(timeclockSourceFile.recorderId, [...new Set(recorderIds)])))
    .orderBy(asc(timeclockSourceFile.fileFrom), asc(timeclockSourceFile.receivedAt));
}
