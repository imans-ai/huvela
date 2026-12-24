/**
 * The demo share of the `arrangements` group: the standard schedule and the story's office,
 * flexible, plant, maintenance, apprentice, warehouse and Lisbon arrangements, loaded with the
 * whole story as the development middleware does.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arrangement, expectedDays, timeTab, workingTimeCatalogue } from '../../../server/areas/worktime';
import { demo as arrangementsDemo } from '../../../server/areas/worktime/arrangements/demo';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, {
    seeds: demoSeedsFor('worktime').map(entry => entry.module === 'worktime' && entry.demo
      ? { ...entry, demo: { ...entry.demo, seed: arrangementsDemo.seed } }
      : entry),
  });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

const of = (key: string) => arrangement(ctx, { relationshipId: s.relationship(key).id, date: s.anchor });

describe('the loaded demo', () => {
  it('holds the standard schedule beside the story\'s schedules, shifts and crews', async () => {
    const catalogue = await workingTimeCatalogue(ctx, {});
    expect(catalogue.schedules.map(item => item.code)).toEqual(expect.arrayContaining([
      'standard', 'escritorio_44h', 'flexivel_tecnologia', 'fabrica_dia_6x1', 'fabrica_noite_6x1', 'manutencao_12x36', 'aprendiz_20h', 'armazem_6x1', 'lisboa_semana',
    ]));
    expect(catalogue.schedules.find(item => item.code === 'escritorio_44h')).toMatchObject({ weeklySeconds: 44 * 3600 });
    expect(catalogue.schedules.find(item => item.code === 'armazem_6x1')).toMatchObject({ weeklySeconds: 44 * 3600 });
    expect(catalogue.crews.map(item => item.code).sort()).toEqual(['manutencao', 'pessoas_sp', 'turma_a', 'turma_b']);
  });

  it('gives each tracked person the story\'s arrangement, from the hire', async () => {
    const schedules = new Map((await workingTimeCatalogue(ctx, {})).schedules.map(item => [item.currentVersionId, item.code]));
    const crews = new Map((await workingTimeCatalogue(ctx, {})).crews.map(item => [item.id, item.code]));
    const read = async (key: string) => {
      const value = await of(key);
      return value ? { schedule: schedules.get(value.scheduleVersionId), crew: value.crewId ? crews.get(value.crewId) : null, mode: value.controlMode } : null;
    };
    expect(await read('relationship:developer')).toEqual({ schedule: 'flexivel_tecnologia', crew: null, mode: 'punch' });
    expect(await read('relationship:operator-night')).toEqual({ schedule: 'fabrica_noite_6x1', crew: 'turma_b', mode: 'punch' });
    expect(await read('relationship:maintenance-technician')).toEqual({ schedule: 'manutencao_12x36', crew: 'manutencao', mode: 'punch' });
    expect(await read('relationship:maintenance-technician-acting')).toEqual({ schedule: 'escritorio_44h', crew: null, mode: 'exempt' });
    expect(await read('relationship:marketing-coordinator')).toEqual({ schedule: 'escritorio_44h', crew: null, mode: 'exempt' });
    expect(await read('relationship:apprentice')).toEqual({ schedule: 'aprendiz_20h', crew: null, mode: 'punch' });
    expect(await of('relationship:maintenance-technician')).toMatchObject({ regimeBasis: { kind: 'acceptance' } });
    expect(await of('relationship:contractor-developer')).toBeNull();
  });

  it('expects a night shift that ends the next morning and a 12x36 that alternates', async () => {
    const from = LocalDate.addDays(s.anchor, 1 - LocalDate.dayOfWeek(s.anchor));
    const to = LocalDate.addDays(from, 6);
    const night = await expectedDays(ctx, { relationshipIds: [s.relationship('relationship:operator-night').id], from, to });
    expect(night.filter(item => item.kind === 'work').length + night.filter(item => item.kind === 'holiday').length).toBeGreaterThanOrEqual(5);
    const worked = night.find(item => item.kind === 'work')!;
    expect(worked.contractualSeconds).toBe(6 * 3600 + 20 * 60);
    expect(LocalDate.compare(worked.segments.at(-1)!.to.slice(0, 10) as LocalDate, worked.date)).toBe(1);
    const maintenance = await expectedDays(ctx, { relationshipIds: [s.relationship('relationship:maintenance-technician').id], from, to });
    const kinds = maintenance.map(item => item.kind);
    expect(kinds.filter(kind => kind === 'work').length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < kinds.length; index++) expect(kinds[index] === 'work' && kinds[index - 1] === 'work').toBe(false);
  });

  it('shows the coordinator without evidence of the exemption on the Time tab', async () => {
    const viewer = await t.asUser({ id: 'demo-time-viewer' }, { permissions: ['huvela.time.view'] });
    await grantFor(t, viewer, { capabilities: ['huvela.time.view'] });
    const viewerCtx = createContext({ host: { session: viewer.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const coordinator = s.relationship('relationship:marketing-coordinator');
    const view = await timeTab(viewerCtx, { personId: coordinator.personId, date: s.anchor });
    expect(view.relationships[0]).toMatchObject({ current: { controlMode: 'exempt', hasControlBasis: false } });
    expect(view.relationships[0]!.warnings).toContainEqual(expect.objectContaining({ code: 'control_basis_missing', severity: 'warn' }));
  });
});
