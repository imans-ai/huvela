/**
 * The `pay` elements and `payroll` share of the demo story: the processors with their codes, the
 * starter Pay Elements with two classifications left proposed, last month's Indústria run handed
 * off, its result accepted, its statements published and the run closed, Logística's return in the
 * matching queue with a file in quarantine, and this month's run open with an exception whose
 * classification blocks it (the cast answers the People port).
 */
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { pendingClassifications } from '../../../server/areas/pay';
import { engagements, runBoard, runFindings, runPackages, runResults } from '../../../server/areas/payroll';
import { payrollStatement, payrollStatementQuestion } from '../../../server/areas/payroll/schema';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerProcessingDeclarations(privacyDeclarations);
  // Load the reference defaults before granting the demo personas' profiles.
  for (const { module, defaults } of moduleDefaults) {
    if (defaults) registerDefaults(module, defaults);
  }
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const modules = new Set([
    'structure', 'country', 'rules', 'periods', 'calendar', 'catalog', 'documents', 'approvals',
    'access', 'import', 'custom-fields', 'org', 'people', 'pay', 'timeclock', 'notifications', 'time-off', 'worktime', 'payroll',
  ]);
  // No benefits inputs are needed for the Payroll scenarios asserted below.
  const seeds = demoSeeds.filter(entry => modules.has(entry.module) || entry.module === 'benefits')
    .map(entry => entry.module === 'benefits' ? { ...entry, demo: null } : entry);
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 1_500_000); // The Worktime dependency seeds and closes the prior period before Payroll.

describe('the demo\'s payroll', () => {
  it('engages a processor for every Legal Entity, an ended one kept with its codes', async () => {
    const rows = await engagements(ctx, {});
    for (const entity of s.legalEntities) expect(rows.some(row => row.legalEntityId === entity.id)).toBe(true);
    const industria = s.legalEntity('legal-entity:taruvel-industria');
    expect(rows.filter(row => row.legalEntityId === industria.id)).toHaveLength(2);
  });

  it('leaves two classifications of the starter set proposed in each Brazilian Legal Entity', async () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria');
    const codes = (await pendingClassifications(ctx, { legalEntityId: industria.id })).map(item => item.elementCode).sort();
    expect(codes).toEqual(['award', 'worker_credit_instalment']);
  });

  it('holds last month\'s run closed with its package and published statements, and this month\'s open with a finding that cannot be waived', async () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria');
    const runs = await runBoard(ctx, { legalEntityId: industria.id });
    const closed = runs.find(run => run.state === 'closed');
    const open = runs.find(run => run.state === 'open');
    expect(closed).toMatchObject({ publication: 'complete', payment: 'confirmed' });
    expect(open).toBeDefined();
    const packages = await runPackages(ctx, { runId: closed!.id });
    expect(packages.packages).toEqual([expect.objectContaining({ revision: 1, state: 'ready', dispatches: [expect.objectContaining({ recipient: 'Contábil Aroeira' })] })]);
    const findings = await runFindings(ctx, { runId: open!.id });
    expect(findings.findings.some(finding => finding.blocking && !finding.waivable)).toBe(true);
  });
});

describe('the demo\'s statements', () => {
  it('publishes last month\'s Indústria statements to their Persons, and keeps one question answered and one open', async () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria');
    const closed = (await runBoard(ctx, { legalEntityId: industria.id })).find(run => run.state === 'closed')!;
    const counts = await t.db.select({ state: payrollStatement.state }).from(payrollStatement).where(eq(payrollStatement.runId, closed.id));
    expect(counts.length).toBeGreaterThan(5);
    expect(counts.every(row => row.state === 'published')).toBe(true);
    const questions = await t.db.select({ state: payrollStatementQuestion.state }).from(payrollStatementQuestion).where(eq(payrollStatementQuestion.runId, closed.id));
    expect(questions.map(row => row.state).sort()).toEqual(['answered', 'open']);
  });

  it('leaves Logística\'s return in the matching queue with one file in quarantine', async () => {
    const logistica = s.legalEntity('legal-entity:taruvel-logistica');
    const received = (await runBoard(ctx, { legalEntityId: logistica.id })).find(run => run.state === 'result_received')!;
    expect(received).toBeDefined();
    const [version] = await runResults(ctx, { runId: received.id });
    expect(version!.matches.filter(match => match.state === 'quarantined')).toHaveLength(1);
    expect(version!.matches.some(match => match.state === 'proposed')).toBe(true);
    expect(version!.blockers).toEqual(expect.arrayContaining(['quarantine_pending', 'matches_unconfirmed', 'variances_open']));
  });
});
