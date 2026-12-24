/**
 * The demo share of the `treatment` group: loaded with the story's seeds that `worktime` needs, as
 * the development middleware runs them, it holds a Treatment Request in each state, an HR inclusion
 * applied and contested, a Contest answered, a Declared Time waiting and one applied, and a bulk
 * Justification for a kiosk outage; requests that wait have their Approval Case, and the applied
 * treatment reaches the stored Day Results.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { worktimeDayResult } from '../../../server/areas/worktime/results/schema';
import {
  worktimeContest, worktimeDeclaredTime, worktimeJustification, worktimeTreatmentRequest,
} from '../../../server/areas/worktime/treatment/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { type DemoSeedEntry, loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let s: ReturnType<typeof bindStory>;

/** The seed of a module and of every module it depends on, so the story loads only what the module needs. */
function seedsUpTo(module: string): readonly DemoSeedEntry[] {
  const wanted = new Set<string>();
  const visit = (name: string) => {
    if (wanted.has(name)) return;
    wanted.add(name);
    for (const dependency of demoSeeds.find(entry => entry.module === name)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit(module);
  return demoSeeds.filter(entry => wanted.has(entry.module));
}

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx: Context = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: seedsUpTo('worktime') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 900_000);

const org = () => t.organization.id;

describe('the loaded demo', () => {
  it('holds a Treatment Request in each state, and those that wait have their Approval Case', async () => {
    const requests = await t.db.select().from(worktimeTreatmentRequest).where(eq(worktimeTreatmentRequest.organizationId, org()));
    expect([...new Set(requests.map(row => row.state))].sort()).toEqual(['applied', 'draft', 'needs_revision', 'rejected', 'requested', 'superseded', 'withdrawn']);
    expect(requests.filter(row => row.state === 'requested').every(row => row.approvalCaseId !== null)).toBe(true);
    expect(requests.find(row => row.id === s.id('worktime:treatment:hr-applied'))).toMatchObject({ state: 'applied', origin: 'hr' });
    expect(requests.find(row => row.id === s.id('worktime:treatment:superseded'))).toMatchObject({ supersededBy: s.id('worktime:treatment:approved') });
  });

  it('holds an open Contest of an HR inclusion and an answered one, a Declared Time waiting and one applied, and a bulk Justification', async () => {
    const contests = await t.db.select().from(worktimeContest).where(eq(worktimeContest.organizationId, org()));
    expect(contests.map(row => row.state).sort()).toEqual(['open', 'partly_upheld']);
    const declared = await t.db.select().from(worktimeDeclaredTime).where(eq(worktimeDeclaredTime.organizationId, org()));
    expect(declared.map(row => row.state).sort()).toEqual(['applied', 'requested']);
    const bulk = await t.db.select().from(worktimeJustification)
      .where(and(eq(worktimeJustification.organizationId, org()), eq(worktimeJustification.batchId, s.id('worktime:treatment:bulk:kiosk-outage'))));
    expect(bulk.length).toBeGreaterThan(0);
    expect(bulk.every(row => row.appliedAt !== null && row.reasonCode === 'system_outage')).toBe(true);
  });

  it('computes the applied treatment into the stored Day Results', async () => {
    const applied = (await t.db.select().from(worktimeTreatmentRequest).where(eq(worktimeTreatmentRequest.id, s.id('worktime:treatment:hr-applied'))))[0]!;
    const [result] = await t.db.select().from(worktimeDayResult).where(and(
      eq(worktimeDayResult.organizationId, org()),
      eq(worktimeDayResult.relationshipId, applied.relationshipId),
      eq(worktimeDayResult.operationalDay, applied.operationalDay),
      eq(worktimeDayResult.isCurrent, true),
    ));
    expect(result?.content.marks.some(mark => mark.source === 'included')).toBe(true);
    expect(result?.content.findings.map(item => item.kind)).toContain('open_contest');
  });
});
