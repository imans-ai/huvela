/**
 * The `files` group of the `timeclock` area through its entry point: the raw marks export, a CSV
 * that says it is not an AFD, and what the reader may not see (left out and counted, never named),
 * plus the journal read the specialist's page uses.
 */
import { describe, expect, it } from 'vitest';
import { exportRawFile, journal, programRegistrationSettings, recordPunch, saveProgramRegistration } from '../../../server/areas/timeclock';
import { appendRecord } from '../../../server/areas/timeclock/journal/append';
import { saveUnit } from '../../../server/areas/org';
import { defineCommand } from '../../../server/kernel/http';
import { Duration } from '../../../server/kernel/quantities';
import { TEST_NOW, grantFor, recordTestAuditEvent } from '../../support';
import { manualClock } from '../../../server/kernel/time';
import { administrator, brazilianEntity, day, hire, worker } from './world';
import { OPENED, placementStructure } from '../people/placement';

const key = (n: number) => `files-key-${String(n).padStart(6, '0')}`;

it('projects program releases without developer contact or taxpayer identifiers', async () => {
  const t = await administrator();
  const legalEntityId = await brazilianEntity(t);
  const row = await saveProgramRegistration(t.ctx, { legalEntityId, program: 'treatment', details: {
    name: 'Example Time', release: '1.0', developerKind: 'cpf', developerNumber: '00000000000', developerName: 'Example Developer', email: 'dev@example.test',
  } });
  expect(await programRegistrationSettings(t.ctx, {})).toEqual([{ id: row.id, legalEntityId, program: 'treatment', name: 'Example Time', release: '1.0', recordedAt: row.recordedAt }]);
  const viewer = await t.asUser({ id: 'register-viewer' }, { permissions: ['huvela.timeclock.manage'] });
  await expect(programRegistrationSettings(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
});

/** Records a Recorder event with no person, such as a clock adjustment. */
const logEvent = defineCommand('test.timeclockLogEvent', async (ctx, input: { recorderId: string; legalEntityId: string }) => {
  await appendRecord(ctx, {
    recorderId: input.recorderId as never,
    kind: 'sensitive_event',
    recordedAt: ctx.clock.now(),
    payload: { legalEntityId: input.legalEntityId as never, payload: { event: 'service_unavailable', reason: 'maintenance' } },
  });
  await recordTestAuditEvent(ctx);
});

/** A Recorder with the marks of two workers in two Units, and a reader whose Grant covers one of them. */
async function twoUnits() {
  const clock = manualClock(TEST_NOW);
  const t = await administrator({ clock });
  const entity = await brazilianEntity(t);
  const structure = await placementStructure(t);
  const other = await saveUnit(t.ctx, { name: 'Comercial', parentId: structure.unitId, typeCode: 'department', validFrom: OPENED });
  const first = await hire(t, { legalEntityId: entity, unitIds: [structure.unitId] });
  const second = await hire(t, { legalEntityId: entity, unitIds: [other.id] });
  const firstWorker = await worker(t, first);
  const secondWorker = await worker(t, second);
  const marks = [];
  marks.push((await recordPunch(firstWorker.ctx, { collector: 'web', idempotencyKey: key(1) })).receipt);
  clock.advance(Duration.hours(4));
  marks.push((await recordPunch(secondWorker.ctx, { collector: 'web', idempotencyKey: key(2) })).receipt);
  marks.push((await recordPunch(firstWorker.ctx, { collector: 'web', idempotencyKey: key(3) })).receipt);
  const reader = await t.asUser({ id: 'hr-reader' }, { permissions: 'all' });
  await grantFor(t, reader, { capabilities: ['huvela.timeclock.manage'], unitIds: [structure.unitId] });
  return { t, entity, first, second, marks, reader, recorderId: marks[0]!.recorder.id };
}

describe('exportRawFile', () => {
  it('writes a CSV that says it is not an AFD, with every mark of the range in sequence order and its hashes', async () => {
    const { t, first, second, marks, recorderId } = await twoUnits();
    const file = await exportRawFile(t.ctx, { recorderId, from: day('2026-11-14'), to: day('2026-11-14') });
    expect(file).toMatchObject({ contentType: 'text/csv', layout: 'huvela-raw-marks-v1', records: 3, withheld: 0 });
    expect(file.fileName).toBe(`raw-marks-${recorderId}-2026-11-14-2026-11-14.csv`);
    const lines = file.content.split('\r\n');
    expect(lines[0]).toContain('Not an AFD');
    expect(lines[1]).toBe('# recorder=Sede Alfa Ponto 1 Ltda.; classification=managerial; from=2026-11-14; to=2026-11-14; withheld=0');
    expect(lines[2]!.split(',')).toContain('hash');
    expect(lines.slice(3, 6).map(line => line.split(',')[0])).toEqual(['1', '2', '3']);
    expect(file.content).toContain(first.relationshipId);
    expect(file.content).toContain(second.relationshipId);
    for (const mark of marks) expect(file.content).toContain(mark.hash);
  });

  it('keeps to the range of local dates', async () => {
    const { t, recorderId } = await twoUnits();
    expect(await exportRawFile(t.ctx, { recorderId, from: day('2026-11-01'), to: day('2026-11-13') })).toMatchObject({ records: 0, withheld: 0 });
  });

  it('leaves out the marks of people outside the reader\'s population and counts them', async () => {
    const { reader, first, second, recorderId } = await twoUnits();
    const file = await exportRawFile(reader.ctx, { recorderId, from: day('2026-11-14'), to: day('2026-11-14') });
    expect(file).toMatchObject({ records: 2, withheld: 1 });
    expect(file.content).toContain(first.relationshipId);
    expect(file.content).not.toContain(second.relationshipId);
    expect(file.content).not.toContain(second.personId);
    expect(file.content.split('\r\n')[1]).toContain('withheld=1');
  });

  it('removes the fields of a class the reader\'s Grant lacks, and keeps the chain columns', async () => {
    const { t, recorderId } = await twoUnits();
    const clerk = await t.asUser({ id: 'directory-clerk' }, { permissions: 'all' });
    await grantFor(t, clerk, { capabilities: ['huvela.timeclock.manage'], dataClasses: ['directory', 'employment'] });
    const file = await exportRawFile(clerk.ctx, { recorderId, from: day('2026-11-14'), to: day('2026-11-14') });
    const [header, ...rows] = file.content.split('\r\n').slice(2).filter(Boolean).map(line => line.split(','));
    const column = (name: string) => header!.indexOf(name);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row[column('punched_at')]).toBe('');
      expect(row[column('local_time')]).toBe('');
      expect(row[column('hash')]).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('includes the Recorder\'s own events, which belong to no person, without a projection', async () => {
    const { t, entity, reader, recorderId } = await twoUnits();
    await logEvent(t.ctx, { recorderId, legalEntityId: entity });
    const file = await exportRawFile(reader.ctx, { recorderId, from: day('2026-11-14'), to: day('2026-11-14') });
    expect(file.records).toBe(3);
    expect(file.content).toContain(',sensitive_event,');
  });

  it('is `not_found` for a Recorder that does not exist', async () => {
    const { t } = await twoUnits();
    await expect(exportRawFile(t.ctx, { recorderId: '01a1dd71-3430-77e4-8c12-3aabaff17c64' as never, from: day('2026-11-14'), to: day('2026-11-14') })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('journal', () => {
  it('pages through a Recorder\'s records after a sequence, with the withheld count of the reader', async () => {
    const { t, reader, recorderId } = await twoUnits();
    const page = await journal(t.ctx, { recorderId, limit: 2 });
    expect(page.recorder).toMatchObject({ id: recorderId, lastSequence: 3, classification: { code: 'managerial' } });
    expect(page.lines.map(line => line.sequence)).toEqual([1, 2]);
    expect(page.nextAfter).toBe(2);
    const rest = await journal(t.ctx, { recorderId, limit: 2, afterSequence: page.nextAfter! });
    expect(rest.lines.map(line => line.sequence)).toEqual([3]);
    expect(rest.nextAfter).toBeNull();
    const narrow = await journal(reader.ctx, { recorderId });
    expect(narrow.lines.map(line => line.sequence)).toEqual([1, 3]);
    expect(narrow.withheld).toBe(1);
  });
});
