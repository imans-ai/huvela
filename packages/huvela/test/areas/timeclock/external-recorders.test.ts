/**
 * External Recorders through the `timeclock` entry point: a plant clock's
 * AFD imported as a job, its bytes kept, journalled once; the attribution inbox and the decision it
 * keeps; acquisition completeness with its gaps; a `rep_a` backed by a collective agreement clause;
 * the typed refusals and the audit events.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  FILE_IMPORT_JOB, acquisition, attributePunch, attributionInbox, fileImportJob, importRecorderFile, journal, punches, recordPunch, recorderOptions,
  registerRecorderBackingSource, saveRecorder, seedDemoAttributions, sourceFileContent, sourceFiles, verifyJournal,
} from '../../../server/areas/timeclock';
import type { FilePunch, RecorderFileRecord } from '../../../server/areas/timeclock/ports';
import { timeclockJournal } from '../../../server/areas/timeclock/journal/schema';
import {
  timeclockFileImport, timeclockPunchAttribution, timeclockRecorderEnrolment, timeclockSourceFile,
} from '../../../server/areas/timeclock/files/schema';
import { agreementBacking } from '../../../server/composition/timeclock/recorders';
import { serialiseAfd } from '../../../server/packs/br/timeclock/domain/afd';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { verifyEvidenceChain } from '../../../server/kernel/audit';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { Id } from '../../../server/kernel/ids';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { addClause, approveClauseVersion, registerAgreement } from '../../../server/kernel/rules';
import { getLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, auditEventsOf, expectAuditEvent, expectImmutable, grantFor } from '../../support';
import { administrator, brazilianEntity, hire, portugueseEntity, worker } from './world';

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const SERIAL = '00004004330000001';
const CPF = { ana: fictionalCpf('tc-ext:ana'), bento: fictionalCpf('tc-ext:bento'), caio: fictionalCpf('tc-ext:caio') };

const mark = (sequence: number, at: string, cpf: string): FilePunch => ({
  kind: 'punch', line: 0, sequence, at: Instant.parse(at), worker: { scheme: 'cpf', value: cpf }, recordedAt: null, collector: null, online: null, hash: null,
});

/** An AFD of version 003 written by the pack, base64, as a browser would send it. */
function afd(input: { taxId: string; serial?: string | null; from: string; to: string; records: readonly RecorderFileRecord[] }): string {
  const bytes = serialiseAfd({
    layout: 'afd',
    version: '003',
    employer: { taxId: input.taxId, name: 'Alfa Ponto 1 Ltda.' },
    recorderNumber: input.serial === undefined ? SERIAL : input.serial,
    from: LocalDate.parse(input.from),
    to: LocalDate.parse(input.to),
    generatedAt: null,
    records: input.records,
  }, { classification: 'rep_c', zone: SAO_PAULO });
  return Buffer.from(bytes).toString('base64');
}

/** The first file: Ana and Bento on 2 to 4 November, with an employer record and a sensitive event. */
const firstFile = (taxId: string) => afd({
  taxId,
  from: '2026-11-02',
  to: '2026-11-04',
  records: [
    { kind: 'employer_change', line: 0, sequence: 1, at: Instant.parse('2026-11-02T10:00:00Z') },
    mark(2, '2026-11-02T11:01:00Z', CPF.ana),
    mark(3, '2026-11-02T11:03:00Z', CPF.bento),
    mark(4, '2026-11-02T20:00:00Z', CPF.ana),
    mark(5, '2026-11-02T20:01:00Z', CPF.bento),
    { kind: 'sensitive_event', line: 0, sequence: 6, at: Instant.parse('2026-11-03T06:00:00Z'), event: '02' },
    mark(7, '2026-11-04T11:00:00Z', CPF.ana),
    mark(8, '2026-11-04T20:00:00Z', CPF.ana),
  ],
});

/** The second file overlaps the first (numbers 7 and 8 again) and covers 6 and 7 November, with Caio, whom nobody knows. */
const secondFile = (taxId: string) => afd({
  taxId,
  from: '2026-11-06',
  to: '2026-11-07',
  records: [
    mark(7, '2026-11-04T11:00:00Z', CPF.ana),
    mark(8, '2026-11-04T20:00:00Z', CPF.ana),
    mark(9, '2026-11-06T11:00:00Z', CPF.ana),
    mark(10, '2026-11-06T11:02:00Z', CPF.caio),
    mark(11, '2026-11-06T20:00:00Z', CPF.ana),
  ],
});

const runImports = (t: TestContext) => t.jobs.run({
  name: FILE_IMPORT_JOB,
  handlers: { [FILE_IMPORT_JOB]: fileImportJob({ clock: t.clock, provide: [providePeoplePort(t.people)] }) },
});

/** An administrator, a Brazilian Legal Entity, two workers and a conventional clock at their Establishment. */
async function plant() {
  const t = await administrator();
  const entity = await brazilianEntity(t);
  const ana = await hire(t, { legalEntityId: entity });
  const bento = await hire(t, { legalEntityId: entity });
  const clock = await saveRecorder(t.ctx, {
    legalEntityId: entity,
    establishmentId: ana.establishmentId,
    kind: 'external_device',
    name: 'Relógio da portaria',
    classification: 'rep_c',
    externalIdentity: { maker: 'Relógio Exemplo', model: 'RX-1', serial: SERIAL, program: null },
  });
  const taxId = (await getLegalEntity(t.ctx, { id: entity })).taxId;
  return { t, entity, ana, bento, clock, taxId };
}

async function importOne(t: TestContext, recorderId: Id, content: string, name = 'AFD-portaria.txt') {
  const receipt = await importRecorderFile(t.ctx, { recorderId, file: { name, content } });
  await runImports(t);
  return receipt;
}

describe('importRecorderFile', () => {
  it('keeps the bytes, queues a job, and the job journals every record once in the Recorder\'s chain', async () => {
    const { t, clock, taxId } = await plant();
    const content = firstFile(taxId);
    const receipt = await expectAuditEvent(t, { action: 'timeclock.file.received', subject: { kind: 'timeclock_source_file' } }, () =>
      importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'AFD-portaria.txt', content } }));
    expect(receipt).toMatchObject({
      replayed: false,
      sourceFile: {
        recorderId: clock.id,
        fileName: 'AFD-portaria.txt',
        layout: { code: 'afd', version: '003', labelKey: 'huvela.pack.br.timeclock.layouts.afd' },
        recorderNumber: '4004330000001',
        from: '2026-11-02',
        to: '2026-11-04',
        firstSequence: 1,
        lastSequence: 8,
        recordCount: 8,
        punchCount: 6,
        warnings: [],
        import: { state: 'queued', journalled: 0 },
      },
    });
    expect(t.jobs.pending.filter(job => job.name === FILE_IMPORT_JOB)).toMatchObject([{ name: FILE_IMPORT_JOB, payload: { sourceFileId: receipt.sourceFile.id } }]);

    const before = (await auditEventsOf(t)).length;
    await runImports(t);
    expect((await auditEventsOf(t)).slice(before)).toContainEqual(expect.objectContaining({ action: 'timeclock.file.imported', subject: expect.objectContaining({ kind: 'timeclock_source_file' }) }));
    const [listed] = (await sourceFiles(t.ctx, { recorderId: clock.id })).items;
    expect(listed!.import).toMatchObject({ state: 'imported', journalled: 8, skipped: 0, unmatched: 6, firstJournalSequence: 1, lastJournalSequence: 8, failure: null });

    const page = await journal(t.ctx, { recorderId: clock.id });
    expect(page.lines.map(line => line.kind)).toEqual(['employer_change', 'punch', 'punch', 'punch', 'punch', 'sensitive_event', 'punch', 'punch']);
    expect(page.lines.filter(line => line.kind === 'punch').every(line => line.transport === 'import' && line.relationshipId === null && line.workerScheme === 'cpf')).toBe(true);
    expect(page.withheld).toBe(0);
    expect(await verifyJournal(t.ctx, { recorderId: clock.id })).toMatchObject({ valid: true, checked: 8 });
    expect(await verifyEvidenceChain(t.ctx, {})).toMatchObject({ valid: true });

    const kept = await sourceFileContent(t.ctx, { sourceFileId: receipt.sourceFile.id });
    expect(kept).toMatchObject({ fileName: 'AFD-portaria.txt', content });
  });

  it('answers the same file again with the first upload and journals nothing', async () => {
    const { t, clock, taxId } = await plant();
    const first = await importOne(t, clock.id, firstFile(taxId));
    const again = await expectAuditEvent(t, { action: 'timeclock.file.resubmitted' }, () =>
      importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'outra-copia.txt', content: firstFile(taxId) } }));
    expect(again).toMatchObject({ replayed: true, sourceFile: { id: first.sourceFile.id, fileName: 'AFD-portaria.txt', import: { state: 'imported' } } });
    expect(t.jobs.pending.filter(job => job.name === FILE_IMPORT_JOB)).toEqual([]);
    expect((await sourceFiles(t.ctx, { recorderId: clock.id })).items).toHaveLength(1);
    expect((await journal(t.ctx, { recorderId: clock.id })).recorder.lastSequence).toBe(8);
  });

  it('journals only what an overlapping file adds, and attributes by itself an identifier the Recorder knows', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const inbox = await attributionInbox(t.ctx, {});
    const anaGroup = inbox.items.find(item => item.worker.value === CPF.ana)!;
    await attributePunch(t.ctx, { journalId: anaGroup.journalId, relationshipId: ana.relationshipId, reason: 'CPF da Ana conferido no cadastro do relógio' });

    await importOne(t, clock.id, secondFile(taxId), 'AFD-portaria-2.txt');
    const [latest] = (await sourceFiles(t.ctx, { recorderId: clock.id })).items;
    expect(latest!.import).toMatchObject({ state: 'imported', journalled: 3, skipped: 2, unmatched: 1, firstJournalSequence: 9, lastJournalSequence: 11 });
    const lines = (await journal(t.ctx, { recorderId: clock.id, afterSequence: 8 })).lines;
    expect(lines.map(line => line.relationshipId)).toEqual([ana.relationshipId, null, ana.relationshipId]);
    expect(lines[1]!.workerValue).toBe(CPF.caio);
  });

  it('marks a second tap of the same worker within two minutes as a probable duplicate, keeping both', async () => {
    const { t, clock, taxId } = await plant();
    await importOne(t, clock.id, afd({ taxId, from: '2026-11-02', to: '2026-11-02', records: [mark(1, '2026-11-02T11:00:00Z', CPF.ana), mark(2, '2026-11-02T11:00:40Z', CPF.ana)] }));
    const lines = (await journal(t.ctx, { recorderId: clock.id })).lines;
    expect(lines.map(line => line.annotations)).toEqual([[], ['probable_duplicate']]);
  });

  it('records a failure of the job on the import and does not retry it', async () => {
    const { t, clock, taxId } = await plant();
    const receipt = await importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'AFD.txt', content: firstFile(taxId) } });
    for (const object of await t.storage.list('')) await t.storage.delete(object.key);
    await runImports(t);
    const [listed] = (await sourceFiles(t.ctx, { recorderId: clock.id })).items;
    expect(listed).toMatchObject({ id: receipt.sourceFile.id, import: { state: 'failed', journalled: 0, failure: { code: 'domain_rule_violated', i18nKey: 'huvela.timeclock.files.errors.file_missing' } } });
    expect((await journal(t.ctx, { recorderId: clock.id })).lines).toEqual([]);
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('timeclock.file.import_failed');
    await runImports(t);
    expect(t.jobs.pending.filter(job => job.name === FILE_IMPORT_JOB)).toEqual([]);
  });

  it('refuses a file of a built-in Recorder, of another employer, of another clock, an unreadable one and one of a pack that reads none', async () => {
    const { t, clock, ana, taxId } = await plant();
    const worked = await worker(t, ana);
    const punched = await recordPunch(worked.ctx, { collector: 'web', idempotencyKey: 'ext-builtin-0001' });
    await expect(importRecorderFile(t.ctx, { recorderId: punched.receipt.recorder.id, file: { name: 'a.txt', content: firstFile(taxId) } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.timeclock.files.errors.builtin_recorder' });
    await expect(importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'a.txt', content: firstFile('98765432000198') } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.timeclock.files.errors.employer_mismatch' });
    await expect(importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'a.txt', content: afd({ taxId, serial: '99990000000000001', from: '2026-11-02', to: '2026-11-02', records: [] }) } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.recorder_mismatch', params: { number: '99990000000000001' } });
    await expect(importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'a.txt', content: Buffer.from('not an AFD\r\n').toString('base64') } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.timeclock.files.errors.file_refused', details: { problems: [{ line: 1, code: 'missing_header' }] } });
    await expect(importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: 'a.txt', content: '%%%' } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.timeclock.files.errors.file_unreadable' });
    await expect(importRecorderFile(t.ctx, { recorderId: clock.id, file: { name: ' ', content: firstFile(taxId) } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.timeclock.files.errors.file_name_required' });

    const lisbon = await saveRecorder(t.ctx, { legalEntityId: await portugueseEntity(t), kind: 'external_device', name: 'Relógio de Lisboa' });
    await expect(importRecorderFile(t.ctx, { recorderId: lisbon.id, file: { name: 'a.txt', content: firstFile(taxId) } }))
      .rejects.toMatchObject({ code: 'unsupported', i18nKey: 'huvela.timeclock.files.errors.files_unsupported' });
    expect((await sourceFiles(t.ctx, { recorderId: clock.id })).items).toEqual([]);
  });

  it('keeps every row of the files group immutable but the import\'s', async () => {
    const { t } = await plant();
    await expectImmutable(t, timeclockSourceFile);
    await expectImmutable(t, timeclockRecorderEnrolment);
    await expectImmutable(t, timeclockPunchAttribution);
    const rows = await t.db.select().from(timeclockFileImport).where(eq(timeclockFileImport.organizationId, t.organization.id));
    expect(rows).toEqual([]);
  });
});

describe('the attribution inbox and attributePunch', () => {
  it('waits one entry per worker identifier, attributes every mark of it in the relationship\'s zone, and keeps the decision', async () => {
    const { t, clock, ana, bento, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const inbox = await attributionInbox(t.ctx, { recorderId: clock.id });
    expect(inbox.waiting).toBe(6);
    expect(inbox.items).toEqual([
      expect.objectContaining({ worker: { scheme: 'cpf', value: CPF.ana }, marks: 4, firstDate: '2026-11-02', lastDate: '2026-11-04', reason: 'unknown_identifier', recorder: expect.objectContaining({ id: clock.id }) }),
      expect.objectContaining({ worker: { scheme: 'cpf', value: CPF.bento }, marks: 2, reason: 'unknown_identifier' }),
    ]);

    const anaGroup = inbox.items[0]!;
    const decided = await expectAuditEvent(t, {
      action: 'timeclock.punch.attributed',
      subject: { kind: 'timeclock_journal_entry', personId: ana.personId },
      reason: 'CPF conferido no cadastro do relógio',
    }, () => attributePunch(t.ctx, { journalId: anaGroup.journalId, relationshipId: ana.relationshipId, reason: 'CPF conferido no cadastro do relógio' }));
    expect(decided).toMatchObject({ attributed: 4, leftOut: 0, enrolment: { recorderId: clock.id, worker: { scheme: 'cpf', value: CPF.ana }, relationshipId: ana.relationshipId, fromDate: '2026-11-02' } });
    expect((await attributionInbox(t.ctx, {})).items.map(item => item.worker.value)).toEqual([CPF.bento]);

    const marks = await punches(t.ctx, { relationshipIds: [ana.relationshipId, bento.relationshipId], from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-30') });
    expect(marks.map(item => [item.relationshipId, item.localDate, item.localTime, item.transport, item.classification])).toEqual([
      [ana.relationshipId, '2026-11-02', '08:01:00', 'import', 'rep_c'],
      [ana.relationshipId, '2026-11-02', '17:00:00', 'import', 'rep_c'],
      [ana.relationshipId, '2026-11-04', '08:00:00', 'import', 'rep_c'],
      [ana.relationshipId, '2026-11-04', '17:00:00', 'import', 'rep_c'],
    ]);
    const events = await t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'timeclock.punch.attributed.v1')));
    expect(events).toHaveLength(4);
  });

  it('corrects an attribution: the marks attributed to one relationship move together to another, and the latest wins', async () => {
    const { t, clock, ana, bento, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const bentoGroup = (await attributionInbox(t.ctx, {})).items.find(item => item.worker.value === CPF.bento)!;
    await attributePunch(t.ctx, { journalId: bentoGroup.journalId, relationshipId: ana.relationshipId, reason: 'Engano' });
    const fixed = await attributePunch(t.ctx, { journalId: bentoGroup.journalId, relationshipId: bento.relationshipId, reason: 'Corrigido: o CPF é do Bento' });
    expect(fixed).toMatchObject({ attributed: 2 });
    const range = { from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-30') };
    expect(await punches(t.ctx, { relationshipIds: [ana.relationshipId], ...range })).toEqual([]);
    expect(await punches(t.ctx, { relationshipIds: [bento.relationshipId], ...range })).toHaveLength(2);
    await expect(attributePunch(t.ctx, { journalId: bentoGroup.journalId, relationshipId: bento.relationshipId, reason: 'De novo' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.timeclock.files.errors.already_attributed' });
  });

  it('refuses a mark that is not waiting, a relationship of another Legal Entity or outside its dates, and a missing reason', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const group = (await attributionInbox(t.ctx, {})).items[0]!;
    await expect(attributePunch(t.ctx, { journalId: group.journalId, relationshipId: ana.relationshipId, reason: '  ' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.timeclock.files.errors.reason_required' });
    const event = (await journal(t.ctx, { recorderId: clock.id })).lines.find(line => line.kind === 'employer_change')!;
    await expect(attributePunch(t.ctx, { journalId: event.id, relationshipId: ana.relationshipId, reason: 'Teste' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.not_attributable' });
    const elsewhere = await hire(t, { legalEntityId: await brazilianEntity(t, 2) });
    await expect(attributePunch(t.ctx, { journalId: group.journalId, relationshipId: elsewhere.relationshipId, reason: 'Teste' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.relationship_of_another_legal_entity' });
    const late = await hire(t, { legalEntityId: ana.legalEntityId, start: '2026-11-10' });
    await expect(attributePunch(t.ctx, { journalId: group.journalId, relationshipId: late.relationshipId, reason: 'Teste' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.outside_relationship_dates' });
    await expect(attributePunch(t.ctx, { journalId: group.journalId, relationshipId: '01a1dd71-3430-77e4-8c12-3aabaff17c64' as Id, reason: 'Teste' }))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('has a demo entry that is refused outside a demo Organization', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const group = (await attributionInbox(t.ctx, {})).items[0]!;
    await expect(seedDemoAttributions(t.ctx, { decisions: [{ journalId: group.journalId, relationshipId: ana.relationshipId, reason: 'Demo' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.demo_only' });
  });

  it('is a write about the relationship: a Grant that does not cover it is refused', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const group = (await attributionInbox(t.ctx, {})).items[0]!;
    const narrow = await t.asUser({ id: 'time-admin-elsewhere' }, { permissions: 'all' });
    await grantFor(t, narrow, { capabilities: ['huvela.timeclock.manage'], legalEntityIds: [await brazilianEntity(t, 3)] });
    await expect(attributePunch(narrow.ctx, { journalId: group.journalId, relationshipId: ana.relationshipId, reason: 'Teste' }))
      .rejects.toMatchObject({ code: 'no_access' });
  });

  it('hides an attributed mark from a journal reader whose population does not cover its relationship', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const anaGroup = (await attributionInbox(t.ctx, {})).items.find(item => item.worker.value === CPF.ana)!;
    await attributePunch(t.ctx, { journalId: anaGroup.journalId, relationshipId: ana.relationshipId, reason: 'Conferido' });
    const narrow = await t.asUser({ id: 'time-reader-elsewhere' }, { permissions: 'all' });
    await grantFor(t, narrow, { capabilities: ['huvela.timeclock.manage'], legalEntityIds: [await brazilianEntity(t, 4)] });
    const page = await journal(narrow.ctx, { recorderId: clock.id });
    expect(page.lines.some(line => line.workerValue === CPF.ana)).toBe(false);
    expect(page.lines.filter(line => line.workerValue === CPF.bento)).toHaveLength(2);
  });
});

describe('acquisition', () => {
  it('shows each day of an external Recorder: covered, waiting for an attribution, a gap, not due yet; a built-in Recorder is direct', async () => {
    const { t, clock, ana, taxId } = await plant();
    await importOne(t, clock.id, firstFile(taxId));
    const anaGroup = (await attributionInbox(t.ctx, {})).items.find(item => item.worker.value === CPF.ana)!;
    await attributePunch(t.ctx, { journalId: anaGroup.journalId, relationshipId: ana.relationshipId, reason: 'Conferido' });
    await importOne(t, clock.id, secondFile(taxId), 'AFD-2.txt');
    await recordPunch((await worker(t, ana)).ctx, { collector: 'web', idempotencyKey: 'ext-acq-000001' });

    const view = await acquisition(t.ctx, { establishmentId: ana.establishmentId, from: LocalDate.parse('2026-11-02'), to: LocalDate.parse('2026-11-14') });
    const external = view.recorders.find(item => item.recorder.id === clock.id)!;
    expect(Object.fromEntries(external.days.map(day => [day.date, day.state]))).toEqual({
      '2026-11-02': 'waiting',
      '2026-11-03': 'complete',
      '2026-11-04': 'complete',
      '2026-11-05': 'gap',
      '2026-11-06': 'waiting',
      '2026-11-07': 'complete',
      '2026-11-08': 'gap',
      '2026-11-09': 'gap',
      '2026-11-10': 'gap',
      '2026-11-11': 'gap',
      '2026-11-12': 'gap',
      '2026-11-13': 'gap',
      '2026-11-14': 'not_due',
    });
    expect(external.days.find(day => day.date === '2026-11-02')).toMatchObject({ marks: 4, unattributed: 2 });
    expect(external).toMatchObject({ coveredThrough: '2026-11-07', pendingImports: 0, failedImports: 0, sequenceGaps: [], complete: false });
    const builtin = view.recorders.find(item => item.recorder.kind === 'builtin')!;
    expect(builtin.days.every(day => day.state === 'direct')).toBe(true);
    expect(builtin.days.find(day => day.date === '2026-11-14')).toMatchObject({ marks: 1 });
    expect(view).toMatchObject({ complete: false, gaps: 7 });
  });

  it('shows the numbers a clock skipped as a gap on the days around them', async () => {
    const { t, clock, taxId } = await plant();
    await importOne(t, clock.id, afd({
      taxId,
      from: '2026-11-02',
      to: '2026-11-04',
      records: [{ kind: 'sensitive_event', line: 0, sequence: 1, at: Instant.parse('2026-11-02T10:00:00Z'), event: '02' }, { kind: 'sensitive_event', line: 0, sequence: 5, at: Instant.parse('2026-11-03T10:00:00Z'), event: '02' }],
    }));
    const view = await acquisition(t.ctx, { recorderId: clock.id, from: LocalDate.parse('2026-11-02'), to: LocalDate.parse('2026-11-04') });
    expect(view.recorders[0]).toMatchObject({
      sequenceGaps: [{ after: 1, before: 5, missing: 3, from: '2026-11-02T10:00:00.000Z', to: '2026-11-03T10:00:00.000Z' }],
      days: [{ date: '2026-11-02', state: 'gap' }, { date: '2026-11-03', state: 'gap' }, { date: '2026-11-04', state: 'complete' }],
    });
  });

  it('refuses a range longer than 62 days or without a place, and an unknown Recorder', async () => {
    const { t, clock } = await plant();
    await expect(acquisition(t.ctx, { recorderId: clock.id, from: LocalDate.parse('2026-01-01'), to: LocalDate.parse('2026-11-14') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.timeclock.files.errors.acquisition_range' });
    await expect(acquisition(t.ctx, { from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-14') })).rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.acquisition_scope' });
    await expect(acquisition(t.ctx, { recorderId: '01a1dd71-3430-77e4-8c12-3aabaff17c64' as Id, from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-14') })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('a REP-A backed by a collective agreement clause', () => {
  async function agreement(t: TestContext, legalEntityId: Id, options: { approve: boolean }) {
    const registered = await registerAgreement(t.ctx, {
      instrument: 'act',
      title: 'ACT Ponto Alternativo 2026',
      registration: 'MR004621/2026',
      parties: [
        { role: 'worker_union', name: 'Sindicato Fictício dos Trabalhadores de Teste', taxId: cnpjOf(fictionalCnpjRoot('tc-ext:union'), 1) },
        { role: 'employer', name: 'Alfa Ponto 1 Ltda.' },
      ],
      validFrom: LocalDate.parse('2026-01-01'),
      validTo: LocalDate.parse('2027-12-31'),
      scope: [{ legalEntityId }],
    });
    const withClause = await addClause(t.ctx, { agreementId: registered.id, number: 'Cláusula 30ª', title: 'Sistema alternativo de controle de jornada', text: 'Autoriza o sistema alternativo (texto fictício).' }, { expectedVersion: registered.version });
    const clause = withClause.clauses[0]!;
    if (!options.approve) return { agreementId: registered.id, clauseId: clause.id };
    await approveClauseVersion(t.ctx, { versionId: clause.draft!.id }, { expectedVersion: withClause.version });
    return { agreementId: registered.id, clauseId: clause.id };
  }

  it('is added only with an approved clause in force for its Legal Entity, keeps the registration, and checks it against its files', async () => {
    const { t, entity, taxId } = await plant();
    const base = { legalEntityId: entity, kind: 'external_program' as const, name: 'Sistema alternativo', classification: 'rep_a' };
    await expect(saveRecorder(t.ctx, base)).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.timeclock.recorders.errors.backing_required' });
    const draft = await agreement(t, entity, { approve: false });
    await expect(saveRecorder(t.ctx, { ...base, backing: draft })).rejects.toMatchObject({ i18nKey: 'huvela.timeclock.recorders.errors.backing_not_confirmed', params: { reason: 'clause_not_approved' } });
    const approved = await agreement(t, entity, { approve: true });
    const other = await brazilianEntity(t, 5);
    await expect(saveRecorder(t.ctx, { ...base, legalEntityId: other, backing: approved })).rejects.toMatchObject({ params: { reason: 'agreement_out_of_scope' } });

    const options = await recorderOptions(t.ctx, { legalEntityId: entity });
    expect(options.classifications.map(item => [item.code, item.backing])).toEqual([['managerial', null], ['rep_c', null], ['rep_a', 'collective_agreement'], ['rep_p', 'program_registration']]);
    expect(options).toMatchObject({ readsFiles: true, agreementClauses: [{ ...approved, agreementTitle: 'ACT Ponto Alternativo 2026', reference: 'MR004621/2026' }] });
    const rep = await saveRecorder(t.ctx, { ...base, backing: approved });
    expect(rep).toMatchObject({ classification: { code: 'rep_a', formal: true }, backing: { kind: 'collective_agreement', ...approved, reference: 'MR004621/2026' } });
    await expect(importRecorderFile(t.ctx, { recorderId: rep.id, file: { name: 'a.txt', content: afd({ taxId, serial: '00000000000000001', from: '2026-11-02', to: '2026-11-02', records: [] }) } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.files.errors.recorder_mismatch' });
    const accepted = await importRecorderFile(t.ctx, { recorderId: rep.id, file: { name: 'a.txt', content: afd({ taxId, serial: 'MR004621/2026', from: '2026-11-02', to: '2026-11-02', records: [] }) } });
    expect(accepted.replayed).toBe(false);
  });

  it('falls back to the source registered before when a test source is removed, and a REP-P is always refused', async () => {
    const { t, entity } = await plant();
    const restore = registerRecorderBackingSource(async () => ({ confirmed: false, reason: 'agreement_not_found' }));
    await expect(saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_program', name: 'Sistema', classification: 'rep_a', backing: { agreementId: entity, clauseId: entity } }))
      .rejects.toMatchObject({ params: { reason: 'agreement_not_found' } });
    restore();
    expect(agreementBacking).toBeTypeOf('function');
    await expect(saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_program', name: 'Programa', classification: 'rep_p' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.timeclock.recorders.errors.classification_needs_backing' });
  });
});

describe('the rows the import writes', () => {
  it('keeps the file\'s numbers and lines on each journal row', async () => {
    const { t, clock, taxId } = await plant();
    const receipt = await importOne(t, clock.id, firstFile(taxId));
    const rows = await t.db.select().from(timeclockJournal)
      .where(and(eq(timeclockJournal.organizationId, t.organization.id), eq(timeclockJournal.recorderId, clock.id)));
    expect(rows.map(row => [row.sequence, row.foreignSequence, row.sourceLine, row.sourceFileId]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n, n + 1, receipt.sourceFile.id]),
    );
  });
});
