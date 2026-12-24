import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { benefitLapseReviews } from '../../../server/areas/benefits';
import { moduleDefaults } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { checkMetricFixtures, definition, evaluate } from '../../../server/kernel/analytics';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor } from '../../support';

it('seeds the ended life insurance coverage and reconciles its provider invoice', async () => {
  for (const { module, defaults } of moduleDefaults) {
    if (defaults) registerDefaults(module, defaults);
  }
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const modules = new Set(['structure', 'country', 'catalog', 'documents', 'approvals', 'access', 'custom-fields', 'import', 'org', 'people', 'benefits']);
  const seeds = demoSeeds.map(entry => modules.has(entry.module) ? entry : { ...entry, demo: null });
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`Demo not loaded: ${loaded.status}`);
  const invoice = await t.db.execute(sql`select reference from huvela.benefits_provider_invoice
    where organization_id = ${t.organization.id}`);
  expect(invoice.rows).toEqual([{ reference: 'TARUVEL-DEMO' }]);
  const provider = await t.db.execute(sql`select state from huvela.benefits_provider_file where organization_id = ${t.organization.id}`);
  expect(provider.rows).toEqual([{ state: 'prepared' }]);
  const continuation = await t.db.execute(sql`select state from huvela.benefits_continuation_offer where organization_id = ${t.organization.id}`);
  expect(continuation.rows).toEqual([{ state: 'needs_review' }]);
  await grantFor(t, t, { capabilities: ['huvela.insights.view', 'huvela.benefits.view'] });
  await expect(benefitLapseReviews(ctx, {})).resolves.toEqual([
    expect.objectContaining({ parameterKey: 'benefits.meal_daily_value', lapsedOn: LocalDate.addDays(loaded.anchor, -14), decision: null }),
  ]);
  const metric = 'benefits.benefit_cost';
  expect(await definition(ctx, { metric })).toMatchObject({ tier: 'sensitive', capability: 'huvela.benefits.view', drill: null });
  expect(await checkMetricFixtures(ctx, { on: loaded.anchor, metrics: [metric] })).toEqual([
    { metric, version: 1, expected: 16, actual: 16, matches: true },
  ]);
  const prior = LocalDate.addMonths(loaded.anchor, -2);
  await expect(evaluate(ctx, { metric, period: { from: LocalDate.startOfMonth(prior), to: LocalDate.endOfMonth(prior) }, granularity: 'month', scope: { kind: 'organization' } }))
    .rejects.toMatchObject({ code: 'unsupported' });
}, 300_000);
