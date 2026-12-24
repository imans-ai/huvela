/**
 * Import Runs (ADR 0018): upload, mapping, validation into staged rows, preview, the atomic commit,
 * revert and disposal.
 *
 * - `startRun` reads every file through the parser seam, stores it privately through the Host's
 *   storage seam, proposes a mapping and schedules the disposal.
 * - `mapColumns` corrects the mapping; staged rows of an earlier validation are dropped.
 * - `validateRun` and `commitRun` queue background jobs (`huvela.import.validate`,
 *   `huvela.import.commit`); the jobs run `stageRun` and `applyRun`.
 * - `applyRun` plans every sheet again in dependency order and runs each row's command in the one
 *   transaction of the commit. A row whose plan changed since the preview, or whose command
 *   refuses, rolls the whole commit back; the failure, naming the row, is recorded afterwards in a
 *   transaction of its own, so a run is never left half applied.
 * - `revertRun` undoes the creations, newest first, each with the version the commit left: a record
 *   anything else has touched since refuses, and the revert rolls back.
 * - Disposal deletes the files and the staged rows thirty days after the run ends (or after the
 *   upload, for a run that never ended) and keeps the run with its counts.
 */
import { createHash } from 'node:crypto';
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, asc, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { type DataClass, readWithAccess } from '../access';
import { exemptFromAudit, recordAuditEvent } from '../audit';
import { HuvelaError, loggable } from '../errors';
import {
  type CommandContext, type Context, type ListPage, type OperationContext, afterCommit, defineCommand, defineQuery, matchesWords, pageOf, searchWords, withJobAuthority,
} from '../http';
import { Id, defineSubjectKind, newId } from '../ids';
import { Duration } from '../quantities';
import { type WorkHandler, defineWorkKind, schedule } from '../scheduler';
import { Instant, LocalDate, TimeZone } from '../time';
import { type CellValue, type RowIssue, readRow } from './domain/columns';
import { type ColumnMapping, cellsByColumn, guessSheet, mappingProblems, proposeMapping } from './domain/mapping';
import { duplicateKeys, keyOf, orderSheets, revertRefusal } from './domain/plan';
import { type ParsedFile, UPLOAD_LIMITS, parseUpload } from './domain/parser';
import { type HeaderSample, type ProblemCount, headerSamples, problemCounts } from './domain/samples';
import {
  type Counts, type CreatedRecord, type FileMapping, type FieldChangeText, type RecordRef, type RowAction, type RunCounts, type RunFailure,
  type RunFile, type RunMode, type RunState, importRow, importRun,
} from './schema';
import { type RowPlan, type RowSubject, type SheetContext, type SheetDefinition, type StagedRow, availableSheets, modesOf, sheetFor } from './sheets';

export const importRunKind = defineSubjectKind('import_run');
/** A staged row, the subject of the access log when a preview shows a sensitive column. */
export const importRowKind = defineSubjectKind('import_row');

/** The background jobs of the kernel. */
export const VALIDATE_JOB = 'huvela.import.validate';
export const COMMIT_JOB = 'huvela.import.commit';

/** Disposal of a run's files and staged rows. */
export const disposeRun = defineWorkKind('import.disposeRun', z.object({ runId: Id.schema }));

/** How long files and staged rows are kept after a run ends (Processing Registry: 30 days). */
export const RETENTION_DAYS = 30;
const RETENTION = Duration.hours(RETENTION_DAYS * 24);
/** A run still validating or committing when its disposal falls due is looked at again a day later. */
const IN_FLIGHT_DELAY = Duration.hours(24);
const INSERT_CHUNK = 500;
const MAX_PREVIEW = 200;

type RunRow = typeof importRun.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

export interface DisposalView {
  readonly due: Instant;
  readonly disposedAt: Instant | null;
  /** Due and not done: a stalled tick still shows it. */
  readonly overdue: boolean;
}

export interface RunSummary {
  readonly id: Id;
  readonly state: RunState;
  readonly mode: RunMode;
  readonly cutoverDate: LocalDate;
  readonly createdAt: Instant;
  readonly fileNames: readonly string[];
  readonly counts: Counts;
  readonly disposal: DisposalView;
  readonly version: number;
  /** Why a run failed, with the row that stopped it; null when it did not. */
  readonly failure: RunFailure | null;
  /**
   * A committed Opening State run (`initial_load`): the day the history it loaded is complete from
   * (the cutover unless another day was declared at the start); before it, stock and flow Metrics
   * of its Legal Entities are unavailable. `null` for any other run.
   */
  readonly historyCompleteSince: LocalDate | null;
}

export interface MappingProblem {
  readonly code: 'unknown_column' | 'mapped_twice' | 'required_unmapped' | 'no_sheet' | 'mode_not_accepted';
  readonly column: string | null;
}

export interface RunFileView {
  readonly name: string;
  readonly sizeBytes: number;
  readonly encoding: string;
  readonly rowCount: number;
  readonly header: readonly string[];
  readonly sheet: string | null;
  readonly columns: ColumnMapping;
  readonly problems: readonly MappingProblem[];
  /**
   * Up to three values of each header, in header order, for the mapping screen: read back from the
   * file while the run can be mapped, by `getRun` only (`null` otherwise, and in a command's
   * answer). A header the viewer may not see is withheld with its reason (`domain/samples.ts`).
   */
  readonly samples: readonly HeaderSample[] | null;
}

export interface RunView extends RunSummary {
  readonly startedBy: string;
  readonly committedBy: string | null;
  readonly endedAt: Instant | null;
  readonly files: readonly RunFileView[];
  readonly counts: RunCounts;
  readonly failure: RunFailure | null;
  readonly createdRecords: number;
  /** What the run's state allows now. */
  readonly can: { readonly map: boolean; readonly validate: boolean; readonly commit: boolean; readonly revert: boolean };
}

const ZERO: Counts = { rows: 0, create: 0, update: 0, unchanged: 0, errors: 0, warnings: 0 };
const EMPTY_COUNTS: RunCounts = { ...ZERO, sheets: {} };

const MAPPABLE: readonly RunState[] = ['draft', 'validated', 'failed'];

function disposalOf(ctx: Context, row: RunRow): DisposalView {
  return {
    due: row.disposalDue,
    disposedAt: row.disposedAt,
    overdue: row.disposedAt === null && Instant.compare(row.disposalDue, ctx.clock.now()) <= 0,
  };
}

const totals = (counts: Counts): Counts => ({
  rows: counts.rows,
  create: counts.create,
  update: counts.update,
  unchanged: counts.unchanged,
  errors: counts.errors,
  warnings: counts.warnings,
});

function summaryOf(ctx: Context, row: RunRow): RunSummary {
  return {
    id: row.id,
    state: row.state,
    mode: row.mode,
    cutoverDate: row.cutoverDate,
    createdAt: row.createdAt,
    fileNames: row.files.map(file => file.name),
    counts: totals(row.counts),
    disposal: disposalOf(ctx, row),
    version: row.version,
    failure: row.failure,
    historyCompleteSince: row.mode === 'initial_load' && row.state === 'committed' ? row.historyCompleteSince ?? row.cutoverDate : null,
  };
}

function problemsOf(mapping: FileMapping, sheets: readonly SheetDefinition[], mode: RunMode): MappingProblem[] {
  if (mapping.sheet === null) return [{ code: 'no_sheet', column: null }];
  const sheet = sheets.find(item => item.code === mapping.sheet);
  if (!sheet) return [{ code: 'no_sheet', column: null }];
  if (!modesOf(sheet).includes(mode)) return [{ code: 'mode_not_accepted', column: null }];
  return mappingProblems(mapping.columns, sheet.columns);
}

async function runView(ctx: OperationContext, row: RunRow): Promise<RunView> {
  const sheets = await availableSheets(ctx);
  const files = row.files.map((file, index) => {
    const mapping = row.mapping[index] ?? { sheet: null, columns: file.header.map(() => null) };
    return {
      name: file.name,
      sizeBytes: file.sizeBytes,
      encoding: file.encoding,
      rowCount: file.rowCount,
      header: file.header,
      sheet: mapping.sheet,
      columns: mapping.columns,
      problems: problemsOf(mapping, sheets, row.mode),
      samples: null,
    };
  });
  const disposed = row.disposedAt !== null;
  const mappable = !disposed && MAPPABLE.includes(row.state);
  const refusal = revertRefusal({
    state: row.state,
    updated: row.counts.update,
    createdSheets: [...new Set(row.createdRecords.map(record => record.sheet))],
    undoable: code => sheets.some(sheet => sheet.code === code && sheet.undo !== undefined),
  });
  return {
    ...summaryOf(ctx, row),
    counts: row.counts,
    startedBy: row.startedBy,
    committedBy: row.committedBy,
    endedAt: row.endedAt,
    files,
    failure: row.failure,
    createdRecords: row.createdRecords.length,
    can: {
      map: mappable,
      validate: mappable && files.every(file => file.problems.length === 0),
      commit: !disposed && row.state === 'validated' && row.counts.errors === 0 && row.counts.rows > 0,
      revert: refusal === null,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Errors

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, params: Record<string, string | number> = {}, details?: unknown): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.import.errors.${rule}`,
    params,
    message: `import: ${rule}`,
    details: details ?? { rule },
  });
}

const runNotFound = () => new HuvelaError('not_found', { params: { subject: 'import_run' }, message: 'import: no run' });

async function findRun(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RunRow> {
  const query = ctx.tx.select().from(importRun)
    .where(and(eq(importRun.organizationId, ctx.organization.id), eq(importRun.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw runNotFound();
  return row;
}

const subjectOf = (id: Id) => ({ kind: importRunKind, id });

function actorId(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
}

async function bump(ctx: CommandContext, row: RunRow, set: Partial<typeof importRun.$inferInsert>): Promise<RunRow> {
  const [updated] = await ctx.tx.update(importRun)
    .set({ ...set, version: sql`${importRun.version} + 1` })
    .where(eq(importRun.id, row.id))
    .returning();
  return updated!;
}

async function scheduleDisposal(ctx: CommandContext, runId: Id, due: Instant): Promise<void> {
  await schedule(ctx, disposeRun, { subject: subjectOf(runId), key: `run:${runId}`, due, payload: { runId } });
}

export const importJobAuthority = z.object({
  actorUserId: z.string().min(1),
  permissions: z.array(z.custom<PermissionCode>(value => typeof value === 'string' && /^[a-z][a-z0-9_.-]+$/.test(value))),
  version: z.number().int().positive(),
});
type JobAuthority = z.infer<typeof importJobAuthority>;

function requireSheetPermissions(ctx: Context, permissions: readonly PermissionCode[]) {
  for (const permission of permissions) if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

function authorityFor(ctx: CommandContext, sheets: readonly SheetDefinition[], version: number): JobAuthority | undefined {
  const permissions = [...new Set(sheets.flatMap(sheet => sheet.jobPermissions ?? []))];
  if (!permissions.length) return undefined;
  requireSheetPermissions(ctx, permissions);
  if (ctx.actor.kind !== 'user') throw new HuvelaError('no_permission');
  return { actorUserId: ctx.actor.userId, permissions, version };
}

function sheetActor(ctx: CommandContext, sheet: SheetDefinition, authority: JobAuthority | undefined): CommandContext {
  const permissions = sheet.jobPermissions ?? [];
  if (!permissions.length) return ctx;
  if (!authority || permissions.some(permission => !authority.permissions.includes(permission))) throw new HuvelaError('no_permission');
  return withJobAuthority(ctx, { actorUserId: authority.actorUserId, permissions });
}

function enqueue(ctx: CommandContext, job: string, runId: Id, authority?: JobAuthority): void {
  afterCommit(ctx, async () => {
    try {
      await ctx.jobs.enqueue(job, { runId, ...(authority ? { authority } : {}) });
    }
    catch (error) {
      console.warn(`[huvela] could not enqueue ${job} for import run ${runId}`, loggable(error));
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Starting a run

export interface UploadedFile {
  readonly name: string;
  /** The file's bytes, base64. */
  readonly content: string;
}

export interface StartRunInput {
  readonly files: readonly UploadedFile[];
  readonly mode: RunMode;
  readonly cutoverDate: LocalDate;
  /**
   * For an initial load: the day the history it brings is complete from, when history sheets reach
   * back before the cutover. The cutover when absent; never after it.
   */
  readonly historyCompleteSince?: LocalDate | null;
  /** The localised headers of each sheet's columns in the viewer's language, for the mapping. */
  readonly labels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** For deterministic demo data; otherwise a new id is made. */
  readonly id?: Id;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function decodeFile(file: UploadedFile): Uint8Array {
  const compact = file.content.replace(/\s+/g, '');
  if (compact.length > Math.ceil(UPLOAD_LIMITS.maxFileBytes / 3) * 4) throw refuse('invalid_input', 'file_too_large', { file: file.name });
  if (!BASE64.test(compact)) throw refuse('invalid_input', 'file_unreadable', { file: file.name, reason: 'encoding' });
  return new Uint8Array(Buffer.from(compact, 'base64'));
}

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const fileKeyOf = (runId: Id) => `huvela/import/${runId}`;
const objectKey = (fileKey: string, index: number) => `${fileKey}/${index}.csv`;

/**
 * Starts an Import Run from uploaded files (one sheet per file): reads each through the parser seam
 * within the upload limits, stores it privately, proposes which sheet and columns each file feeds,
 * and schedules the disposal thirty days on.
 */
export const startRun = defineCommand('import.startRun', async (ctx, input: StartRunInput): Promise<RunView> => {
  if (input.files.length === 0) throw refuse('invalid_input', 'no_files');
  if (input.files.length > UPLOAD_LIMITS.maxFiles) throw refuse('invalid_input', 'too_many_files', { max: UPLOAD_LIMITS.maxFiles });
  const historyCompleteSince = input.historyCompleteSince ?? null;
  if (historyCompleteSince !== null && input.mode !== 'initial_load') throw refuse('invalid_input', 'history_not_initial_load');
  if (historyCompleteSince !== null && LocalDate.compare(historyCompleteSince, input.cutoverDate) > 0) throw refuse('invalid_input', 'history_after_cutover', { cutover: input.cutoverDate });
  const available = await availableSheets(ctx);
  const sheets = available.filter(sheet => modesOf(sheet).includes(input.mode));
  const labels = input.labels ?? {};
  const decoded = input.files.map(file => ({ name: file.name.trim().slice(0, 200) || 'upload.csv', bytes: decodeFile(file) }));
  const files: RunFile[] = [];
  const mapping: FileMapping[] = [];
  let total = 0;
  for (const file of decoded) {
    const parsed = parseUpload(file.name, file.bytes);
    if ('failure' in parsed) {
      const params: Record<string, string | number> = { file: file.name, reason: parsed.failure };
      if (parsed.line !== null) params.line = parsed.line;
      throw refuse('invalid_input', parsed.failure === 'too_large' ? 'file_too_large' : 'file_unreadable', params);
    }
    const sheet = guessSheet(file.name, parsed.file.header, available, labels);
    const definition = available.find(item => item.code === sheet);
    if (definition?.inspectUpload) {
      requireSheetPermissions(ctx, definition.jobPermissions ?? []);
      if (!modesOf(definition).includes(input.mode)) throw refuse('invalid_input', 'mode_not_allowed', { sheet: definition.code });
      definition.inspectUpload(parsed.file);
    }
    total += parsed.file.rows.length;
    if (total > UPLOAD_LIMITS.maxRunRows) throw refuse('invalid_input', 'too_many_rows', { max: UPLOAD_LIMITS.maxRunRows });
    files.push({
      name: file.name,
      sizeBytes: file.bytes.byteLength,
      sha256: sha256(file.bytes),
      format: parsed.file.format,
      encoding: parsed.file.encoding,
      decimalComma: parsed.file.decimalComma,
      rowCount: parsed.file.rows.length,
      header: parsed.file.header,
    });
    const selected = definition?.inspectUpload ? definition.code : guessSheet(file.name, parsed.file.header, sheets, labels);
    const columns = sheets.find(item => item.code === selected)?.columns ?? [];
    mapping.push({ sheet: selected, columns: definition?.inspectUpload ? [...parsed.file.header] : selected ? proposeMapping(parsed.file.header, columns, labels[selected]) : parsed.file.header.map(() => null) });
  }
  const id = input.id ?? newId();
  const fileKey = fileKeyOf(id);
  const now = ctx.clock.now();
  const disposalDue = Instant.plus(now, RETENTION);
  const [row] = await ctx.tx.insert(importRun).values({
    id,
    organizationId: ctx.organization.id,
    state: 'draft',
    mode: input.mode,
    cutoverDate: input.cutoverDate,
    historyCompleteSince,
    fileKey,
    files,
    mapping,
    counts: EMPTY_COUNTS,
    hash: sha256(files.map(file => file.sha256).join('\n')),
    createdRecords: [],
    startedBy: actorId(ctx),
    disposalDue,
  }).returning();
  await scheduleDisposal(ctx, id, disposalDue);
  await recordAuditEvent(ctx, { action: 'import.run.started', subject: subjectOf(id) });
  for (const [index, file] of decoded.entries()) {
    await ctx.storage.put({ key: objectKey(fileKey, index), contentType: 'text/csv', body: file.bytes });
  }
  return runView(ctx, row!);
});

// ---------------------------------------------------------------------------------------------
// Mapping

export interface MapColumnsInput {
  readonly runId: Id;
  /** One entry per file, in upload order: the sheet it feeds and the column of each header. */
  readonly files: readonly { readonly sheet: string | null; readonly columns: readonly (string | null)[] }[];
}

function refuseIfDisposed(row: RunRow): void {
  if (row.disposedAt !== null) throw refuse('domain_rule_violated', 'run_disposed');
}

/**
 * Corrects which sheet each file feeds and which column each header feeds. Send the version last
 * read. Staged rows of an earlier validation are dropped; the run is validated again.
 */
export const mapColumns = defineCommand('import.mapColumns', async (ctx, input: MapColumnsInput): Promise<RunView> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  ctx.expectVersion(row.version);
  refuseIfDisposed(row);
  if (!MAPPABLE.includes(row.state)) throw refuse('domain_rule_violated', 'not_mappable', { state: row.state });
  if (input.files.length !== row.files.length) throw refuse('invalid_input', 'mapping_mismatch');
  const sheets = await availableSheets(ctx);
  const mapping: FileMapping[] = input.files.map((entry, index) => {
    const file = row.files[index]!;
    const prior = row.mapping[index];
    if (sheets.some(sheet => sheet.inspectUpload && (sheet.code === prior?.sheet || sheet.code === entry.sheet))) {
      if (entry.sheet !== prior?.sheet || entry.columns.some((column, position) => column !== prior?.columns[position])) {
        throw refuse('invalid_input', 'mapping_mismatch', { file: file.name });
      }
    }
    if (entry.columns.length !== file.header.length) throw refuse('invalid_input', 'mapping_mismatch', { file: file.name });
    if (entry.sheet === null) return { sheet: null, columns: entry.columns.map(() => null) };
    const sheet = sheets.find(item => item.code === entry.sheet);
    if (!sheet) throw refuse('invalid_input', 'unknown_sheet', { sheet: entry.sheet });
    const problem = mappingProblems(entry.columns, sheet.columns).find(item => item.code !== 'required_unmapped');
    if (problem) throw refuse('invalid_input', problem.code, { column: problem.column, file: file.name });
    return { sheet: sheet.code, columns: [...entry.columns] };
  });
  await ctx.tx.delete(importRow).where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.runId, row.id)));
  const updated = await bump(ctx, row, { mapping, state: 'draft', counts: EMPTY_COUNTS, failure: null });
  await recordAuditEvent(ctx, { action: 'import.run.mapped', subject: subjectOf(row.id) });
  return runView(ctx, updated);
});

// ---------------------------------------------------------------------------------------------
// Validation

/** The run's sheets in dependency order, or a refusal naming the cycle. */
function sheetOrder(row: RunRow, sheets: readonly SheetDefinition[]): SheetDefinition[] {
  const used = [...new Set(row.mapping.map(entry => entry.sheet).filter((code): code is string => code !== null))];
  const definitions = used.map((code) => {
    const sheet = sheets.find(item => item.code === code);
    if (!sheet) throw refuse('invalid_input', 'unknown_sheet', { sheet: code });
    return sheet;
  });
  const ordered = orderSheets(definitions);
  if ('cycle' in ordered) throw refuse('domain_rule_violated', 'sheet_cycle', { cycle: ordered.cycle.join(' → ') });
  return ordered.order.map(code => definitions.find(sheet => sheet.code === code)!);
}

/**
 * Validates the run in the background: every row staged with its issues and its planned action.
 * Refused while a file feeds no sheet or a required column is unmapped. Send the version last read.
 */
export const validateRun = defineCommand('import.validateRun', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  ctx.expectVersion(row.version);
  refuseIfDisposed(row);
  if (!MAPPABLE.includes(row.state)) throw refuse('domain_rule_violated', 'not_mappable', { state: row.state });
  const sheets = await availableSheets(ctx);
  row.files.forEach((file, index) => {
    const problems = problemsOf(row.mapping[index]!, sheets, row.mode);
    if (problems.length > 0) throw refuse('domain_rule_violated', 'mapping_incomplete', { file: file.name }, { problems });
  });
  const authority = authorityFor(ctx, sheetOrder(row, sheets), row.version + 1);
  const updated = await bump(ctx, row, { state: 'validating', failure: null });
  await recordAuditEvent(ctx, { action: 'import.run.validation_requested', subject: subjectOf(row.id) });
  enqueue(ctx, VALIDATE_JOB, row.id, authority);
  return runView(ctx, updated);
});

/** A run's files, read back from storage and parsed again. */
async function readFiles(ctx: OperationContext, row: RunRow): Promise<ParsedFile[]> {
  const out: ParsedFile[] = [];
  for (const [index, file] of row.files.entries()) {
    const stored = await ctx.storage.read(objectKey(row.fileKey, index));
    if (!stored) throw refuse('domain_rule_violated', 'file_missing', { file: file.name });
    const bytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
    const parsed = parseUpload(file.name, bytes);
    if ('failure' in parsed) throw refuse('invalid_input', 'file_unreadable', { file: file.name, reason: parsed.failure });
    out.push(parsed.file);
  }
  return out;
}

interface WorkingRow extends StagedRow {
  readonly fileIndex: number;
  readonly cells: Readonly<Record<string, string | null>>;
  readonly issues: RowIssue[];
}

const hasError = (issues: readonly RowIssue[]) => issues.some(issue => issue.severity === 'error');

function countsOf(rows: readonly { action: RowAction | null; issues: readonly RowIssue[] }[]): Counts {
  const counts: { -readonly [K in keyof Counts]: number } = { ...ZERO };
  for (const row of rows) {
    counts.rows += 1;
    if (hasError(row.issues)) counts.errors += 1;
    else if (row.issues.length > 0) counts.warnings += 1;
    if (row.action) counts[row.action] += 1;
  }
  return counts;
}

function sumCounts(parts: readonly Counts[]): Counts {
  return parts.reduce((sum, part) => ({
    rows: sum.rows + part.rows,
    create: sum.create + part.create,
    update: sum.update + part.update,
    unchanged: sum.unchanged + part.unchanged,
    errors: sum.errors + part.errors,
    warnings: sum.warnings + part.warnings,
  }), ZERO);
}

const asText = (value: CellValue): string | null => (value === null ? null : String(value));

/** The context a sheet's validation and plan get. */
function sheetContext(row: RunRow, fromRun: SheetContext['fromRun']): SheetContext {
  return { runId: row.id, mode: row.mode, cutoverDate: row.cutoverDate, origin: { importRunId: row.id }, fromRun };
}

function checkPlans(sheet: SheetDefinition, rows: readonly unknown[], plans: readonly RowPlan[]): void {
  if (plans.length !== rows.length) throw new TypeError(`Sheet ${sheet.code} planned ${plans.length} rows of ${rows.length}`);
}

/** The job's work: stages every row with its issues and planned action. */
export const stageRun = defineCommand('import.stageRun', async (ctx, input: { runId: Id; authority?: JobAuthority }): Promise<void> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  if (row.state !== 'validating' || row.disposedAt !== null || (input.authority && input.authority.version !== row.version)) {
    exemptFromAudit(ctx, { reason: 'import validation job with nothing to do' });
    return;
  }
  const sheets = sheetOrder(row, await availableSheets(ctx));
  const parsed = await readFiles(ctx, row);
  await ctx.tx.delete(importRow).where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.runId, row.id)));
  const pending = new Map<string, Map<string, RowSubject | undefined>>();
  const fromRun: SheetContext['fromRun'] = (code, key) => {
    const sheet = sheets.find(item => item.code === code);
    return sheet && pending.get(code)?.has(keyOf(sheet.matchKeys, key)) ? 'pending' : null;
  };
  const context: SheetContext = { ...sheetContext(row, fromRun), subjectFromRun: (code, key) => {
    const sheet = sheets.find(item => item.code === code);
    return sheet ? pending.get(code)?.get(keyOf(sheet.matchKeys, key)) : undefined;
  } };
  const sheetCounts: Record<string, Counts> = {};
  for (const sheet of sheets) {
    const as = sheetActor(ctx, sheet, input.authority);
    const working: WorkingRow[] = [];
    row.mapping.forEach((entry, fileIndex) => {
      if (entry.sheet !== sheet.code) return;
      const file = parsed[fileIndex]!;
      for (const data of file.rows) {
        const cells = cellsByColumn(entry.columns, data.cells);
        const read = readRow(sheet.columns, cells, file.decimalComma);
        working.push({ fileIndex, line: data.line, fileName: row.files[fileIndex]!.name, cells, values: read.values, issues: read.issues });
      }
    });
    for (const [index, earlier] of duplicateKeys(sheet.matchKeys, working.map((item, position) => ({ rowNumber: position, values: item.values })))) {
      working[index]!.issues.push({ column: sheet.matchKeys[0]!, code: 'duplicate_key', severity: 'error', params: { line: working[earlier]!.line } });
    }
    const clean = () => working.filter(item => !hasError(item.issues));
    if (sheet.validate) {
      for (const found of await sheet.validate(as, clean(), context)) {
        const target = working.find(item => item === found.row);
        if (target) target.issues.push(found.issue);
      }
    }
    const planned = clean();
    const plans = await sheet.plan(as, planned, context);
    checkPlans(sheet, planned, plans);
    const keys = new Map<string, RowSubject | undefined>();
    const outcomes = new Map<WorkingRow, RowPlan>();
    planned.forEach((item, index) => {
      const plan = plans[index]!;
      if ('issues' in plan) item.issues.push(...plan.issues);
      else outcomes.set(item, plan);
      if (!('issues' in plan) && plan.action === 'create') keys.set(keyOf(sheet.matchKeys, item.values), plan.subject);
    });
    pending.set(sheet.code, keys);
    const records = working.map((item, index) => {
      const plan = hasError(item.issues) ? undefined : outcomes.get(item);
      const action = plan && !('issues' in plan) ? plan.action : null;
      const changes = plan && 'changes' in plan
        ? Object.fromEntries(plan.changes.map(change => [change.column, { from: asText(change.from), to: asText(change.to) } satisfies FieldChangeText]))
        : null;
      const ref = plan && 'ref' in plan ? plan.ref : null;
      const subject = plan && !('issues' in plan) ? plan.subject : undefined;
      return {
        organizationId: ctx.organization.id,
        runId: row.id,
        sheet: sheet.code,
        position: index + 1,
        fileIndex: item.fileIndex,
        line: item.line,
        values: item.cells,
        issues: item.issues,
        action,
        changes,
        recordRef: ref,
        personId: subject?.personId ?? null,
        legalEntityId: subject?.legalEntityId ?? null,
      };
    });
    for (let start = 0; start < records.length; start += INSERT_CHUNK) {
      await ctx.tx.insert(importRow).values(records.slice(start, start + INSERT_CHUNK));
    }
    sheetCounts[sheet.code] = countsOf(records);
  }
  await bump(ctx, row, { state: 'validated', counts: { ...sumCounts(Object.values(sheetCounts)), sheets: sheetCounts }, failure: null });
  await recordAuditEvent(ctx, { action: 'import.run.validated', subject: subjectOf(row.id) });
});

// ---------------------------------------------------------------------------------------------
// Failures recorded after a rollback

/** A row that stopped a commit: what the run records about it (no values). */
class RowFailure extends Error {
  readonly failure: Omit<RunFailure, 'stage'>;

  constructor(failure: Omit<RunFailure, 'stage'>) {
    super(`import: row ${failure.line ?? '?'} of ${failure.sheet ?? '?'} failed (${failure.code})`);
    this.name = 'RowFailure';
    this.failure = failure;
  }
}

function failureOf(stage: RunFailure['stage'], error: unknown): RunFailure {
  if (error instanceof RowFailure) return { stage, ...error.failure };
  if (HuvelaError.is(error)) {
    return { stage, code: error.code, i18nKey: error.i18nKey, params: { ...error.params }, sheet: null, line: null, fileName: null };
  }
  return { stage, code: 'unexpected', i18nKey: `huvela.import.errors.${stage}_failed`, params: {}, sheet: null, line: null, fileName: null };
}

/** After a job's transaction rolled back: the failure, in a transaction of its own. */
export const recordFailure = defineCommand('import.recordFailure', async (ctx, input: { runId: Id; failure: RunFailure }): Promise<void> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  const expected: RunState = input.failure.stage === 'commit' ? 'committing' : 'validating';
  if (row.state !== expected) {
    exemptFromAudit(ctx, { reason: 'import failure already recorded' });
    return;
  }
  if (input.failure.stage === 'validation') {
    await bump(ctx, row, { state: 'draft', failure: input.failure });
    await recordAuditEvent(ctx, { action: 'import.run.validation_failed', subject: subjectOf(row.id) });
    return;
  }
  const now = ctx.clock.now();
  const disposalDue = Instant.plus(now, RETENTION);
  await bump(ctx, row, { state: 'failed', failure: input.failure, endedAt: now, disposalDue });
  await scheduleDisposal(ctx, row.id, disposalDue);
  await recordAuditEvent(ctx, { action: 'import.run.failed', subject: subjectOf(row.id) });
});

/** Runs a job's command; a failure is recorded on the run instead of being retried. */
async function runJob(ctx: Context, runId: Id, stage: RunFailure['stage'], work: () => Promise<void>): Promise<void> {
  try {
    await work();
  }
  catch (error) {
    if (!(error instanceof RowFailure) && !HuvelaError.is(error)) console.error(`[huvela] import ${stage} of run ${runId} failed`, loggable(error));
    await recordFailure(ctx, { runId, failure: failureOf(stage, error) });
  }
}

/** The validation job: stages the run, or records why it could not. */
export function runValidation(ctx: Context, runId: Id, authority?: JobAuthority): Promise<void> {
  return runJob(ctx, runId, 'validation', () => stageRun(ctx, { runId, authority }));
}

/** The commit job: applies the run all or nothing, or records the row that stopped it. */
export function runCommit(ctx: Context, runId: Id, authority?: JobAuthority): Promise<void> {
  return runJob(ctx, runId, 'commit', () => applyRun(ctx, { runId, authority }));
}

// ---------------------------------------------------------------------------------------------
// Commit

/**
 * Commits a validated run without errors in the background, all or nothing. A second commit is
 * refused. Send the version last read: a run changed since (mapped or validated again) conflicts.
 */
export const commitRun = defineCommand('import.commitRun', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  ctx.expectVersion(row.version);
  refuseIfDisposed(row);
  if (row.state === 'committing' || row.state === 'committed' || row.state === 'reverted') throw refuse('domain_rule_violated', 'already_committed');
  if (row.state !== 'validated') throw refuse('domain_rule_violated', 'not_validated', { state: row.state });
  if (row.counts.errors > 0) throw refuse('domain_rule_violated', 'has_errors', { count: row.counts.errors });
  if (row.counts.rows === 0) throw refuse('domain_rule_violated', 'no_rows');
  const authority = authorityFor(ctx, sheetOrder(row, await availableSheets(ctx)), row.version + 1);
  const updated = await bump(ctx, row, { state: 'committing', committedBy: actorId(ctx), failure: null });
  await recordAuditEvent(ctx, { action: 'import.run.commit_requested', subject: subjectOf(row.id) });
  enqueue(ctx, COMMIT_JOB, row.id, authority);
  return runView(ctx, updated);
});

/** The staged rows of one sheet, in order, with their typed values again. */
async function stagedRows(ctx: OperationContext, row: RunRow, sheet: SheetDefinition) {
  const rows = await ctx.tx.select().from(importRow)
    .where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.runId, row.id), eq(importRow.sheet, sheet.code)))
    .orderBy(asc(importRow.position));
  return rows.map((staged) => {
    const file = row.files[staged.fileIndex]!;
    const read = readRow(sheet.columns, staged.values, file.decimalComma);
    return { staged, row: { line: staged.line, fileName: file.name, values: read.values } satisfies StagedRow };
  });
}

/** The job's work: every sheet in dependency order, every row's command, in this one transaction. */
export const applyRun = defineCommand('import.applyRun', async (ctx, input: { runId: Id; authority?: JobAuthority }): Promise<void> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  if (row.state !== 'committing' || row.disposedAt !== null || (input.authority && input.authority.version !== row.version)) {
    exemptFromAudit(ctx, { reason: 'import commit job with nothing to do' });
    return;
  }
  const sheets = sheetOrder(row, await availableSheets(ctx));
  const createdByKey = new Map<string, Map<string, RecordRef>>();
  const fromRun: SheetContext['fromRun'] = (code, key) => {
    const sheet = sheets.find(item => item.code === code);
    return sheet ? createdByKey.get(code)?.get(keyOf(sheet.matchKeys, key)) ?? null : null;
  };
  const context = sheetContext(row, fromRun);
  const created: CreatedRecord[] = [];
  // The Legal Entities the rows are about, as the plans at commit know them (one the run creates is known by then).
  const entities = new Set<Id>();
  for (const sheet of sheets) {
    const as = sheetActor(ctx, sheet, input.authority);
    const rows = await stagedRows(ctx, row, sheet);
    const plans = await sheet.plan(as, rows.map(item => item.row), context);
    checkPlans(sheet, rows, plans);
    const keys = new Map<string, RecordRef>();
    for (const [index, { staged, row: current }] of rows.entries()) {
      const plan = plans[index]!;
      const at = { sheet: sheet.code, line: staged.line, fileName: current.fileName };
      if ('issues' in plan) {
        const issue = plan.issues[0];
        throw new RowFailure({ ...at, code: 'row_refused', i18nKey: issue?.code.startsWith('huvela.') ? issue.code : 'huvela.import.errors.row_refused', params: { ...issue?.params } });
      }
      const entity = plan.subject?.legalEntityId ?? staged.legalEntityId;
      if (entity) entities.add(entity);
      if (plan.action !== staged.action) {
        throw new RowFailure({ ...at, code: 'plan_changed', i18nKey: 'huvela.import.errors.plan_changed', params: { planned: staged.action ?? 'none', now: plan.action } });
      }
      if (plan.action === 'unchanged') continue;
      let result: unknown;
      try {
        result = await plan.step.command(as, plan.step.input as never, plan.step.options);
      }
      catch (error) {
        const typed = HuvelaError.is(error) ? error : null;
        throw new RowFailure({
          ...at,
          code: typed?.code ?? 'command_failed',
          i18nKey: typed?.i18nKey ?? 'huvela.import.errors.command_failed',
          params: typed ? { ...typed.params } : {},
        });
      }
      if (plan.action === 'create') {
        if (!plan.step.created) throw new TypeError(`Sheet ${sheet.code}: a creating step says what it created`);
        const made = plan.step.created(result);
        const record: CreatedRecord = { sheet: sheet.code, kind: made.kind, id: made.id, version: made.version ?? null };
        created.push(record);
        keys.set(keyOf(sheet.matchKeys, current.values), { kind: record.kind, id: record.id, version: record.version });
      }
    }
    createdByKey.set(sheet.code, keys);
  }
  const now = ctx.clock.now();
  const disposalDue = Instant.plus(now, RETENTION);
  const history = row.mode === 'initial_load'
    ? { historyCompleteSince: row.historyCompleteSince ?? row.cutoverDate, historyLegalEntityIds: [...entities].sort() }
    : {};
  await bump(ctx, row, { state: 'committed', createdRecords: created, endedAt: now, disposalDue, failure: null, ...history });
  await scheduleDisposal(ctx, row.id, disposalDue);
  await recordAuditEvent(ctx, { action: 'import.run.committed', subject: subjectOf(row.id) });
});

// ---------------------------------------------------------------------------------------------
// Revert

/**
 * Reverts a committed run: its creations are undone, newest first, through each sheet's undo
 * command with the version the commit left. Refused for a run that updated records, and refused
 * (rolled back whole) as soon as one created record was touched by anything else since. Send the
 * version last read.
 */
export const revertRun = defineCommand('import.revertRun', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const row = await findRun(ctx, input.runId, { lock: true });
  ctx.expectVersion(row.version);
  const sheets = await availableSheets(ctx);
  const refusal = revertRefusal({
    state: row.state,
    updated: row.counts.update,
    createdSheets: [...new Set(row.createdRecords.map(record => record.sheet))],
    undoable: code => sheets.some(sheet => sheet.code === code && sheet.undo !== undefined),
  });
  if (refusal) throw refuse('domain_rule_violated', `revert_${refusal}`);
  const context = sheetContext(row, () => null);
  for (const record of [...row.createdRecords].reverse()) {
    const sheet = await sheetFor(ctx, record.sheet);
    requireSheetPermissions(ctx, sheet.jobPermissions ?? []);
    const step = sheet.undo!(record, context);
    const options = record.version === null ? step.options : { ...step.options, expectedVersion: record.version };
    try {
      await step.command(ctx, step.input as never, options);
    }
    catch (error) {
      if (HuvelaError.is(error, 'version_conflict')) throw refuse('domain_rule_violated', 'touched_since_import', { sheet: record.sheet }, { kind: record.kind, id: record.id });
      throw error;
    }
  }
  const now = ctx.clock.now();
  const disposalDue = Instant.plus(now, RETENTION);
  const updated = await bump(ctx, row, { state: 'reverted', endedAt: now, disposalDue });
  await scheduleDisposal(ctx, row.id, disposalDue);
  await recordAuditEvent(ctx, { action: 'import.run.reverted', subject: subjectOf(row.id) });
  return runView(ctx, updated);
});

// ---------------------------------------------------------------------------------------------
// Disposal

/**
 * Due work: deletes the run's files and staged rows, keeps the run with its counts. A run still
 * validating or committing is looked at again a day later.
 */
export const disposeRunHandler: WorkHandler<{ runId: Id }> = async (ctx, work) => {
  const [row] = await ctx.tx.select().from(importRun)
    .where(and(eq(importRun.organizationId, ctx.organization.id), eq(importRun.id, work.payload.runId)))
    .for('update');
  if (!row || row.disposedAt !== null) return;
  if (Instant.compare(row.disposalDue, ctx.clock.now()) > 0) return;
  if (row.state === 'validating' || row.state === 'committing') {
    await scheduleDisposal(ctx, row.id, Instant.plus(ctx.clock.now(), IN_FLIGHT_DELAY));
    return;
  }
  for (const object of await ctx.storage.list(`${row.fileKey}/`)) await ctx.storage.delete(object.key);
  await ctx.tx.delete(importRow).where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.runId, row.id)));
  await bump(ctx, row, { disposedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, { action: 'import.run.disposed', subject: subjectOf(row.id) });
};

// ---------------------------------------------------------------------------------------------
// Queries

/** What the runs list takes: states, modes, sheets fed, the day started, file names, the page. */
export interface RunListInput {
  /** Words of a file name. */
  readonly q?: string | null;
  readonly state?: readonly RunState[] | null;
  readonly mode?: readonly RunMode[] | null;
  /** Sheets one of the run's files feeds. */
  readonly sheet?: readonly string[] | null;
  /** The first and the last day started, inclusive. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** The Organization's Import Runs, newest first, with state and counts, one page at a time. */
export const listRuns = defineQuery('import.runs', async (ctx, input: RunListInput): Promise<ListPage<RunSummary>> => {
  const rows = await ctx.tx.select().from(importRun)
    .where(and(
      eq(importRun.organizationId, ctx.organization.id),
      input.state && input.state.length > 0 ? inArray(importRun.state, [...input.state]) : undefined,
      input.mode && input.mode.length > 0 ? inArray(importRun.mode, [...input.mode]) : undefined,
      input.from ? gte(importRun.createdAt, Instant.startOfDay(input.from, TimeZone.utc)) : undefined,
      input.to ? lt(importRun.createdAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)) : undefined,
    ))
    .orderBy(desc(importRun.createdAt), desc(importRun.id));
  const words = searchWords(input.q);
  const sheets = input.sheet ?? [];
  const matching = rows.filter(row =>
    (sheets.length === 0 || row.mapping.some(file => file.sheet !== null && sheets.includes(file.sheet)))
    && matchesWords(words, ...row.files.map(file => file.name)));
  const page = pageOf(matching, input);
  return { ...page, items: page.items.map(row => summaryOf(ctx, row)) };
});

/** A stored file read back and parsed again, or `null` when it is gone or no longer reads. */
async function readBack(ctx: OperationContext, row: RunRow, index: number): Promise<ParsedFile | null> {
  const file = row.files[index];
  const stored = file ? await ctx.storage.read(objectKey(row.fileKey, index)) : null;
  if (!file || !stored) return null;
  const parsed = parseUpload(file.name, new Uint8Array(await new Response(stored.stream).arrayBuffer()));
  return 'failure' in parsed ? null : parsed.file;
}

/**
 * The day the imported history of some Legal Entities is complete from, for the Population Spine's
 * coverage: the latest `historyCompleteSince` of the committed Opening State runs whose rows were
 * about one of them (any Legal Entity when `legalEntityIds` is `null`); `null` when no such run
 * exists, as for an Organization whose history Huvela recorded itself. A date, no personal data: no
 * Permission is asked.
 */
export const historyCompleteSince = defineQuery('import.historyCompleteSince', async (ctx, input: { legalEntityIds: readonly Id[] | null }): Promise<LocalDate | null> => {
  const rows = await ctx.tx.select({ since: importRun.historyCompleteSince, cutover: importRun.cutoverDate, entities: importRun.historyLegalEntityIds })
    .from(importRun)
    .where(and(eq(importRun.organizationId, ctx.organization.id), eq(importRun.mode, 'initial_load'), eq(importRun.state, 'committed')));
  const wanted = input.legalEntityIds === null ? null : new Set<string>(input.legalEntityIds);
  let latest: LocalDate | null = null;
  for (const row of rows) {
    if (wanted !== null && !row.entities.some(id => wanted.has(id))) continue;
    const since = row.since ?? row.cutover;
    if (latest === null || LocalDate.compare(since, latest) > 0) latest = since;
  }
  return latest;
});

/**
 * One Import Run: files and mapping, counts, failure, what its state allows. While the run can be
 * mapped, each file comes with sample values of its headers, as the viewer may see them.
 */
export const getRun = defineQuery('import.run', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const row = await findRun(ctx, input.runId);
  const view = await runView(ctx, row);
  if (!view.can.map) return view;
  const sheets = await availableSheets(ctx);
  const uploader = actorId(ctx) === row.startedBy;
  const files: RunFileView[] = [];
  for (const [index, file] of view.files.entries()) {
    const parsed = await readBack(ctx, row, index);
    const columns = sheets.find(sheet => sheet.code === file.sheet)?.columns ?? [];
    files.push({ ...file, samples: parsed ? headerSamples({ header: file.header, mapping: file.columns, columns, rows: parsed.rows, uploader }) : null });
  }
  return { ...view, files };
});

export interface PreviewColumn {
  readonly code: string;
  readonly headerKey: string;
  readonly type: string;
  readonly required: boolean;
  readonly dataClass: string | null;
}

export interface PreviewSheet {
  readonly code: string;
  readonly labelKey: string;
  readonly counts: Counts;
  readonly columns: readonly PreviewColumn[];
  /** How many staged rows carry each issue code, most frequent first (every row of the sheet, before access). */
  readonly problems: readonly ProblemCount[];
}

export interface PreviewRow {
  readonly position: number;
  readonly line: number;
  readonly fileName: string;
  readonly action: RowAction | null;
  readonly issues: readonly RowIssue[];
  /** The file's cells by column code; a column whose class the viewer may not read is absent. */
  readonly values: Readonly<Record<string, string | null>>;
  /** For an update: what changes, by column; same projection. */
  readonly changes: Readonly<Record<string, FieldChangeText>> | null;
  /** Columns left out for the viewer's access. */
  readonly hidden: readonly string[];
}

export interface Preview {
  readonly runId: Id;
  readonly disposed: boolean;
  readonly sheets: readonly PreviewSheet[];
  readonly sheet: string | null;
  readonly rows: readonly PreviewRow[];
  /** Pass back as `cursor` for the next page; `null` at the end. */
  readonly nextCursor: number | null;
}

export const PREVIEW_FILTERS = ['all', 'issues', 'create', 'update', 'unchanged'] as const;
export type PreviewFilter = (typeof PREVIEW_FILTERS)[number];

export interface PreviewInput {
  readonly runId: Id;
  readonly sheet?: string;
  readonly cursor?: number;
  readonly limit?: number;
  readonly filter?: PreviewFilter;
  /** Only rows carrying an issue of this code. */
  readonly issue?: string;
}

/** A staged row as the preview selects it: its id, then fields by name. */
type StagedRecord = { readonly id: Id } & Readonly<Record<string, unknown>>;

function filterOf(filter: PreviewFilter): SQL | undefined {
  if (filter === 'all') return undefined;
  if (filter === 'issues') return sql`jsonb_array_length(${importRow.issues}) > 0`;
  return eq(importRow.action, filter);
}

/**
 * One page of a run's staged rows of one sheet (the first by default): the planned action, the
 * issues, the cells and the diff of an update. Values are projected by the viewer's access, column
 * by column: a column of a Data Class their Grant lacks is left out.
 */
export const previewRun = defineQuery('import.preview', async (ctx, input: PreviewInput): Promise<Preview> => {
  const row = await findRun(ctx, input.runId);
  const available = await availableSheets(ctx);
  const withIssues = await ctx.tx.select({ sheet: importRow.sheet, issues: importRow.issues }).from(importRow)
    .where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.runId, row.id), sql`jsonb_array_length(${importRow.issues}) > 0`));
  const codes = [...new Set(row.mapping.map(entry => entry.sheet).filter((code): code is string => code !== null))];
  const ordered = orderSheets(codes.map(code => available.find(sheet => sheet.code === code) ?? { code }));
  const order = 'order' in ordered ? ordered.order : codes;
  const sheets = order.flatMap((code) => {
    const sheet = available.find(item => item.code === code);
    if (!sheet) return [];
    return [{
      code,
      labelKey: sheet.labelKey,
      counts: row.counts.sheets[code] ?? ZERO,
      columns: sheet.columns.map(column => ({ code: column.code, headerKey: column.headerKey, type: column.type, required: column.required ?? false, dataClass: column.dataClass })),
      problems: problemCounts(withIssues.filter(item => item.sheet === code)),
    } satisfies PreviewSheet];
  });
  const chosenSheet = sheets.find(sheet => sheet.code === input.sheet) ?? sheets[0] ?? null;
  const base = { runId: row.id, disposed: row.disposedAt !== null, sheets };
  if (!chosenSheet || row.disposedAt !== null) return { ...base, sheet: chosenSheet?.code ?? null, rows: [], nextCursor: null };
  const chosen = { code: chosenSheet.code, definition: available.find(sheet => sheet.code === chosenSheet.code)! };
  requireSheetPermissions(ctx, chosen.definition.jobPermissions ?? []);

  const limit = Math.min(Math.max(input.limit ?? 50, 1), MAX_PREVIEW);
  const fields: Record<string, readonly DataClass[]> = {};
  const selected: Record<string, SQL | AnyPgColumn> = {
    id: importRow.id,
    position: importRow.position,
    line: importRow.line,
    fileIndex: importRow.fileIndex,
    action: importRow.action,
    issues: importRow.issues,
    hasChanges: sql<boolean>`${importRow.changes} is not null`,
  };
  for (const column of chosen.definition.columns) {
    const classes = column.dataClass === null ? [] : [column.dataClass];
    fields[`value:${column.code}`] = classes;
    fields[`from:${column.code}`] = classes;
    fields[`to:${column.code}`] = classes;
    selected[`value:${column.code}`] = sql<string | null>`${importRow.values} ->> ${column.code}`;
    selected[`from:${column.code}`] = sql<string | null>`${importRow.changes} -> ${column.code} ->> 'from'`;
    selected[`to:${column.code}`] = sql<string | null>`${importRow.changes} -> ${column.code} ->> 'to'`;
  }
  const projected = await readWithAccess(ctx, {
    capability: 'huvela.import.prepare',
    subjectKind: importRowKind,
    subject: { person: importRow.personId, legalEntity: importRow.legalEntityId },
    tables: [importRow],
    fields,
    describe: { runId: row.id, sheet: chosen.code },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ ...selected, ...select }).from(importRow)
        .where(and(
          eq(importRow.organizationId, ctx.organization.id),
          eq(importRow.runId, row.id),
          eq(importRow.sheet, chosen.code),
          gt(importRow.position, input.cursor ?? 0),
          filterOf(input.filter ?? 'all'),
          input.issue ? sql`${importRow.issues} @> ${JSON.stringify([{ code: input.issue }])}::jsonb` : undefined,
          where,
        ))
        .orderBy(asc(importRow.position))
        .limit(limit + 1);
      return found as unknown as StagedRecord[];
    },
  });
  const page = projected.slice(0, limit);
  const rows = page.map((item): PreviewRow => {
    const record = item as unknown as Record<string, unknown>;
    const values: Record<string, string | null> = {};
    const changes: Record<string, FieldChangeText> = {};
    for (const column of chosen.definition.columns) {
      if (`value:${column.code}` in record) values[column.code] = record[`value:${column.code}`] as string | null;
      const from = record[`from:${column.code}`] as string | null | undefined;
      const to = record[`to:${column.code}`] as string | null | undefined;
      if (`to:${column.code}` in record && (from !== null || to !== null)) changes[column.code] = { from: from ?? null, to: to ?? null };
    }
    const hidden = [...new Set(item.accessHidden.filter(name => name.startsWith('value:')).map(name => name.slice('value:'.length)))];
    return {
      position: record.position as number,
      line: record.line as number,
      fileName: row.files[record.fileIndex as number]?.name ?? '',
      action: (record.action as RowAction | null) ?? null,
      issues: (record.issues as RowIssue[]) ?? [],
      values,
      changes: record.hasChanges ? changes : null,
      hidden,
    };
  });
  return { ...base, sheet: chosen.code, rows, nextCursor: projected.length > limit ? rows.at(-1)!.position : null };
});

export interface SheetTemplate {
  readonly code: string;
  readonly module: string;
  readonly labelKey: string;
  readonly dependsOn: readonly string[];
  readonly modes: readonly RunMode[];
  readonly matchKeys: readonly string[];
  readonly fixedLayout?: true;
  readonly columns: readonly (PreviewColumn & { readonly options: readonly string[] | null })[];
}

/** The sheets the Organization may import, with their columns, for templates and the mapping. */
export const listSheets = defineQuery('import.sheets', async (ctx, _input: Record<string, never>): Promise<SheetTemplate[]> => {
  const sheets = await availableSheets(ctx);
  const ordered = orderSheets(sheets);
  const order = 'order' in ordered ? ordered.order : sheets.map(sheet => sheet.code);
  return order.map((code) => {
    const sheet = sheets.find(item => item.code === code)!;
    return {
      code: sheet.code,
      module: sheet.module,
      labelKey: sheet.labelKey,
      dependsOn: sheet.dependsOn ?? [],
      modes: modesOf(sheet),
      matchKeys: sheet.matchKeys,
      ...(sheet.inspectUpload ? { fixedLayout: true as const } : {}),
      columns: sheet.columns.map(column => ({
        code: column.code,
        headerKey: column.headerKey,
        type: column.type,
        required: column.required ?? false,
        dataClass: column.dataClass,
        options: column.options ?? null,
      })),
    };
  });
});
