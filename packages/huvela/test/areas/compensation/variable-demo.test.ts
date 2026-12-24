import { expect, it } from 'vitest';
import { nominations } from '../../../server/areas/career';
import { demo as promotionDemo } from '../../../server/areas/career/promotions/demo';
import { awards, variableWorkspace } from '../../../server/areas/compensation';
import { demo } from '../../../server/areas/compensation/variable/demo';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, grantFor } from '../../support';

it('loads production goal awards and the submitted promotion pay proposal from the shared story', async () => {
  registerProcessingDeclarations(privacyDeclarations);
  for (const entry of moduleDefaults) registerDefaults(entry.module, entry.defaults);
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const dependencies = ['structure', 'rules', 'catalog', 'documents', 'approvals', 'access', 'org', 'people', 'goals'];
  const promotionDependencies = ['structure', 'catalog', 'documents', 'approvals', 'access', 'org', 'people', 'pay'];
  const needed = new Set<string>();
  const visit = (name: string) => {
    if (needed.has(name)) return;
    needed.add(name);
    demoSeeds.find(entry => entry.module === name)?.demo?.dependsOn.forEach(visit);
  };
  [...dependencies, ...promotionDependencies].forEach(visit);
  const seeds = demoSeeds.map((entry) => {
    if (entry.module === 'compensation') return { ...entry, demo: { ...demo, dependsOn: dependencies } };
    if (entry.module === 'career') return { ...entry, demo: { ...promotionDemo, dependsOn: promotionDependencies } };
    return needed.has(entry.module) ? entry : { module: entry.module, demo: null };
  });
  expect((await loadDemo(ctx, { seeds })).status).toBe('loaded');
  await grantFor(t, t, { capabilities: ['huvela.variable_pay.manage'] });
  await grantFor(t, t, { capabilities: ['huvela.career.promotions_manage'], dataClasses: ['employment', 'compensation'] });
  expect(await nominations(ctx, {})).toMatchObject([{ state: 'pending', pay: { amount: '12000.00', currency: 'BRL', payUnit: 'monthly' } }]);
  const workspace = await variableWorkspace(ctx, { spot: true });
  expect(workspace.plans.map(row => row.name)).toEqual(expect.arrayContaining(['Comissões de vendas', 'PLR — Produção Manaus', 'Bônus por meta de produção']));
  expect(workspace.awards.map(row => row.decision).sort()).toEqual(['approved', 'calculated']);
  for (const plan of workspace.plans) {
    const detail = await variableWorkspace(ctx, { planId: plan.id });
    expect(detail.versions[0]?.state).toBe('approved');
    const version = await variableWorkspace(ctx, { versionId: detail.versions[0]!.id });
    expect(version.runs).toHaveLength(1);
    if (plan.name === 'Bônus por meta de produção') {
      const lines = await awards(ctx, { runId: version.runs[0]!.id });
      expect(lines).toContainEqual(expect.objectContaining({ personName: 'Josué Tenório', amount: '800.0000', missing: [] }));
      expect(lines).toContainEqual(expect.objectContaining({ amount: null, missing: ['production'] }));
    }
  }
}, 180_000);
