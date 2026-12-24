/**
 * The changes share of the demo story: one amendment pending among the request states. The
 * marketing coordinator asks to move her approved request a week later; the amendment waits for her
 * manager on a real Approval Case, and the approved request stays in force. The story is loaded
 * with the seeds time off depends on, through the cast's people port.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { timeOffRequest, timeOffRequestPeriod } from '../../../server/areas/time-off/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { type Context, createContext } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

/** Time off's seed and every seed it depends on, so that a later module's seed does not stand in the way. */
function timeOffSeeds() {
  const byModule = new Map(demoSeeds.map(entry => [entry.module, entry]));
  const wanted = new Set<string>();
  const visit = (module: string) => {
    if (wanted.has(module)) return;
    wanted.add(module);
    for (const dependency of byModule.get(module)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit('time-off');
  return demoSeeds.filter(entry => wanted.has(entry.module));
}

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: timeOffSeeds() });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

const request = async (id: Id) => {
  const [row] = await t.db.select().from(timeOffRequest).where(and(eq(timeOffRequest.organizationId, t.organization.id), eq(timeOffRequest.id, id)));
  return row;
};
const periodsOf = (id: Id) => t.db.select().from(timeOffRequestPeriod).where(and(eq(timeOffRequestPeriod.organizationId, t.organization.id), eq(timeOffRequestPeriod.requestId, id)));

describe('the demo\'s amendment', () => {
  it('waits for the manager on its own case, a week after the approved request, which stays in force', async () => {
    const originalId = s.id('time-off:request:approved');
    const amendment = await request(s.id('time-off:request:amendment-pending'));
    expect(amendment).toMatchObject({ kind: 'amendment', state: 'pending', originalRequestId: originalId, requestedBy: 'self' });
    expect(amendment?.note).toMatch(/adiar/);
    expect(await request(originalId)).toMatchObject({ state: 'approved' });
    const [before] = await periodsOf(originalId);
    const [after] = await periodsOf(amendment!.id);
    expect(after?.startsOn).toBe(LocalDate.addDays(before!.startsOn, 7));
    const [opened] = await t.db.select().from(approvalCase).where(and(eq(approvalCase.organizationId, t.organization.id), eq(approvalCase.id, amendment!.approvalCaseId!)));
    expect(opened).toMatchObject({ requestType: 'time-off.amendment', state: 'pending' });
  });
});
