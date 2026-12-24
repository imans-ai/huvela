/**
 * The Brazilian vacation share of the demo story: the long-serving employees' opening states,
 * Francisco's overdue lot programmed as an exception with its late days and its notice still to
 * issue, and Aline's split with days sold on HR's list, where confirming asks her Acceptance (the
 * demo loader cannot produce Documents). The whole story is loaded as the development middleware
 * loads it.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { timeOffProgrammingException, timeOffVacationOpening, timeOffVacationPeriod, timeOffVacationProgramming } from '../../../server/areas/time-off/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('time-off') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

describe('the demo\'s Brazilian vacation', () => {
  it('records an opening state for the long-serving employees, none for the Lisbon entity', async () => {
    const openings = await t.db.select().from(timeOffVacationOpening).where(eq(timeOffVacationOpening.organizationId, t.organization.id));
    expect(openings.length).toBeGreaterThan(5);
    expect(openings.every(row => row.regimeCode === 'br.clt_vacation')).toBe(true);
    const night = s.relationship('relationship:shift-leader-night');
    expect(openings.find(row => row.relationshipId === night.id)).toMatchObject({ daysTaken: 0 });
    const representative = s.relationship('relationship:europe-representative');
    expect(openings.some(row => row.relationshipId === representative.id)).toBe(false);
  });

  it('programs Francisco\'s overdue lot as a decided exception, with late days', async () => {
    const id = s.id('time-off:vacation:francisco-overdue');
    const [programming] = await t.db.select().from(timeOffVacationProgramming)
      .where(and(eq(timeOffVacationProgramming.organizationId, t.organization.id), eq(timeOffVacationProgramming.id, id)));
    expect(programming).toMatchObject({ door: 'employer', state: 'confirmed', noticeDocumentId: null, relationshipId: s.relationship('relationship:shift-leader-night').id });
    const periods = await t.db.select().from(timeOffVacationPeriod).where(eq(timeOffVacationPeriod.programmingId, id));
    expect(periods).toHaveLength(1);
    expect(periods[0]?.lateDays).toBeGreaterThan(0);
    const exceptions = await t.db.select().from(timeOffProgrammingException).where(eq(timeOffProgrammingException.programmingId, id));
    expect(exceptions.map(row => row.checkCode)).toContain('after_concession_deadline');
  });

  it('leaves Aline\'s split with days sold on HR\'s list, with the 13th advance when she asked for it', async () => {
    const id = s.id('time-off:vacation:aline-split');
    const [programming] = await t.db.select().from(timeOffVacationProgramming)
      .where(and(eq(timeOffVacationProgramming.organizationId, t.organization.id), eq(timeOffVacationProgramming.id, id)));
    expect(programming).toMatchObject({ state: 'awaiting_programming', soldDays: 10, door: 'employer' });
    const periods = await t.db.select().from(timeOffVacationPeriod).where(eq(timeOffVacationPeriod.programmingId, id));
    expect(periods.map(row => row.days).sort((a, b) => b - a)).toEqual([14, 6]);
  });
});
