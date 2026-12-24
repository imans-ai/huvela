/**
 * Who reads what of Brazilian vacation, as data: the worker reads their own lots and programmings
 * on their page; their line manager reads a report's vacation and risks through the team lens; a
 * colleague reads none of it; HR reads the board through a Grant on the Legal Entity, and HR of
 * another Legal Entity does not; nobody reads across Organizations. Then the shared access cases of
 * the board's and the worker's routes.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import boardRoute from '../../../server/api/huvela/ui/time-off/vacation/board.get';
import meRoute from '../../../server/api/huvela/ui/time-off/vacation/me.get';
import { myVacation, programmingBoard, reconcile, vacationOf, vacationRisks } from '../../../server/areas/time-off';
import { timeOffEntitlementLot } from '../../../server/areas/time-off/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { type TestContext, describeAccessCases, grantFor } from '../../support';
import { REQUEST, VIEW, type Hired, type World, day, hire, self, settle, world } from './world';

afterEach(() => {
  vi.clearAllMocks();
});

type Viewer = 'self' | 'manager' | 'colleague' | 'hr' | 'hr_other_entity';

interface Expected {
  /** The worker's page (For me): their own lots, or someone else's page without the worker. */
  readonly page: 'own' | 'not_the_worker';
  /** The worker's vacation through the team lens (a worker reaches their own record; the team's risk list holds reports only). */
  readonly team: 'read' | 'refused';
  /** The programming board through the HR lens. */
  readonly board: 'row' | 'nobody';
}

const CASES: Readonly<Record<Viewer, Expected>> = {
  self: { page: 'own', team: 'read', board: 'nobody' },
  manager: { page: 'not_the_worker', team: 'read', board: 'nobody' },
  colleague: { page: 'not_the_worker', team: 'refused', board: 'nobody' },
  hr: { page: 'not_the_worker', team: 'refused', board: 'row' },
  hr_other_entity: { page: 'not_the_worker', team: 'refused', board: 'nobody' },
};

let w: World;
let worker: Hired;
const viewers = new Map<Viewer, TestContext>();

beforeAll(async () => {
  w = await world();
  const manager = await hire(w, { legalEntityId: w.brazil, start: '2024-03-04' });
  worker = await hire(w, { legalEntityId: w.brazil, start: '2024-03-04', managerId: manager.id });
  const colleague = await hire(w, { legalEntityId: w.brazil, start: '2024-03-04', managerId: manager.id });
  await settle(w);
  for (const hired of [manager, worker, colleague]) await reconcile(w.t.ctx, { relationshipId: hired.id });
  viewers.set('self', await self(w, worker, 'vacation-access-worker'));
  viewers.set('manager', await self(w, manager, 'vacation-access-manager'));
  viewers.set('colleague', await self(w, colleague, 'vacation-access-colleague'));
  const hr = await w.t.asUser({ id: 'vacation-access-hr' }, { permissions: [VIEW, REQUEST] as never });
  await grantFor(w.t, hr, { capabilities: [VIEW], dataClasses: ['directory', 'employment', 'time'], legalEntityIds: [w.brazil] });
  viewers.set('hr', hr);
  const elsewhere = await w.t.asUser({ id: 'vacation-access-hr-elsewhere' }, { permissions: [VIEW, REQUEST] as never });
  await grantFor(w.t, elsewhere, { capabilities: [VIEW], legalEntityIds: [w.lisbon] });
  viewers.set('hr_other_entity', elsewhere);
});

const viewer = (key: Viewer) => viewers.get(key)!;

async function outcome<T>(promise: Promise<T>): Promise<T | 'refused'> {
  const read = await promise.then(found => found, (error: unknown) => error);
  if (HuvelaError.is(read, 'not_found') || HuvelaError.is(read, 'no_access') || HuvelaError.is(read, 'no_permission')) return 'refused';
  if (read instanceof Error) throw read;
  return read as T;
}

describe.each(Object.entries(CASES) as [Viewer, Expected][])('what %s gets', (key, expected) => {
  it('on their own vacation page', async () => {
    const mine = await myVacation(viewer(key).ctx, {});
    const ids = mine.relationships.map(item => item.relationshipId);
    if (expected.page === 'own') {
      expect(ids).toEqual([worker.id]);
      const own = mine.relationships[0];
      expect(own?.status === 'supported' && own.lots.map(item => item.sequence)).toEqual([1, 2, 3]);
      return;
    }
    expect(ids).not.toContain(worker.id);
  });

  it('of the worker through the team lens', async () => {
    const read = await outcome(vacationOf(viewer(key).ctx, { relationshipId: worker.id, lens: 'team' }));
    expect(read === 'refused' ? 'refused' : 'read').toBe(expected.team);
    const risks = await outcome(vacationRisks(viewer(key).ctx, { lens: 'team' }));
    const listed = risks !== 'refused' && risks.items.some(item => item.relationshipId === worker.id);
    expect(listed).toBe(key === 'manager');
  });

  it('on the programming board', async () => {
    const board = await outcome(programmingBoard(viewer(key).ctx, { legalEntityId: w.brazil, from: day('2026-11-01'), to: day('2027-03-31'), lens: 'hr' }));
    const row = board === 'refused' ? undefined : board.rows.find(item => item.relationshipId === worker.id);
    expect(row ? 'row' : 'nobody').toBe(expected.board);
    if (row) expect(row.lots.map(item => item.sequence)).toEqual([1, 2, 3]);
  });
});

/** A statutory lot for a relationship of the matrix, written as the replay writes one. */
async function arrangeLot(t: TestContext, subject: { relationshipId: Id; personId: Id; legalEntityId: Id }): Promise<void> {
  await t.db.insert(timeOffEntitlementLot).values({
    organizationId: t.organization.id,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    absenceTypeCode: 'br.vacation',
    source: 'regime',
    key: 'regime:br.clt_vacation:1',
    earnFrom: day('2024-01-02'),
    earnTo: day('2025-01-01'),
    availableFrom: day('2025-01-02'),
    useBy: day('2026-01-01'),
    unit: 'calendar_days',
    state: 'vested',
    regimeCode: 'br.clt_vacation',
    regimeSequence: 1,
  });
}

const BOARD_QUERY = { from: '2026-11-01', to: '2027-03-31' };

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/vacation/board',
  route: boardRoute,
  arrange: async () => ({ query: BOARD_QUERY }),
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ rows: [] });
  },
  population: {
    capability: VIEW,
    expect: 'absent',
    arrange: async (t, subject) => {
      await arrangeLot(t, subject);
      return { request: { query: BOARD_QUERY }, markers: [subject.relationshipId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/vacation/me',
  route: meRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toMatchObject({ linked: false, relationships: [] }),
});
