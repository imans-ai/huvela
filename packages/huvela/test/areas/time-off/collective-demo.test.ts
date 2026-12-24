/**
 * The Collective Absence and Blackout Period share of the demo story: the Sales Blackout Period
 * over the last two weeks of the quarter, a warning for vacation, and the Manaus plant's collective
 * vacation of ten days from A+45, applied, with Cleide and Hélio excluded and the communications as
 * Formalities due at A+30. The story is loaded as the development middleware loads it, up to the
 * people area and then the time-off area.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { timeOffBlackoutPeriod, timeOffCollectiveAbsence, timeOffCollectiveMember, timeOffCollectivePeriod, timeOffFormality } from '../../../server/areas/time-off/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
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
  const upToPeople = demoSeeds.findIndex(entry => entry.module === 'people');
  const seeds = demoSeeds.filter((entry, index) => index <= upToPeople || entry.module === 'time-off');
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

describe('the demo\'s Blackout Period', () => {
  it('warns vacation requests in Sales over the last two weeks of the quarter', async () => {
    const rows = await t.db.select().from(timeOffBlackoutPeriod).where(eq(timeOffBlackoutPeriod.organizationId, t.organization.id));
    const { year, month } = LocalDate.parts(s.anchor);
    const end = LocalDate.endOfMonth(LocalDate.of(year, Math.ceil(month / 3) * 3, 1));
    expect(rows.filter(row => row.scopeId === s.unit('unit:sales').id)).toMatchObject([
      { scopeKind: 'unit', startsOn: LocalDate.addDays(end, -13), endsOn: end, effect: 'warn', categories: ['vacation'] },
    ]);
  });
});

describe('the demo\'s Collective Absence', () => {
  it('is the Manaus plant\'s ten days from A+45, applied, with the people away excluded', async () => {
    const [collective] = await t.db.select().from(timeOffCollectiveAbsence).where(eq(timeOffCollectiveAbsence.organizationId, t.organization.id));
    expect(collective).toMatchObject({ state: 'applied', scopeKind: 'establishments', typeCode: 'br.vacation' });
    const periods = await t.db.select().from(timeOffCollectivePeriod).where(eq(timeOffCollectivePeriod.collectiveAbsenceId, collective!.id));
    expect(periods.map(row => [row.startsOn, row.endsOn])).toEqual([[s.date({ days: 45 }), s.date({ days: 54 })]]);

    const members = await t.db.select().from(timeOffCollectiveMember).where(eq(timeOffCollectiveMember.collectiveAbsenceId, collective!.id));
    const outcome = (key: string) => members.find(row => row.relationshipId === s.relationship(key).id)?.outcome;
    expect(outcome('relationship:operator-on-sick-leave')).toBe('excluded');
    expect(outcome('relationship:maintenance-coordinator')).toBe('excluded');
    expect(members.filter(row => row.outcome === 'included').length).toBeGreaterThan(2);
  });

  it('opens the communications to the authority and the unions as Formalities due at A+30', async () => {
    const [collective] = await t.db.select().from(timeOffCollectiveAbsence).where(eq(timeOffCollectiveAbsence.organizationId, t.organization.id));
    const formalities = await t.db.select().from(timeOffFormality)
      .where(and(eq(timeOffFormality.organizationId, t.organization.id), eq(timeOffFormality.collectiveAbsenceId, collective!.id)));
    expect(formalities.length).toBeGreaterThanOrEqual(2);
    expect(formalities.filter(row => row.dueOn === s.date({ days: 30 })).length).toBeGreaterThanOrEqual(2);
  });
});
