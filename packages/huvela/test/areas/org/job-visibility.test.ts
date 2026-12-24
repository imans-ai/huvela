/**
 * Whether a Job is visible internally (O2), through the `org` area's entry point: the attribute is
 * part of the Job version, so it changes from a date and keeps its history; new Jobs are visible
 * unless the form says otherwise; the Job list filters on it; the architecture of a Job and its
 * typical next Jobs carry it, so that career's catalogue and possibilities can leave a hidden Job
 * out; the demo hides two Jobs; and the routes accept it.
 */
import { describe, expect, it } from 'vitest';
import { getJob, jobArchitecture, listJobs, saveJob, saveJobFamily, saveJobLevel } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import jobsRoute from '../../../server/api/huvela/ui/org/jobs.get';
import createJobRoute from '../../../server/api/huvela/ui/org/jobs.post';
import changeJobRoute from '../../../server/api/huvela/ui/org/jobs/[id].patch';
import { type TestContext, createTestContext } from '../../support';

registerDefaults('org', orgDefaults);

const day = (text: string) => LocalDate.parse(text);
const OPENED = day('2020-01-01');
const HIDDEN_FROM = day('2026-01-01');

async function world(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  return t;
}

describe('the internal visibility of a Job version', () => {
  it('is on for a new Job unless the input says otherwise', async () => {
    const t = await world();
    const analyst = await saveJob(t.ctx, { code: 'ANA', title: 'Analista', validFrom: OPENED });
    const director = await saveJob(t.ctx, { code: 'DIR', title: 'Diretor(a)', internallyVisible: false, validFrom: OPENED });
    expect(analyst.current?.internallyVisible).toBe(true);
    expect(director.current?.internallyVisible).toBe(false);
  });

  it('changes from a date, keeps the earlier version, and is kept by a later version that leaves it out', async () => {
    const t = await world();
    const created = await saveJob(t.ctx, { code: 'DIR', title: 'Diretor(a)', validFrom: OPENED });
    const hidden = await saveJob(t.ctx, { id: created.id, code: 'DIR', title: 'Diretor(a)', internallyVisible: false, validFrom: HIDDEN_FROM }, { expectedVersion: created.version });
    expect(hidden.history.map(row => [row.from, row.internallyVisible])).toEqual([[OPENED, true], [HIDDEN_FROM, false]]);
    expect((await getJob(t.ctx, { id: created.id, on: day('2025-12-31') })).current?.internallyVisible).toBe(true);
    expect((await getJob(t.ctx, { id: created.id, on: HIDDEN_FROM })).current?.internallyVisible).toBe(false);

    const retitled = await saveJob(t.ctx, { id: created.id, code: 'DIR', title: 'Diretor(a) Industrial', validFrom: day('2026-06-01') }, { expectedVersion: hidden.version });
    expect(retitled.current).toMatchObject({ title: 'Diretor(a) Industrial', internallyVisible: false });
  });

  it('is corrected like any other value of the version, with a reason', async () => {
    const t = await world();
    const created = await saveJob(t.ctx, { code: 'DIR', title: 'Diretor(a)', validFrom: OPENED });
    const corrected = await saveJob(t.ctx, {
      id: created.id, code: 'DIR', title: 'Diretor(a)', internallyVisible: false, validFrom: OPENED, kind: 'correction', reason: 'Cargo confidencial desde a criação',
    }, { expectedVersion: created.version });
    expect(corrected.history.map(row => [row.from, row.internallyVisible])).toEqual([[OPENED, false]]);
  });
});

describe('the Job list', () => {
  it('filters on internal visibility as of the date read, and lists every Job without the filter', async () => {
    const t = await world();
    await saveJob(t.ctx, { code: 'ANA', title: 'Analista', validFrom: OPENED });
    const director = await saveJob(t.ctx, { code: 'DIR', title: 'Diretor(a)', validFrom: OPENED });
    await saveJob(t.ctx, { id: director.id, code: 'DIR', title: 'Diretor(a)', internallyVisible: false, validFrom: HIDDEN_FROM }, { expectedVersion: director.version });
    const on = day('2026-02-01');
    expect((await listJobs(t.ctx, { on })).map(job => job.code)).toEqual(['ANA', 'DIR']);
    expect((await listJobs(t.ctx, { on, internallyVisible: true })).map(job => job.code)).toEqual(['ANA']);
    expect((await listJobs(t.ctx, { on, internallyVisible: false })).map(job => job.code)).toEqual(['DIR']);
    expect((await listJobs(t.ctx, { on: day('2025-02-01'), internallyVisible: true })).map(job => job.code)).toEqual(['ANA', 'DIR']);
  });
});

describe('the architecture of a Job', () => {
  it('carries the visibility of the Job and of each typical next Job, and none before the Job', async () => {
    const t = await world();
    const family = await saveJobFamily(t.ctx, { code: 'LID', name: 'Liderança', activeFrom: OPENED });
    const m1 = await saveJobLevel(t.ctx, { code: 'M1', name: 'Gerência', track: 'management', rankInTrack: 1, activeFrom: OPENED });
    const m2 = await saveJobLevel(t.ctx, { code: 'M2', name: 'Diretoria', track: 'management', rankInTrack: 2, activeFrom: OPENED });
    const manager = await saveJob(t.ctx, { code: 'GER', title: 'Gerente', familyId: family.id, levelId: m1.id, validFrom: OPENED });
    await saveJob(t.ctx, { code: 'DIR', title: 'Diretor(a)', familyId: family.id, levelId: m2.id, internallyVisible: false, validFrom: OPENED });
    const read = await jobArchitecture(t.ctx, { id: manager.id, on: day('2026-02-01') });
    expect(read).toMatchObject({ state: 'known', internallyVisible: true });
    expect(read.typicalNext.map(next => [next.code, next.internallyVisible])).toEqual([['DIR', false]]);
    expect(await jobArchitecture(t.ctx, { id: manager.id, on: day('2019-12-31') })).toMatchObject({ state: 'unknown', internallyVisible: null });
  });
});

describe('the routes', () => {
  it('save the attribute and filter the list by it', async () => {
    const t = await world();
    const created = await t.request<{ id: string; version: number; current: { internallyVisible: boolean } }>(createJobRoute, {
      method: 'POST', body: { code: 'DIR', title: 'Diretor(a)', internallyVisible: false, validFrom: '2020-01-01' },
    });
    expect(created).toMatchObject({ status: 201, body: { current: { internallyVisible: false } } });
    await t.request(createJobRoute, { method: 'POST', body: { code: 'ANA', title: 'Analista', validFrom: '2020-01-01' } });
    const hidden = await t.request<{ code: string }[]>(jobsRoute, { query: { internallyVisible: 'false', on: '2026-02-01' } });
    expect(hidden.body.map(job => job.code)).toEqual(['DIR']);
    const visible = await t.request<{ code: string }[]>(jobsRoute, { query: { internallyVisible: 'true', on: '2026-02-01' } });
    expect(visible.body.map(job => job.code)).toEqual(['ANA']);
    const all = await t.request<{ code: string }[]>(jobsRoute, { query: { on: '2026-02-01' } });
    expect(all.body.map(job => job.code)).toEqual(['ANA', 'DIR']);

    const shown = await t.request<{ current: { internallyVisible: boolean } }>(changeJobRoute, {
      method: 'PATCH',
      params: { id: created.body.id },
      headers: { 'if-match': `"${created.body.version}"` },
      body: { code: 'DIR', title: 'Diretor(a)', internallyVisible: true, validFrom: '2026-01-01' },
    });
    expect(shown).toMatchObject({ status: 200, body: { current: { internallyVisible: true } } });
  });
});

describe('the demo story', () => {
  it('shows most Jobs to the group\'s people and hides the director and chief executive Jobs', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'country', demo: null }, { module: 'org', demo: orgDemo }] });
    const on = day('2026-11-14');
    const all = await listJobs(t.ctx, { on });
    const hidden = await listJobs(t.ctx, { on, internallyVisible: false });
    expect(hidden.map(job => job.title).sort()).toEqual(['Diretor(a)', 'Diretor(a)-Presidente']);
    expect(all.length - hidden.length).toBeGreaterThan(10);
  });
});
