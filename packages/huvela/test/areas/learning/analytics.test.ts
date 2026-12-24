import { expect, it } from 'vitest';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { catalogue, checkMetricFixtures, evaluateBoard, evaluationShape, registerDimension } from '../../../server/kernel/analytics';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor } from '../../support';

const learningMetrics = ['learning.training_hours', 'learning.training_completion', 'learning.mandatory_training_compliance', 'learning.approved_training_request_cost'];

it('registers the talent-area contracts and refuses protected and Guarded cuts of performance', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const entries = await catalogue(t.ctx, {});
  expect(entries.releasedCells.filter(({ owner }) => ['performance', 'goals'].includes(owner)).map(({ code }) => code)).toEqual([
    'goals.programme_stats', 'performance.distributions',
  ]);
  expect(entries.metrics.filter(({ owner }) => owner === 'learning').map(({ code }) => code)).toEqual([...learningMetrics].sort());
  expect([...entries.metrics, ...entries.releasedCells].some(({ owner }) => ['career', 'succession'].includes(owner))).toBe(false);
  const dimension = { code: 'test.protected', version: 1, subject: 'relationship', tier: 'sensitive', labelKey: 'test.label', supportsAsKnownAt: false, rows: async () => [] } as const;
  for (const dataClass of ['protected', 'talent', 'health_clinical', 'whistleblowing_identity', 'disciplinary'] as const) {
    expect(() => registerDimension({ ...dimension, dataClass })).toThrow(/never enters analytics/);
  }
  const on = LocalDate.parse('2026-10-31');
  for (const code of ['sex', 'sex_as_in_documents', 'race', 'age_band']) {
    const query = { period: { from: on, to: on }, granularity: 'total', scope: { kind: 'organization' } } as const;
    for (const metric of [...entries.metrics.filter(({ owner }) => owner === 'performance').map(({ code }) => code), 'performance.distributions']) {
      expect(() => evaluationShape({ ...query, metric, dimensions: [code] })).toThrow();
      expect(() => evaluationShape({ ...query, metric, filters: { [code]: ['any'] } })).toThrow();
    }
  }
});

it('matches the Learning fixtures and preserves the owner releases over the fictional demo', async () => {
  for (const { module, defaults } of moduleDefaults) {
    if (defaults) registerDefaults(module, defaults);
  }
  const unregister = registerProcessingDeclarations(privacyDeclarations);
  try {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const modules = new Set(['structure', 'country', 'catalog', 'documents', 'approvals', 'access', 'custom-fields', 'import', 'org', 'people', 'competencies', 'goals', 'performance', 'learning']);
    const loaded = await loadDemo(ctx, { seeds: demoSeeds.map(entry => modules.has(entry.module) ? entry : { ...entry, demo: null }) });
    if (loaded.status !== 'loaded') throw new Error(`Demo not loaded: ${loaded.status}`);
    await grantFor(t, t, { capabilities: ['huvela.insights.view', 'huvela.goals.manage', 'huvela.performance.view', 'huvela.learning.view', 'huvela.learning.compliance', 'huvela.learning.manage'] });
    expect(await checkMetricFixtures(ctx, { on: loaded.anchor, metrics: learningMetrics })).toEqual([
      { metric: 'learning.approved_training_request_cost', version: 1, expected: 0, actual: 0, matches: true },
      { metric: 'learning.mandatory_training_compliance', version: 1, expected: 1.923077, actual: 1.923077, matches: true },
      { metric: 'learning.training_completion', version: 1, expected: 2, actual: 2, matches: true },
      { metric: 'learning.training_hours', version: 1, expected: 4, actual: 4, matches: true },
    ]);
    const performance = await evaluateBoard(ctx, { code: 'performance.insights', on: loaded.anchor });
    expect(performance.tiles[0]).toMatchObject({ kind: 'released', cells: { cells: expect.arrayContaining([
      expect.objectContaining({ coordinates: expect.objectContaining({ measure: 'final_bands' }), state: 'suppressed', value: null }),
      expect.objectContaining({ coordinates: expect.objectContaining({ measure: 'participated' }), state: 'value', value: 8 }),
    ]) } });
    const goals = await evaluateBoard(ctx, { code: 'goals.insights', on: loaded.anchor });
    expect(goals.tiles[0]).toMatchObject({ kind: 'released', cells: { cells: expect.arrayContaining([
      expect.objectContaining({ coordinates: expect.objectContaining({ measure: 'eligible' }), state: 'value' }),
    ]) } });
  }
  finally {
    unregister();
  }
}, 300_000);
