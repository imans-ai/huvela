/**
 * Who reads and writes what of balances and requests, as data: the worker reads their own balance
 * and requests through the area's `huvela.time_off.request`; their line manager reads the report's
 * requests and away dates, the type only where it shows; a colleague reads neither; HR reads
 * through a Grant; nobody reads across Organizations. Then the shared access cases of the routes.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import balancesRoute from '../../../server/api/huvela/ui/time-off/balances.get';
import meRoute from '../../../server/api/huvela/ui/time-off/me.get';
import requestRoute from '../../../server/api/huvela/ui/time-off/requests/[requestId].get';
import teamRoute from '../../../server/api/huvela/ui/time-off/team.get';
import { balances, draftRequest, giveNotice, myTimeOff, reconcile, requestDetail, teamTimeOff } from '../../../server/areas/time-off';
import { recordOpeningBalance } from '../../../server/areas/time-off/entitlements/opening';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { describeAccessCases, grantFor, testLegalEntities } from '../../support';
import type { TestContext } from '../../support';
import { ANNUAL_LEAVE, REQUEST, VIEW, type World, companyPolicy, day, hire, self, settle, world } from './world';

afterEach(() => {
  vi.clearAllMocks();
});

type Viewer = 'self' | 'manager' | 'colleague' | 'hr' | 'hr_other_entity';

interface Expected {
  /** The worker's balance, through their own view or HR's read. */
  readonly balance: 'own' | 'granted' | 'refused';
  /** The pending request of annual leave (type shown) and the notice of sickness (dates only). */
  readonly request: 'typed' | 'refused';
  readonly notice: 'typed' | 'dates_only' | 'refused';
  /** The report as the team view lists them. */
  readonly team: 'listed' | 'nobody';
}

const CASES: Readonly<Record<Viewer, Expected>> = {
  self: { balance: 'own', request: 'typed', notice: 'dates_only', team: 'nobody' },
  manager: { balance: 'refused', request: 'typed', notice: 'dates_only', team: 'listed' },
  colleague: { balance: 'refused', request: 'refused', notice: 'refused', team: 'nobody' },
  hr: { balance: 'granted', request: 'typed', notice: 'dates_only', team: 'nobody' },
  hr_other_entity: { balance: 'refused', request: 'refused', notice: 'refused', team: 'nobody' },
};

let w: World;
let worker: { id: Id; personId: Id };
let requestId: Id;
let noticeId: Id;
const viewers = new Map<Viewer, TestContext>();

beforeAll(async () => {
  w = await world();
  await companyPolicy(w);
  const manager = await hire(w);
  worker = await hire(w, { managerId: manager.id });
  const colleague = await hire(w, { managerId: manager.id });
  await settle(w);
  await reconcile(w.t.ctx, { relationshipId: worker.id });
  const workerUser = await self(w, worker, 'access-worker');
  requestId = (await draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2026-12-07'), endsOn: day('2026-12-08'), dayPart: 'full' }], submit: true })).id;
  noticeId = (await giveNotice(workerUser.ctx, { absenceTypeCode: 'generic.sickness', periods: [{ startsOn: day('2026-11-16'), endsOn: day('2026-11-17'), dayPart: 'full' }] })).id;

  viewers.set('self', workerUser);
  viewers.set('manager', await self(w, manager, 'access-manager'));
  viewers.set('colleague', await self(w, colleague, 'access-colleague'));
  const hr = await w.t.asUser({ id: 'access-hr' }, { permissions: [VIEW, REQUEST] as never });
  await grantFor(w.t, hr, { capabilities: [VIEW], dataClasses: ['directory', 'employment', 'time'], legalEntityIds: [w.lisbon] });
  viewers.set('hr', hr);
  const elsewhere = await w.t.asUser({ id: 'access-hr-elsewhere' }, { permissions: [VIEW, REQUEST] as never });
  await grantFor(w.t, elsewhere, { capabilities: [VIEW], legalEntityIds: [w.brazil] });
  viewers.set('hr_other_entity', elsewhere);
});

const viewer = (key: Viewer) => viewers.get(key)!;

async function detail(key: Viewer, id: Id): Promise<'typed' | 'dates_only' | 'refused'> {
  const read = await requestDetail(viewer(key).ctx, { requestId: id }).then(found => found, (error: unknown) => error);
  if (HuvelaError.is(read, 'not_found')) return 'refused';
  if (read instanceof Error) throw read;
  const found = read as Awaited<ReturnType<typeof requestDetail>>;
  return found.type ? 'typed' : 'dates_only';
}

describe.each(Object.entries(CASES) as [Viewer, Expected][])('what %s gets', (key, expected) => {
  it('of the worker\'s balance', async () => {
    if (expected.balance === 'own') {
      const mine = await myTimeOff(viewer(key).ctx, {});
      expect(mine.relationships[0]?.balances[0]).toMatchObject({ absenceTypeCode: ANNUAL_LEAVE, total: { reserved: '2', available: '20' } });
      return;
    }
    const read = await balances(viewer(key).ctx, { relationshipId: worker.id }).then(found => found, (error: unknown) => error);
    if (expected.balance === 'granted') {
      expect((read as Awaited<ReturnType<typeof balances>>).types[0]).toMatchObject({ absenceTypeCode: ANNUAL_LEAVE });
      return;
    }
    const refused = HuvelaError.is(read, 'no_permission') || HuvelaError.is(read, 'no_access') || (read as Awaited<ReturnType<typeof balances>>).types?.length === 0;
    expect(refused, JSON.stringify(read)).toBe(true);
  });

  it('of the request and the notice', async () => {
    expect(await detail(key, requestId)).toBe(expected.request);
    expect(await detail(key, noticeId)).toBe(expected.notice);
  });

  it('of the team', async () => {
    const team = await teamTimeOff(viewer(key).ctx, { from: day('2026-11-16'), to: day('2026-12-31') });
    const listed = team.members.some(member => member.relationshipId === worker.id);
    expect(listed).toBe(expected.team === 'listed');
    if (!listed) return;
    expect(team.pending.map(item => [item.id, item.type?.code ?? null])).toEqual([[requestId, ANNUAL_LEAVE]]);
    expect(team.away.filter(item => item.relationshipId === worker.id).map(item => item.type)).toEqual([null]);
  });
});

describe('a pre-hire', () => {
  it('neither asks for time off nor reads a balance: the capability is open to workers only', async () => {
    const future = await hire(w, { start: '2027-02-01' });
    await settle(w);
    const user = await self(w, future, 'access-pre-hire');
    expect((await myTimeOff(user.ctx, {})).relationships).toEqual([]);
    await expect(draftRequest(user.ctx, { relationshipId: future.id, absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2027-02-08'), endsOn: day('2027-02-08'), dayPart: 'full' }] }))
      .rejects.toMatchObject({ code: 'no_access' });
  });
});

/** An opening lot of the annual-leave type for a relationship of the matrix (the generic pack). */
async function arrangeLot(t: TestContext, subject?: { relationshipId: Id; personId: Id }) {
  const relationship = subject ?? await (async () => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Pessoa com Saldo', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  })();
  await recordOpeningBalance(t.ctx, {
    relationshipId: relationship.relationshipId,
    absenceTypeCode: ANNUAL_LEAVE,
    quantity: '3',
    earnFrom: day('2025-01-01'),
    earnTo: day('2025-12-31'),
    useBy: day('2026-12-31'),
    expiresOn: null,
    importRunId: relationship.relationshipId,
  });
  return relationship;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/balances',
  route: balancesRoute,
  arrange: async t => ({ query: { relationshipId: (await arrangeLot(t)).relationshipId } }),
  anotherOrganization: (response) => {
    expect(response.status).toBe(404);
  },
  population: {
    capability: VIEW,
    expect: 'absent',
    arrange: async (t, subject) => {
      const lot = await arrangeLot(t, subject);
      return { request: { query: { relationshipId: lot.relationshipId } }, markers: [ANNUAL_LEAVE] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/me',
  route: meRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toMatchObject({ linked: false, relationships: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/team',
  route: teamRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toMatchObject({ hasReports: false, members: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/requests/[requestId]',
  route: requestRoute,
  arrange: async (t) => {
    const lot = await arrangeLot(t);
    const asked = await draftRequest(t.ctx, { relationshipId: lot.relationshipId, absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2026-12-07'), endsOn: day('2026-12-07'), dayPart: 'full' }] });
    return { params: { requestId: asked.id } };
  },
  population: {
    capability: VIEW,
    arrange: async (t, subject) => {
      await arrangeLot(t, subject);
      const asked = await draftRequest(t.ctx, { relationshipId: subject.relationshipId, absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2026-12-07'), endsOn: day('2026-12-07'), dayPart: 'full' }] });
      return { request: { params: { requestId: asked.id } }, markers: [asked.id, subject.relationshipId] };
    },
  },
});
