import { expect, it } from 'vitest';
import { demo as persons } from '../../../server/areas/people/identity/persons/demo';
import { demo as management } from '../../../server/areas/people/management/demo';
import { demo as relationships } from '../../../server/areas/people/relationships/core/demo';
import { demo as candidacies } from '../../../server/areas/recruiting/candidacies/demo';
import { recruitingInsights } from '../../../server/areas/recruiting';
import { demo as configuration } from '../../../server/areas/recruiting/configuration/demo';
import { defaults as recruitingDefaults } from '../../../server/areas/recruiting/defaults';
import { demo as messages } from '../../../server/areas/recruiting/messages/demo';
import { demo as openings } from '../../../server/areas/recruiting/openings/demo';
import { demo as requisitions } from '../../../server/areas/recruiting/requisitions/demo';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { catalogue, evaluateBoard, REFUSED_CLASSES } from '../../../server/kernel/analytics';
import { factSourceOf } from '../../../server/kernel/analytics/registry';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor } from '../../support';

it('registers five coded facts and six aggregate-only reports', async () => {
  const t = await createTestContext({ permissions: 'all' });
  for (const name of ['candidacy', 'transition', 'interview', 'offer', 'requisition_slot']) {
    const fact = factSourceOf(`recruiting.${name}_fact`);
    expect(fact).not.toBeNull();
    const refused: readonly string[] = [...REFUSED_CLASSES, 'candidate_pay'];
    expect(Object.values(fact!.columns).every(({ dataClass }) => !refused.includes(dataClass))).toBe(true);
    if (name !== 'requisition_slot') {
      await expect(fact!.rows(t.ctx, {
        scope: { kind: 'organization' }, period: { from: LocalDate.parse('2026-10-01'), to: LocalDate.parse('2026-10-31') },
        relationshipIds: [], personIds: [], asKnownAt: null, dimensions: [], filters: {},
      })).rejects.toMatchObject({ code: 'unsupported' });
    }
  }
  const catalogueView = await catalogue(t.ctx, {});
  expect(catalogueView.releasedCells.filter(({ owner }) => owner === 'recruiting').map(({ code }) => code)).toEqual([
    'recruiting.offer_acceptance', 'recruiting.requisition_ageing', 'recruiting.source_effectiveness',
    'recruiting.stage_conversion', 'recruiting.time_to_fill', 'recruiting.time_to_hire',
  ]);
  const board = await evaluateBoard(t.ctx, { code: 'recruiting.insights', on: LocalDate.parse('2026-10-31') });
  expect(board.tiles).toHaveLength(6);
  expect(board.tiles.every(tile => tile.kind === 'error' && tile.error.code === 'no_access')).toBe(true);
  expect(await recruitingInsights(t.ctx, {})).toEqual({ kind: 'no_scope' });
  const viewer = await t.asUser({ id: 'viewer', name: 'Viewer' }, { permissions: [] });
  await expect(recruitingInsights(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
});

it('counts the demo applications without including the confidential finance opening', async () => {
  registerDefaults('access', accessDefaults);
  if (recruitingDefaults) registerDefaults('recruiting', recruitingDefaults);
  const t = await createTestContext({ permissions: 'all' });
  const ctx = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const foundation = new Set(['structure', 'org', 'documents', 'access', 'country', 'catalog', 'rules', 'approvals', 'custom-fields', 'import']);
  const unregister = registerProcessingDeclarations(privacyDeclarations);
  try {
    const loaded = await loadDemo(ctx, { seeds: demoSeeds.map((entry) => {
      if (entry.module === 'people') return { module: 'people', demo: { dependsOn: ['structure', 'org', 'access', 'documents', 'approvals'], async seed(ctx, story) {
        for (const part of [persons, relationships, management]) await part.seed(ctx, story);
      } } };
      if (entry.module === 'recruiting') return { ...entry, demo: { dependsOn: ['people'], async seed(ctx, story) {
        for (const part of [configuration, requisitions, openings, messages, candidacies]) await part.seed(ctx, story);
      } } };
      return foundation.has(entry.module) ? entry : { ...entry, demo: null };
    }) });
    if (loaded.status !== 'loaded') throw new Error(`Could not load the recruiting demo: ${loaded.status}`);
    await grantFor(t, t, { capabilities: ['huvela.recruiting.insights_view'], dataClasses: ['recruitment'] });
    expect(await recruitingInsights(t.ctx, {})).toMatchObject({ kind: 'report', funnel: expect.any(Array) });
    const board = await evaluateBoard(t.ctx, { code: 'recruiting.insights', on: loaded.anchor });
    expect(board.tiles.filter(tile => tile.kind === 'error')).toEqual([]);
    expect(board.tiles.find(tile => tile.key === 'source_effectiveness')).toMatchObject({ kind: 'released', cells: { cells: expect.arrayContaining([
      expect.objectContaining({ coordinates: { source: 'applied', measure: 'candidacies' }, value: 22 }),
    ]) } });
  }
  finally {
    unregister();
  }
}, 120_000);
