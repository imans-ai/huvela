/**
 * The `import` kernel through its entry point (ADR 0018), with a test sheet over a fixture table:
 * a run from upload to commit, the all-or-nothing commit and its failure report, a second commit
 * refused, revert and its precondition, typed errors, audit events, a version conflict, disposal,
 * and access (Host denial, another Organization, a preview without a column's Data Class).
 */
import { and, eq, sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { classified, tenantTable } from '../../../server/db/schema/columns';
import { endGrant, scopesOf } from '../../../server/kernel/access';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import {
  COMMIT_JOB, type RunView, type SheetDefinition, VALIDATE_JOB, classifyRow, commandStep, commitRun, getRun, listRuns, listSheets, mapColumns,
  planRows, previewRun, registerImportJobs, registerSheet, revertRun, startRun, validateRun,
} from '../../../server/kernel/import';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, auditEventsOf, createFixtureTables, createTestContext, describeAccessCases, expectAuditEvent, grantFor,
  recordTestAuditEvent,
} from '../../support';
import getRunRoute from '../../../server/api/huvela/ui/import/runs/[runId].get';
import commitRoute from '../../../server/api/huvela/ui/import/runs/[runId]/commit.post';
import previewRoute from '../../../server/api/huvela/ui/import/runs/[runId]/preview.get';
import startRoute from '../../../server/api/huvela/ui/import/runs.post';

// ---------------------------------------------------------------------------------------------
// A test sheet over a fixture table, written the way an area writes one

const contact = tenantTable('test_import_contact', {
  code: text('code').notNull(),
  fullName: classified(text('full_name').notNull(), 'directory'),
  nationalId: classified(text('national_id'), 'personal_identity'),
  version: integer('version').notNull().default(1),
});

async function findContact(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(contact).where(and(eq(contact.organizationId, ctx.organization.id), eq(contact.id, id))).for('update');
  if (!row) throw new HuvelaError('not_found', { message: 'test: no contact' });
  return row;
}

const createContact = defineCommand('test.createContact', async (ctx, input: { code: string; fullName: string; nationalId: string | null; origin: { importRunId: Id } }) => {
  if (input.fullName === 'Refused Row') throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.test.refused', params: { reason: 'test' }, message: 'test: refused' });
  const [row] = await ctx.tx.insert(contact).values({ organizationId: ctx.organization.id, code: input.code, fullName: input.fullName, nationalId: input.nationalId }).returning();
  origins.push(input.origin.importRunId);
  await recordTestAuditEvent(ctx, 'test.contact.created');
  return row!;
});

const changeContact = defineCommand('test.changeContact', async (ctx: CommandContext, input: { id: Id; fullName?: string; nationalId?: string | null }) => {
  const row = await findContact(ctx, input.id);
  ctx.expectVersion(row.version);
  await ctx.tx.update(contact)
    .set({ fullName: input.fullName ?? row.fullName, nationalId: input.nationalId === undefined ? row.nationalId : input.nationalId, version: sql`${contact.version} + 1` })
    .where(eq(contact.id, row.id));
  await recordTestAuditEvent(ctx, 'test.contact.changed');
});

const removeContact = defineCommand('test.removeContact', async (ctx, input: { id: Id }) => {
  const row = await findContact(ctx, input.id);
  ctx.expectVersion(row.version);
  await ctx.tx.delete(contact).where(eq(contact.id, row.id));
  await recordTestAuditEvent(ctx, 'test.contact.removed');
});

const listContacts = defineQuery('test.contacts', async (ctx, _input: Record<string, never>) =>
  ctx.tx.select().from(contact).where(eq(contact.organizationId, ctx.organization.id)).orderBy(contact.code),
);

const origins: Id[] = [];
const COLUMN_CODES = ['code', 'full_name', 'national_id'];

const testSheet: SheetDefinition = {
  code: 'test.contacts',
  module: 'test',
  labelKey: 'huvela.test.contacts',
  columns: [
    { code: 'code', type: 'text', dataClass: null, required: true, headerKey: 'huvela.test.code' },
    { code: 'full_name', type: 'text', dataClass: 'directory', required: true, headerKey: 'huvela.test.full_name' },
    { code: 'national_id', type: 'text', dataClass: 'personal_identity', headerKey: 'huvela.test.national_id' },
  ],
  matchKeys: ['code'],
  async plan(ctx, rows, context) {
    const existing = (await listContacts(ctx, {})).map(row => ({
      ref: { kind: 'test_import_contact', id: row.id, version: row.version },
      values: { code: row.code, full_name: row.fullName, national_id: row.nationalId },
    }));
    return planRows(rows, async (row) => {
      const outcome = classifyRow({ matchKeys: ['code'], columns: COLUMN_CODES, values: row.values, existing });
      const fullName = String(row.values.full_name);
      const nationalId = row.values.national_id === null ? null : String(row.values.national_id);
      if (outcome.action === 'create') {
        return {
          action: 'create',
          step: commandStep(createContact, { code: String(row.values.code), fullName, nationalId, origin: context.origin }, {
            created: created => ({ kind: 'test_import_contact', id: created.id, version: created.version }),
          }),
        };
      }
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref: outcome.existing.ref };
      return {
        action: 'update',
        ref: outcome.existing.ref,
        changes: outcome.changes,
        step: commandStep(changeContact, { id: outcome.existing.ref.id, fullName, nationalId }, { options: { expectedVersion: outcome.existing.ref.version } }),
      };
    });
  },
  undo: record => commandStep(removeContact, { id: record.id }),
};

beforeAll(async () => {
  await createFixtureTables({ contact });
  registerSheet(testSheet);
});

// ---------------------------------------------------------------------------------------------
// Helpers

const CUTOVER = LocalDate.parse('2026-11-01');
const HEADER = 'Code [code],Name [full_name],National id [national_id]';
const file = (lines: readonly string[], name = 'test.contacts.csv') => ({ name, content: Buffer.from(lines.join('\n'), 'utf8').toString('base64') });

/** A context that may run every step and read every column. */
async function importer(options: Parameters<typeof createTestContext>[0] = {}): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all', ...options });
  await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
  // The jobs run under the test's clock, never the system's: a test must not depend on the time of day.
  registerImportJobs({ clock: t.clock });
  return t;
}

async function validated(t: TestContext, lines: readonly string[]): Promise<RunView> {
  const run = await startRun(t.ctx, { files: [file([HEADER, ...lines])], mode: 'initial_load', cutoverDate: CUTOVER });
  await validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await t.jobs.run({ name: VALIDATE_JOB });
  return getRun(t.ctx, { runId: run.id });
}

async function committed(t: TestContext, run: RunView): Promise<RunView> {
  await commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await t.jobs.run({ name: COMMIT_JOB });
  return getRun(t.ctx, { runId: run.id });
}

it('delegates only opted-in sheet permissions and rechecks the requesting user’s Grants at apply', async () => {
  const t = await importer();
  const denied = await t.asUser({ id: 'prepare-only', name: 'Prepare only' }, { permissions: ['huvela.import.prepare', 'huvela.import.commit'] });
  await grantFor(t, denied, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
  const permission = 'huvela.goals.manage';
  const requiredGrant = await grantFor(t, t, { capabilities: [permission, 'huvela.goals.use'] });
  const code = 'test.secured_contacts';
  const remove = registerSheet({
    ...testSheet, code, jobPermissions: [permission],
    async plan(ctx, rows, context) {
      expect(ctx.can(permission)).toBe(true);
      expect(ctx.can('huvela.access.manage')).toBe(false);
      if (!(await scopesOf(ctx, { capability: permission })).scopes.length) throw new HuvelaError('no_access');
      return testSheet.plan(ctx, rows, context);
    },
  });
  try {
    const run = await startRun(t.ctx, { files: [file([HEADER, 'secured,Protected,'], `${code}.csv`)], mode: 'initial_load', cutoverDate: CUTOVER });
    await expect(validateRun(denied.ctx, { runId: run.id })).rejects.toMatchObject({ code: 'no_permission' });
    await validateRun(t.ctx, { runId: run.id });
    await t.jobs.run({ name: VALIDATE_JOB });
    expect(await getRun(t.ctx, { runId: run.id })).toMatchObject({ state: 'validated', counts: { create: 1 } });
    await expect(commitRun(denied.ctx, { runId: run.id })).rejects.toMatchObject({ code: 'no_permission' });
    await commitRun(t.ctx, { runId: run.id });
    await endGrant(t.ctx, { id: requiredGrant.id, reason: 'Removed before the worker runs' });
    await t.jobs.run({ name: COMMIT_JOB });
    expect(await getRun(t.ctx, { runId: run.id })).toMatchObject({ state: 'failed', failure: { code: 'no_access' } });
    expect(await listContacts(t.ctx, {})).toEqual([]);
    expect((await committed(t, await validated(t, ['ordinary,No sheet permission needed,']))).state).toBe('committed');
  }
  finally {
    remove();
  }
});

/**
 * What `act` recorded, for a step a job runs: under the fixed clock events of one instant are not
 * ordered, so new events are told apart by their content rather than by position, which `expectAuditEvent` uses.
 */
async function expectRunEvent<T>(t: TestContext, action: string, runId: Id, act: () => Promise<T>): Promise<T> {
  const before = new Set((await auditEventsOf(t)).map(event => event.correlationId + event.action + event.subject.id));
  const result = await act();
  const recorded = (await auditEventsOf(t)).filter(event => !before.has(event.correlationId + event.action + event.subject.id));
  expect(recorded).toContainEqual(expect.objectContaining({ action, subject: expect.objectContaining({ kind: 'import_run', id: runId }) }));
  return result;
}

const contactsOf = async (t: TestContext) => (await listContacts(t.ctx, {})).map(row => `${row.code}:${row.fullName}`);

// ---------------------------------------------------------------------------------------------

describe('a run from upload to commit', () => {
  it('proposes the mapping, stages every row, previews and commits', async () => {
    const t = await importer();
    const started = await startRun(t.ctx, { files: [file([HEADER, 'A1,Ana Lima,111', 'B2,Bruno Reis,'])], mode: 'initial_load', cutoverDate: CUTOVER });
    expect(started).toMatchObject({ state: 'draft', mode: 'initial_load', cutoverDate: '2026-11-01', can: { validate: true, commit: false } });
    expect(started.files).toEqual([expect.objectContaining({ name: 'test.contacts.csv', sheet: 'test.contacts', columns: COLUMN_CODES, rowCount: 2, problems: [] })]);
    expect(t.storage.keys()).toEqual([`huvela/import/${started.id}/0.csv`]);
    expect(JSON.stringify(started)).not.toContain('huvela/import');

    const requested = await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
    expect(requested.state).toBe('validating');
    expect(t.jobs.pending.map(job => job.name)).toContain(VALIDATE_JOB);
    await t.jobs.run({ name: VALIDATE_JOB });
    const run = await getRun(t.ctx, { runId: started.id });
    expect(run).toMatchObject({ state: 'validated', counts: { rows: 2, create: 2, errors: 0 }, can: { commit: true } });

    const preview = await previewRun(t.ctx, { runId: run.id });
    expect(preview.sheets).toEqual([expect.objectContaining({ code: 'test.contacts', counts: expect.objectContaining({ create: 2 }) })]);
    expect(preview.rows).toEqual([
      { position: 1, line: 2, fileName: 'test.contacts.csv', action: 'create', issues: [], values: { code: 'A1', full_name: 'Ana Lima', national_id: '111' }, changes: null, hidden: [] },
      { position: 2, line: 3, fileName: 'test.contacts.csv', action: 'create', issues: [], values: { code: 'B2', full_name: 'Bruno Reis', national_id: null }, changes: null, hidden: [] },
    ]);

    const done = await expectRunEvent(t, 'import.run.committed', run.id, () => committed(t, run));
    expect(done).toMatchObject({ state: 'committed', createdRecords: 2, can: { commit: false, revert: true } });
    expect(await contactsOf(t)).toEqual(['A1:Ana Lima', 'B2:Bruno Reis']);
    expect(origins).toContain(run.id);
    expect((await listRuns(t.ctx, {})).items.map(item => [item.id, item.state])).toContainEqual([run.id, 'committed']);
  });

  it('plans an update with its diff and leaves an unchanged row alone', async () => {
    const t = await importer();
    await committed(t, await validated(t, ['A1,Ana Lima,111', 'B2,Bruno Reis,222']));
    const run = await validated(t, ['A1,Ana Lima Souza,111', 'b2,Bruno Reis,']);
    expect(run.counts).toMatchObject({ update: 1, unchanged: 1, create: 0 });
    const preview = await previewRun(t.ctx, { runId: run.id, filter: 'update' });
    expect(preview.rows).toEqual([expect.objectContaining({ action: 'update', changes: { full_name: { from: 'Ana Lima', to: 'Ana Lima Souza' } } })]);
    await committed(t, run);
    expect(await contactsOf(t)).toEqual(['A1:Ana Lima Souza', 'B2:Bruno Reis']);
  });

  it('stages cell, key and plan issues, refuses to commit them, and filters them', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,,111', 'B2,Bruno Reis,', 'b2,Beatriz Reis,']);
    expect(run.counts).toMatchObject({ rows: 3, errors: 2, create: 1 });
    const issues = await previewRun(t.ctx, { runId: run.id, filter: 'issues' });
    expect(issues.rows.map(row => [row.line, row.issues.map(issue => issue.code)])).toEqual([[2, ['required']], [4, ['duplicate_key']]]);
    expect(issues.rows[1]!.issues[0]).toMatchObject({ column: 'code', params: { line: 3 } });
    await expect(commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.import.errors.has_errors' });
  });

  it('pages the preview with a cursor', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana,', 'A2,Bia,', 'A3,Caio,']);
    const first = await previewRun(t.ctx, { runId: run.id, limit: 2 });
    expect(first.rows.map(row => row.position)).toEqual([1, 2]);
    expect(first.nextCursor).toBe(2);
    const second = await previewRun(t.ctx, { runId: run.id, limit: 2, cursor: first.nextCursor! });
    expect(second.rows.map(row => row.position)).toEqual([3]);
    expect(second.nextCursor).toBeNull();
  });

  it('reads a semicolon, Windows-1252 file mapped by localised headers', async () => {
    const t = await importer();
    const latin = (text: string) => new Uint8Array([...text].map(char => char.charCodeAt(0)));
    const bytes = latin('Código;Nome completo\r\nA1;João Araújo\r\n');
    const started = await startRun(t.ctx, {
      files: [{ name: 'pessoas.csv', content: Buffer.from(bytes).toString('base64') }],
      mode: 'initial_load',
      cutoverDate: CUTOVER,
      labels: { 'test.contacts': { code: 'Código', full_name: 'Nome completo', national_id: 'Documento' } },
    });
    expect(started.files[0]).toMatchObject({ encoding: 'windows-1252', sheet: 'test.contacts', columns: ['code', 'full_name'], problems: [] });
    await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
    await t.jobs.run({ name: VALIDATE_JOB });
    const preview = await previewRun(t.ctx, { runId: started.id });
    expect(preview.rows[0]!.values).toEqual({ code: 'A1', full_name: 'João Araújo', national_id: null });
  });
});

describe('the commit is all or nothing', () => {
  it('a failing row rolls back the whole run and is reported', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana Lima,', 'B2,Refused Row,']);
    expect(run.counts).toMatchObject({ create: 2, errors: 0 });
    const failed = await expectRunEvent(t, 'import.run.failed', run.id, () => committed(t, run));
    expect(failed).toMatchObject({
      state: 'failed',
      failure: { stage: 'commit', code: 'domain_rule_violated', i18nKey: 'huvela.test.refused', sheet: 'test.contacts', line: 3, fileName: 'test.contacts.csv' },
      createdRecords: 0,
    });
    expect(await contactsOf(t)).toEqual([]);
    expect(failed.can.validate).toBe(true);
  });

  it('a row whose plan changed since the preview stops the commit', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana Lima,', 'B2,Bruno Reis,']);
    await createContact(t.ctx, { code: 'B2', fullName: 'Bruno Reis', nationalId: null, origin: { importRunId: run.id } });
    const failed = await committed(t, run);
    expect(failed.failure).toMatchObject({ code: 'plan_changed', line: 3, params: { planned: 'create', now: 'unchanged' } });
    expect(await contactsOf(t)).toEqual(['B2:Bruno Reis']);
  });

  it('refuses a second commit', async () => {
    const t = await importer();
    const run = await committed(t, await validated(t, ['A1,Ana Lima,']));
    await expect(commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.import.errors.already_committed' });
    await t.jobs.run({ name: COMMIT_JOB });
    expect(await contactsOf(t)).toEqual(['A1:Ana Lima']);
  });

  it('refuses a commit of a stale run version', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana Lima,']);
    const remapped = await mapColumns(t.ctx, { runId: run.id, files: [{ sheet: 'test.contacts', columns: COLUMN_CODES }] }, { expectedVersion: run.version });
    expect(remapped).toMatchObject({ state: 'draft', counts: { rows: 0 } });
    await expect(commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await expect(mapColumns(t.ctx, { runId: run.id, files: [{ sheet: 'test.contacts', columns: COLUMN_CODES }] }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('revert', () => {
  it('removes what the run created', async () => {
    const t = await importer();
    const run = await committed(t, await validated(t, ['A1,Ana Lima,', 'B2,Bruno Reis,']));
    const reverted = await expectRunEvent(t, 'import.run.reverted', run.id, () =>
      revertRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }));
    expect(reverted).toMatchObject({ state: 'reverted', can: { revert: false } });
    expect(await contactsOf(t)).toEqual([]);
  });

  it('is refused, whole, once another command touched a record it created', async () => {
    const t = await importer();
    const run = await committed(t, await validated(t, ['A1,Ana Lima,', 'B2,Bruno Reis,']));
    const [first] = await listContacts(t.ctx, {});
    await changeContact(t.ctx, { id: first!.id, fullName: 'Ana Lima Souza' });
    await expect(revertRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.import.errors.touched_since_import' });
    expect(await contactsOf(t)).toEqual(['A1:Ana Lima Souza', 'B2:Bruno Reis']);
    expect((await getRun(t.ctx, { runId: run.id })).state).toBe('committed');
  });

  it('is refused for a run that updated records', async () => {
    const t = await importer();
    await committed(t, await validated(t, ['A1,Ana Lima,']));
    const run = await committed(t, await validated(t, ['A1,Ana Souza,', 'B2,Bruno Reis,']));
    expect(run.can.revert).toBe(false);
    await expect(revertRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.import.errors.revert_updated_records' });
  });
});

describe('typed errors', () => {
  it('refuses unreadable, oversized and empty uploads', async () => {
    const t = await importer();
    const start = (files: { name: string; content: string }[]) => startRun(t.ctx, { files, mode: 'initial_load', cutoverDate: CUTOVER });
    await expect(start([{ name: 'people.xlsx', content: Buffer.from('PK').toString('base64') }]))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.import.errors.file_unreadable', params: { reason: 'unsupported_format' } });
    await expect(start([{ name: 'big.csv', content: Buffer.alloc(5 * 1024 * 1024 + 10, 65).toString('base64') }]))
      .rejects.toMatchObject({ i18nKey: 'huvela.import.errors.file_too_large' });
    await expect(start([{ name: 'empty.csv', content: '' }]))
      .rejects.toMatchObject({ i18nKey: 'huvela.import.errors.file_unreadable', params: { reason: 'empty' } });
    await expect(start([{ name: 'odd.csv', content: '***' }])).rejects.toMatchObject({ params: { reason: 'encoding' } });
    await expect(start([])).rejects.toMatchObject({ i18nKey: 'huvela.import.errors.no_files' });
  });

  it('refuses a validation while a file feeds no sheet or lacks a required column', async () => {
    const t = await importer();
    const run = await startRun(t.ctx, { files: [file(['Mystery,Other', 'x,y'], 'upload.csv')], mode: 'initial_load', cutoverDate: CUTOVER });
    expect(run.files[0]!.problems).toEqual([{ code: 'no_sheet', column: null }]);
    await expect(validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.import.errors.mapping_incomplete' });
    const mapped = await mapColumns(t.ctx, { runId: run.id, files: [{ sheet: 'test.contacts', columns: ['code', null] }] }, { expectedVersion: run.version });
    expect(mapped.files[0]!.problems).toEqual([{ code: 'required_unmapped', column: 'full_name' }]);
    await expect(mapColumns(t.ctx, { runId: run.id, files: [{ sheet: 'test.nothing', columns: [null, null] }] }, { expectedVersion: mapped.version }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.import.errors.unknown_sheet' });
    await expect(mapColumns(t.ctx, { runId: run.id, files: [{ sheet: 'test.contacts', columns: ['code', 'code'] }] }, { expectedVersion: mapped.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.import.errors.mapped_twice' });
  });

  it('reports a run of another Organization as not found', async () => {
    const t = await importer();
    const run = await startRun(t.ctx, { files: [file([HEADER, 'A1,Ana,'])], mode: 'initial_load', cutoverDate: CUTOVER });
    const other = await t.otherOrganization({ permissions: 'all' });
    await expect(getRun(other.ctx, { runId: run.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await listRuns(other.ctx, {})).toMatchObject({ items: [], total: 0 });
  });

  it('lists runs one page at a time, by state, mode, sheet, day started and file name', async () => {
    const t = await importer();
    const draft = await startRun(t.ctx, { files: [file([HEADER, 'A1,Ana,'], 'contatos-novembro.csv')], mode: 'initial_load', cutoverDate: CUTOVER });
    const done = await validated(t, ['B2,Bruno,']);
    const lost = await startRun(t.ctx, { files: [file(['Something,Else', 'x,y'], 'planilha-solta.csv')], mode: 'initial_load', cutoverDate: CUTOVER });

    // Runs started in one instant have no order between them, so the lists are compared as sets.
    const ids = async (input: Parameters<typeof listRuns>[1]) => (await listRuns(t.ctx, input)).items.map(item => item.id).sort();
    const sorted = (...values: Id[]) => values.sort();
    expect(await ids({})).toEqual(sorted(lost.id, done.id, draft.id));
    expect(await ids({ state: ['draft'] })).toEqual(sorted(lost.id, draft.id));
    expect(await ids({ state: ['validated'], mode: ['initial_load'] })).toEqual([done.id]);
    expect(await ids({ mode: ['changes'] })).toEqual([]);
    expect(await ids({ sheet: ['test.contacts'] })).toEqual(sorted(done.id, draft.id));
    expect(await ids({ q: 'novembro' })).toEqual([draft.id]);
    expect(await ids({ q: 'CONTATOS nov' })).toEqual([draft.id]);
    // The day started is the row's creation time, which the database writes.
    const started = LocalDate.parse(draft.createdAt.slice(0, 10));
    expect(await ids({ from: started, state: ['draft'] })).toEqual(sorted(lost.id, draft.id));
    expect(await ids({ to: LocalDate.addDays(started, -1) })).toEqual([]);
    expect(await ids({ from: LocalDate.addDays(started, 2) })).toEqual([]);
    const second = await listRuns(t.ctx, { pageSize: 2, page: 2 });
    expect(second).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(second.items).toHaveLength(1);
  });

  it('refuses a sheet with a password or Host User column at registration', () => {
    const column = (code: string) => ({ code, type: 'text' as const, dataClass: null, headerKey: 'huvela.test.x' });
    expect(() => registerSheet({ ...testSheet, code: 'test.bad', columns: [...testSheet.columns, column('password')] })).toThrow(/never importable/);
    expect(() => registerSheet({ ...testSheet, code: 'test.bad', columns: [...testSheet.columns, column('host_user_id')] })).toThrow(/never importable/);
  });

  it('lists the sheets for templates, without the demonstration sheet outside a demo Organization', async () => {
    const t = await importer();
    const sheets = await listSheets(t.ctx, {});
    expect(sheets.map(sheet => sheet.code)).toContain('test.contacts');
    expect(sheets.map(sheet => sheet.code)).not.toContain('import.remote_work_locations');
  });
});

describe('the audit trail', () => {
  it('records each step against the run and never a row\'s contents', async () => {
    const t = await importer();
    await committed(t, await validated(t, ['A1,Ana Lima,987654']));
    const events = await auditEventsOf(t);
    const actions = events.filter(event => event.subject.kind === 'import_run').map(event => event.action);
    expect(actions.sort()).toEqual(['import.run.commit_requested', 'import.run.committed', 'import.run.started', 'import.run.validated', 'import.run.validation_requested']);
    expect(JSON.stringify(events)).not.toContain('Ana Lima');
    expect(JSON.stringify(events)).not.toContain('987654');
  });
});

describe('disposal', () => {
  it('deletes the file and staged rows thirty days after the run ends and keeps the run', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await importer({ clock });
    const run = await committed(t, await validated(t, ['A1,Ana Lima,']));
    expect(run.disposal).toMatchObject({ disposedAt: null, overdue: false });
    clock.advance(Duration.hours(29 * 24));
    await runDue(t.ctx);
    expect(t.storage.keys()).toHaveLength(1);
    clock.advance(Duration.hours(24 + 1));
    const stalled = await getRun(t.ctx, { runId: run.id });
    expect(stalled.disposal.overdue).toBe(true);
    await expectAuditEvent(t, { action: 'import.run.disposed', subject: { id: run.id } }, () => runDue(t.ctx));
    expect(t.storage.keys()).toEqual([]);
    const disposed = await getRun(t.ctx, { runId: run.id });
    expect(disposed).toMatchObject({ state: 'committed', counts: { rows: 1, create: 1 }, disposal: { overdue: false } });
    expect(disposed.disposal.disposedAt).not.toBeNull();
    expect(await previewRun(t.ctx, { runId: run.id })).toMatchObject({ disposed: true, rows: [] });
    await expect(validateRun(t.ctx, { runId: run.id }, {})).rejects.toMatchObject({ i18nKey: 'huvela.import.errors.run_disposed' });
  });

  it('disposes a run that never ended thirty days after the upload', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await importer({ clock });
    const run = await startRun(t.ctx, { files: [file([HEADER, 'A1,Ana,'])], mode: 'initial_load', cutoverDate: CUTOVER });
    clock.advance(Duration.hours(30 * 24 + 1));
    await runDue(t.ctx);
    expect(t.storage.keys()).toEqual([]);
    expect((await getRun(t.ctx, { runId: run.id })).disposal.disposedAt).not.toBeNull();
  });
});

describe('access', () => {
  it('a viewer without a column\'s Data Class gets the row without that value', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana Lima,111']);
    const viewer = await t.asUser({ id: 'viewer-no-identity' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: ['huvela.import.prepare'], dataClasses: ['directory', 'employment'] });
    const preview = await previewRun(viewer.ctx, { runId: run.id });
    expect(preview.rows).toEqual([expect.objectContaining({ values: { code: 'A1', full_name: 'Ana Lima' }, hidden: ['national_id'] })]);
  });

  it('the commit route needs huvela.import.commit', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,Ana Lima,']);
    t.session.revoke('huvela.import.commit');
    const response = await t.request(commitRoute, { method: 'POST', params: { runId: run.id }, body: {}, headers: { 'if-match': `"${run.version}"` } });
    expect(response).toMatchObject({ status: 403, body: { code: 'no_permission' } });
  });

  it('the start route takes the files as base64', async () => {
    const t = await importer();
    const response = await t.request<RunView>(startRoute, { method: 'POST', body: { files: [file([HEADER, 'A1,Ana,'])], mode: 'initial_load', cutoverDate: '2026-11-01' } });
    expect(response).toMatchObject({ status: 201, body: { state: 'draft', counts: { rows: 0 } } });
  });
});

describe('what the run screens read', () => {
  const lines = [`${HEADER},Notes`, 'A1,Ana Lima,111,first', 'A2,,222,', 'A3,Caio Prado,,third', 'A4,Dora Melo,444,fourth'];

  it('gives three sample values per header while the run can be mapped, to the uploader in full', async () => {
    const t = await importer();
    const run = await startRun(t.ctx, { files: [file(lines)], mode: 'initial_load', cutoverDate: CUTOVER });
    expect(run.files[0]!.samples).toBeNull();
    const read = await getRun(t.ctx, { runId: run.id });
    expect(read.files[0]!.columns).toEqual([...COLUMN_CODES, null]);
    expect(read.files[0]!.samples).toEqual([
      { values: ['A1', 'A2', 'A3'], withheld: null },
      { values: ['Ana Lima', 'Caio Prado', 'Dora Melo'], withheld: null },
      { values: ['111', '222', '444'], withheld: null },
      { values: ['first', 'third', 'fourth'], withheld: null },
    ]);
  });

  it('withholds from anyone else the headers that may hold personal data, and stops once the run is committed', async () => {
    const t = await importer();
    const run = await startRun(t.ctx, { files: [file(lines)], mode: 'initial_load', cutoverDate: CUTOVER });
    const viewer = await t.asUser({ id: 'viewer-not-uploader' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: ['huvela.import.prepare'] });
    const read = await getRun(viewer.ctx, { runId: run.id });
    expect(read.files[0]!.samples).toEqual([
      { values: ['A1', 'A2', 'A3'], withheld: null },
      { values: [], withheld: 'not_uploader' },
      { values: [], withheld: 'not_uploader' },
      { values: [], withheld: 'not_uploader' },
    ]);
    const done = await committed(t, await validated(t, ['B1,Bia,']));
    expect(done.files[0]!.samples).toBeNull();
  });

  it('counts the staged rows of each issue code and filters the preview by one', async () => {
    const t = await importer();
    const run = await validated(t, ['A1,,111', 'A2,,', 'B2,Bruno Reis,', 'b2,Beatriz Reis,', 'C3,Caio,']);
    const preview = await previewRun(t.ctx, { runId: run.id });
    expect(preview.sheets[0]!.problems).toEqual([
      { code: 'required', severity: 'error', count: 2 },
      { code: 'duplicate_key', severity: 'error', count: 1 },
    ]);
    const required = await previewRun(t.ctx, { runId: run.id, filter: 'issues', issue: 'required' });
    expect(required.rows.map(row => row.line)).toEqual([2, 3]);
    const response = await t.request<{ rows: { line: number }[] }>(previewRoute, { params: { runId: run.id }, query: { filter: 'issues', issue: 'duplicate_key' } });
    expect(response).toMatchObject({ status: 200, body: { rows: [expect.objectContaining({ line: 5 })] } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/import/runs/[runId]',
  route: getRunRoute,
  arrange: async (t) => {
    const run = await startRun(t.ctx, { files: [file([HEADER, 'A1,Ana,'])], mode: 'initial_load', cutoverDate: CUTOVER });
    return { params: { runId: run.id } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/import/runs/[runId]/commit',
  route: commitRoute,
  arrange: async (t) => {
    const run = await validated(t, ['A1,Ana,']);
    return { method: 'POST', params: { runId: run.id }, body: {} };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/import/runs/[runId]/preview',
  route: previewRoute,
  arrange: async (t) => {
    const run = await validated(t, ['A1,Ana Lima,111']);
    return { params: { runId: run.id } };
  },
  dataClasses: {
    capability: 'huvela.import.prepare',
    classes: ['personal_identity'],
    fields: ['national_id'],
    arrange: async (t) => {
      const run = await validated(t, ['A1,Ana Lima,111']);
      return { request: { params: { runId: run.id } } };
    },
  },
});
