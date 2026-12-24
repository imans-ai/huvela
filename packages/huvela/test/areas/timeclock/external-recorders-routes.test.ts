/**
 * The routes of external Recorders and their access cases as data: the Host
 * denies, another Organization is not served, and an attribution is a write about the relationship
 * that nobody may make about themself. The files, the inbox and the Acquisition belong to
 * Recorders, not to a Person; the attribution is the one write about a Person.
 */
import { describe, expect, it } from 'vitest';
import { FILE_IMPORT_JOB, fileImportJob, importRecorderFile, saveRecorder } from '../../../server/areas/timeclock';
import { appendRecord } from '../../../server/areas/timeclock/journal/append';
import { serialiseAfd } from '../../../server/packs/br/timeclock/domain/afd';
import acquisitionGet from '../../../server/api/huvela/ui/timeclock/acquisition.get';
import attributionGet from '../../../server/api/huvela/ui/timeclock/attribution.get';
import attributePost from '../../../server/api/huvela/ui/timeclock/attribution/[journalId].post';
import fileContentGet from '../../../server/api/huvela/ui/timeclock/files/[sourceFileId]/content.get';
import recorderOptionsGet from '../../../server/api/huvela/ui/timeclock/recorder-options.get';
import filesGet from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/files.get';
import filesPost from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/files.post';
import { fictionalCpf } from '../../../server/demo/domain/numbers';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { getLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, recordTestAuditEvent } from '../../support';
import { administrator, brazilianEntity } from './world';

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const CPF = fictionalCpf('tc-ext-routes:worker');

/** An external clock of a Brazilian Legal Entity and one AFD with two marks of an unknown worker, base64. */
async function clockWithFile(t: TestContext) {
  const legalEntityId = await brazilianEntity(t);
  const clock = await saveRecorder(t.ctx, { legalEntityId, kind: 'external_device', name: 'Relógio da portaria', classification: 'rep_c' });
  const taxId = (await getLegalEntity(t.ctx, { id: legalEntityId })).taxId;
  const mark = (sequence: number, at: string) => ({ kind: 'punch' as const, line: 0, sequence, at: Instant.parse(at), worker: { scheme: 'cpf', value: CPF }, recordedAt: null, collector: null, online: null, hash: null });
  const bytes = serialiseAfd({
    layout: 'afd',
    version: '003',
    employer: { taxId, name: 'Alfa Ponto 1 Ltda.' },
    recorderNumber: null,
    from: LocalDate.parse('2026-11-02'),
    to: LocalDate.parse('2026-11-02'),
    generatedAt: null,
    records: [mark(1, '2026-11-02T11:00:00Z'), mark(2, '2026-11-02T20:00:00Z')],
  }, { classification: 'rep_c', zone: SAO_PAULO });
  return { legalEntityId, clock, content: Buffer.from(bytes).toString('base64') };
}

async function imported(t: TestContext) {
  const arranged = await clockWithFile(t);
  const receipt = await importRecorderFile(t.ctx, { recorderId: arranged.clock.id, file: { name: 'AFD.txt', content: arranged.content } });
  await t.jobs.run({ name: FILE_IMPORT_JOB, handlers: { [FILE_IMPORT_JOB]: fileImportJob({ clock: t.clock, provide: [providePeoplePort(t.people)] }) } });
  return { ...arranged, sourceFileId: receipt.sourceFile.id };
}

/** An imported mark no relationship matched, on an external Recorder of a Legal Entity of any pack. */
const unmatchedMark = defineCommand('test.timeclockUnmatchedMark', async (ctx, input: { recorderId: Id; legalEntityId: Id }) => {
  const row = await appendRecord(ctx, {
    recorderId: input.recorderId,
    kind: 'punch',
    recordedAt: ctx.clock.now(),
    payload: {
      punchedAt: Instant.parse('2026-11-02T11:00:00Z'),
      timeZone: TimeZone.parse('Europe/Lisbon'),
      offsetSeconds: 0,
      localDate: LocalDate.parse('2026-11-02'),
      localTime: LocalTime.parse('11:00:00'),
      collector: 'device',
      transport: 'import',
      workerScheme: 'card',
      workerValue: '000123',
      legalEntityId: input.legalEntityId,
      annotations: [],
      foreignSequence: 1,
      sourceLine: 2,
    },
  });
  await recordTestAuditEvent(ctx);
  return row.id;
});

describe('routes: the files of external Recorders', () => {
  describeAccessCases({
    name: 'POST /api/huvela/ui/timeclock/recorders/[recorderId]/files',
    route: filesPost,
    arrange: async (t) => {
      const { clock, content } = await clockWithFile(t);
      return { method: 'POST', params: { recorderId: clock.id }, body: { file: { name: 'AFD.txt', content } } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorders/[recorderId]/files',
    route: filesGet,
    arrange: async t => ({ params: { recorderId: (await imported(t)).clock.id } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/files/[sourceFileId]/content',
    route: fileContentGet,
    arrange: async t => ({ params: { sourceFileId: (await imported(t)).sourceFileId } }),
  });

  it('answers 202 for a received file, the same receipt again, and 400 for a body that is no file', async () => {
    const t = await administrator();
    const { clock, content } = await clockWithFile(t);
    const first = await t.request<{ replayed: boolean; sourceFile: { id: string; import: { state: string } } }>(filesPost, { method: 'POST', params: { recorderId: clock.id }, body: { file: { name: 'AFD.txt', content } } });
    expect(first).toMatchObject({ status: 202, body: { replayed: false, sourceFile: { import: { state: 'queued' } } } });
    const again = await t.request<{ replayed: boolean; sourceFile: { id: string } }>(filesPost, { method: 'POST', params: { recorderId: clock.id }, body: { file: { name: 'AFD.txt', content } } });
    expect(again.body).toMatchObject({ replayed: true, sourceFile: { id: first.body.sourceFile.id } });
    expect(await t.request(filesPost, { method: 'POST', params: { recorderId: clock.id }, body: { file: { name: 'AFD.txt' } } })).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });
});

describe('routes: the Attribution Inbox and the Acquisition', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/attribution',
    route: attributionGet,
    arrange: async (t) => {
      await imported(t);
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [], waiting: 0 });
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/timeclock/attribution/[journalId]',
    route: attributePost,
    arrange: async (t) => {
      const { clock, legalEntityId } = await clockWithFile(t);
      const journalId = await unmatchedMark(t.ctx, { recorderId: clock.id, legalEntityId });
      const worker = t.people.addRelationship({ name: 'Rota Ponto', legalEntityId, start: LocalDate.parse('2024-01-02') });
      return { method: 'POST', params: { journalId }, body: { relationshipId: worker.relationshipId, reason: 'Cadastro do relógio conferido' } };
    },
    selfWrite: {
      capability: 'huvela.timeclock.manage',
      arrange: async (t, subject) => {
        const clock = await saveRecorder(t.ctx, { legalEntityId: subject.legalEntityId, kind: 'external_device', name: 'Relógio' });
        const journalId = await unmatchedMark(t.ctx, { recorderId: clock.id, legalEntityId: subject.legalEntityId });
        return { request: { method: 'POST', params: { journalId }, body: { relationshipId: subject.relationshipId, reason: 'O cartão é meu' } } };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/acquisition',
    route: acquisitionGet,
    arrange: async t => ({ query: { recorderId: (await imported(t)).clock.id, from: '2026-11-01', to: '2026-11-14' } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorder-options',
    route: recorderOptionsGet,
    arrange: async t => ({ query: { legalEntityId: await brazilianEntity(t) } }),
  });
});
