/**
 * The headcount trend of the relationships core: active Employment Relationships at each month end
 * of the last twelve months (the current month at today), counted over the status Timeline's
 * projected dates, inside the viewer's population, and HR's Home card that shows it only when there
 * is something to count.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmRelationship, createPerson, draftRelationship, headcountByMonth, peoplePortAdapter } from '../../../server/areas/people';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import type { Id } from '../../../server/kernel/ids';
import { homeCards } from '../../../server/kernel/nav';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, testLegalEntities } from '../../support';
import { placementFacts, testEstablishment } from './placement';

const day = (text: string) => LocalDate.parse(text);
let names = 0;

afterEach(() => {
  vi.restoreAllMocks();
});

async function world() {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
  const [first, second] = await testLegalEntities(t, 2);
  const hire = async (legalEntityId: Id, start: string, options: { confirm?: boolean } = {}): Promise<Id> => {
    names += 1;
    const person = await createPerson(t.ctx, { civilIdentity: { legalName: `Otávio Brandão ${names}`, givenNames: 'Otávio', familyNames: `Brandão ${names}`, birthDate: day('1990-05-06') } });
    const facts = await placementFacts(t, legalEntityId, { work_setting: { establishmentId: await testEstablishment(t, legalEntityId), arrangement: 'on_site' } });
    const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: day(start), contractTerms: {}, facts });
    expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
    if (options.confirm !== false) await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    return drafted.relationship.id;
  };
  /** Arranges the projected last day the status Timeline would keep after a termination. */
  const endOn = async (relationshipId: Id, last: string) => {
    await t.db.update(peopleRelationship).set({ endDate: day(last) }).where(eq(peopleRelationship.id, relationshipId));
  };
  return { t, first: first!, second: second!, hire, endOn };
}

const series = async (t: TestContext) => (await headcountByMonth(t.ctx, {})).points.map(point => [point.month, point.on, point.active]);

describe('the headcount trend', () => {
  it('counts active relationships at each month end, and the current month at today', async () => {
    const { t, first, second, hire, endOn } = await world();
    await hire(first, '2020-01-02');
    await hire(second, '2026-03-31');
    await hire(first, '2026-04-01');
    const leaver = await hire(first, '2024-06-03');
    await endOn(leaver, '2026-07-31');
    await hire(first, '2026-12-01');
    await hire(first, '2026-02-01', { confirm: false });

    expect(await series(t)).toEqual([
      ['2025-12', '2025-12-31', 2],
      ['2026-01', '2026-01-31', 2],
      ['2026-02', '2026-02-28', 2],
      ['2026-03', '2026-03-31', 3],
      ['2026-04', '2026-04-30', 4],
      ['2026-05', '2026-05-31', 4],
      ['2026-06', '2026-06-30', 4],
      ['2026-07', '2026-07-31', 4],
      ['2026-08', '2026-08-31', 3],
      ['2026-09', '2026-09-30', 3],
      ['2026-10', '2026-10-31', 3],
      ['2026-11', '2026-11-14', 3],
    ]);
    expect((await headcountByMonth(t.ctx, {})).today).toBe('2026-11-14');
  });

  it('counts only the relationships in the viewer\'s population', async () => {
    const { t, first, second, hire } = await world();
    await hire(first, '2020-01-02');
    await hire(second, '2020-01-02');
    await hire(second, '2021-01-04');
    const firstOnly = await t.asUser({ id: 'hr-first' }, { permissions: ['huvela.people.manage'] });
    await grantFor(t, firstOnly, { capabilities: ['huvela.people.manage'], legalEntityIds: [first] });
    expect((await series(firstOnly)).every(([, , active]) => active === 1)).toBe(true);
    const nobody = await t.asUser({ id: 'hr-none' }, { permissions: ['huvela.people.manage'] });
    expect((await series(nobody)).every(([, , active]) => active === 0)).toBe(true);
  });

  it('gives HR the Home card with the series, and no card on an empty Organization', async () => {
    const { t, first, hire } = await world();
    const card = async (who: TestContext) => (await homeCards(who.ctx, {})).cards.find(item => item.id === 'people.headcount-trend');
    expect(await card(t)).toBeUndefined();
    await hire(first, '2026-01-05');
    const shown = await card(t);
    expect(shown?.data).toMatchObject({ today: '2026-11-14' });
    const points = (shown?.data as { points: { month: string; active: number }[] }).points;
    expect(points).toHaveLength(12);
    expect(points[0]).toMatchObject({ month: '2025-12', active: 0 });
    expect(points[11]).toMatchObject({ month: '2026-11', active: 1 });
    const viewer = await t.asUser({ id: 'viewer' }, { permissions: ['huvela.people.view'] });
    expect(await card(viewer)).toBeUndefined();
  });
});
