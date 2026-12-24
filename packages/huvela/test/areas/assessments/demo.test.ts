/**
 * The `assessments` area's share of the demo story: the shipped instrument offered in English after
 * a fictional review marked as demo, a fictional professional and Brazil classification marked as
 * demo, two people with results, and one share to "my manager". The whole story is loaded as the
 * development middleware loads it (the cast answers the people port); the personas read their own
 * through the entry point.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ASSESSMENTS_APPLY, ASSESSMENTS_USE, SHIPPED_CODE, campaigns, catalogue, instruments, myApplications, myResult, professionalWorklist, professionals, sharedResult, sharedWithMe } from '../../../server/areas/assessments';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { PERSONA_USER_PREFIX } from '../../../server/kernel/access';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext } from '../../support';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';

let t: TestContext;
let ctx: Context;
let undoDefaults: (() => void) | undefined;
afterAll(() => undoDefaults?.());

/** A persona's own context: their Host User, holding the assessments Permission, over the cast. */
async function persona(key: string): Promise<Context> {
  const user = await t.asUser({ id: `${PERSONA_USER_PREFIX}${key}` }, { permissions: key === 'administrator' ? [ASSESSMENTS_USE, ASSESSMENTS_APPLY] : [ASSESSMENTS_USE] });
  return createContext({ host: { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

beforeAll(async () => {
  undoDefaults = registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('assessments') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
}, 300_000);

describe('the demo\'s assessments', () => {
  it('offer the shipped instrument in English only, after a review and a Brazil classification marked as demo', async () => {
    const shipped = (await instruments(ctx, {})).find(item => item.code === SHIPPED_CODE)!;
    expect(shipped.state).toBe('available');
    expect(shipped.gates.offeredLocales).toEqual(['en']);
    expect(shipped.gates.reviews).toEqual([expect.objectContaining({ locale: 'en', demo: true })]);
    expect(shipped.gates.classifications).toEqual([expect.objectContaining({ country: 'BR', status: 'not_psychological_test', demo: true })]);
    expect((await professionals(ctx, {})).map(item => item.number)).toEqual(['00000-DEMO']);
  });

  it('hold two people with results, one shared with the operator\'s manager', async () => {
    const employee = await persona('employee');
    const manager = await persona('manager');
    const [own] = await myApplications(employee, {});
    expect(own).toMatchObject({ state: 'completed', locale: 'en', result: { state: 'available', old: false } });
    const view = await myResult(employee, { resultId: own!.result!.id });
    expect(view.factors).toHaveLength(5);
    expect(view.shares).toEqual([expect.objectContaining({ toManager: true, state: 'active' })]);
    const [managerOwn] = await myApplications(manager, {});
    expect(managerOwn?.result?.state).toBe('available');
    const [received] = await sharedWithMe(manager, {});
    expect(received).toMatchObject({ toManager: true });
    expect((await sharedResult(manager, { shareId: received!.shareId })).factors).toHaveLength(5);
    expect((await catalogue(employee, {}))[0]).toMatchObject({ refusal: 'retake_too_soon' });
  });

  it('shows a campaign, a professional worklist and a named share for Cláudia', async () => {
    const administrator = await persona('administrator');
    expect(await campaigns(ctx, {})).toHaveLength(1);
    expect((await professionalWorklist(administrator, {})).map(row => row.state).sort()).toEqual(['completed', 'completed', 'offered']);
    expect(await sharedWithMe(administrator, {})).toMatchObject([{ toManager: false }]);
  });
});
