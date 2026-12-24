/**
 * The recurring pay elements and employer records of the demo story: contractual recurring elements
 * on two Manaus hires (the function premium `worktime` reads as the function bonus), operational
 * lines with the Deduction Authorisations they rest on and a Payee, one account change approved by
 * the payroll approver and one waiting, the Tax Profile and declarations of a worker with a second
 * job, and the employer records. Loaded through the real runner with the `pay` seed and the seeds
 * it depends on, as the development middleware loads them (the cast answers the people port).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { accountRequests, authorisationList, declarations, employerSettings, payFacts, recurringList, taxAllocationFor } from '../../../server/areas/pay';
import { defaults as payDefaults } from '../../../server/areas/pay/defaults';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { type DemoSeedEntry, loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

/** The `pay` seed and every seed it depends on, directly or not. */
function payClosure(): readonly DemoSeedEntry[] {
  const byModule = new Map(demoSeeds.map(entry => [entry.module, entry]));
  const wanted = new Set<string>();
  const visit = (module: string) => {
    if (wanted.has(module)) return;
    wanted.add(module);
    for (const dependency of byModule.get(module)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit('pay');
  return demoSeeds.filter(entry => wanted.has(entry.module));
}

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  registerDefaults('access', accessDefaults);
  if (payDefaults) registerDefaults('pay', payDefaults);
  registerDefaults('payroll', payrollDefaults);
  registerDefaults('people', peopleDefaults);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: payClosure() });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.pay.view', 'huvela.pay.manage'] });
}, 300_000);

describe('the demo\'s pay records', () => {
  it('carries contractual elements on two Manaus hires, the function premium read as a share of base pay', async () => {
    const acting = s.relationship('relationship:maintenance-technician-acting');
    const lines = await recurringList(ctx, {});
    expect(lines.filter(line => line.channel === 'movement').map(line => line.elementCode).sort()).toEqual(['danger_premium', 'function_premium']);
    const facts = (await payFacts(ctx, { relationshipIds: [acting.id], from: s.anchor, to: s.anchor })).get(acting.id);
    expect(Number(facts?.fixedComponents.find(item => item.elementCode === 'function_premium')?.fraction)).toBe(0.4);
  });

  it('rests every operational deduction on an authorisation, a court order with its Payee', async () => {
    const lines = await recurringList(ctx, {});
    expect(lines.filter(line => line.channel === 'command').map(line => line.origin).sort()).toEqual(['court_order', 'government_instruction', 'manual']);
    const authorisations = await authorisationList(ctx, {});
    expect(authorisations.map(item => item.basis).sort()).toEqual(expect.arrayContaining(['court_order', 'government_instruction', 'individual_authorisation']));
    expect(authorisations.find(item => item.basis === 'court_order')?.payee?.name).toBeTruthy();
  });

  it('has one account change approved by someone else than the worker and one waiting', async () => {
    const requests = await accountRequests(ctx, {});
    expect(requests.map(item => item.state).sort()).toEqual(['approved', 'pending']);
    expect(requests.every(item => !item.onBehalf)).toBe(true);
  });

  it('keeps a second job\'s declarations, the employer settings and a Tax Allocation by Establishment', async () => {
    const worker = s.relationship('relationship:finance-assistant');
    const month = LocalDate.parse(`${s.anchor.slice(0, 7)}-01`);
    expect((await declarations(ctx, { relationshipIds: [worker.id], periodStart: month })).get(worker.id)).toHaveLength(1);
    const industria = s.legalEntity('legal-entity:taruvel-industria');
    expect((await employerSettings(ctx, { legalEntityId: industria.id })).map(item => item.scope)).toContain('establishment');
    const operator = s.relationship(s.persona('employee').relationshipKey);
    expect((await taxAllocationFor(ctx, { relationshipIds: [operator.id], date: s.anchor })).get(operator.id)?.source).toBe('establishment_default');
  });
});
