/**
 * Access cases of the `rosters` group and of Overtime Authorisations as data. Every route: the Host
 * denies without its Permission, and another Organization is not served. The specialist's list of
 * Overtime Authorisations runs the population case on the shared matrix. Who a roster shows (a
 * manager's current reports, a Grant's population, a Crew member's own Crew) is a table over real
 * hires in `rosters.test.ts` and `overtime.test.ts`, since Crew membership is a Working-time
 * Arrangement only a Movement writes.
 */
import { describe, expect } from 'vitest';
import { saveCrew, saveRoster, writeOvertimeRequest } from '../../../server/areas/worktime';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import myOvertimeGet from '../../../server/api/huvela/ui/worktime/me/overtime.get';
import myRosterGet from '../../../server/api/huvela/ui/worktime/me/roster.get';
import overtimeGet from '../../../server/api/huvela/ui/worktime/overtime.get';
import overtimePost from '../../../server/api/huvela/ui/worktime/overtime.post';
import withdrawPost from '../../../server/api/huvela/ui/worktime/overtime/[authorisationId]/withdraw.post';
import rosterGet from '../../../server/api/huvela/ui/worktime/rosters/[rosterId].get';
import rosterPatch from '../../../server/api/huvela/ui/worktime/rosters/[rosterId].patch';
import previewGet from '../../../server/api/huvela/ui/worktime/rosters/[rosterId]/preview.get';
import publishPost from '../../../server/api/huvela/ui/worktime/rosters/[rosterId]/publish.post';
import versionsGet from '../../../server/api/huvela/ui/worktime/rosters/[rosterId]/versions.get';
import rostersGet from '../../../server/api/huvela/ui/worktime/rosters.get';
import rostersPost from '../../../server/api/huvela/ui/worktime/rosters.post';
import teamOvertimeGet from '../../../server/api/huvela/ui/worktime/team/overtime.get';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
let crews = 0;

/** An empty roster of a new Crew at an Establishment of the Organization. */
async function emptyRoster(t: TestContext): Promise<{ rosterId: Id; establishmentId: Id; crewId: Id }> {
  crews += 1;
  const [legalEntityId] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  const crewId = (await saveCrew(t.ctx, { establishmentId, code: `turma_${crews}`, name: 'Turma', anchorDate: day('2026-11-09'), activeFrom: day('2020-01-01') })).id;
  const rosterId = (await saveRoster(t.ctx, { establishmentId, name: 'Escala', crewIds: [crewId], from: day('2026-11-16'), to: day('2026-11-22'), shifts: [] })).id;
  return { rosterId, establishmentId, crewId };
}

const asked = defineCommand('rosters-test.askOvertime', (ctx, input: { relationshipId: Id }) => writeOvertimeRequest(ctx, {
  relationshipId: input.relationshipId, from: day('2026-11-16'), to: day('2026-11-17'), maxSeconds: 3600, reason: 'Inventário',
}));

const emptyList = (response: { status: number; body: unknown }) => {
  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
};

describe('rosters', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/rosters',
    route: rostersGet,
    arrange: async (t) => {
      await emptyRoster(t);
      return { query: {} };
    },
    anotherOrganization: emptyList,
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/rosters',
    route: rostersPost,
    arrange: async (t) => {
      const { establishmentId, crewId } = await emptyRoster(t);
      return { method: 'POST', body: { establishmentId, name: 'Outra', crewIds: [crewId], from: '2026-11-23', to: '2026-11-29', shifts: [] } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/rosters/[rosterId]',
    route: rosterGet,
    arrange: async t => ({ params: { rosterId: (await emptyRoster(t)).rosterId } }),
  });

  describeAccessCases({
    name: 'PATCH /api/huvela/ui/worktime/rosters/[rosterId]',
    route: rosterPatch,
    arrange: async (t) => {
      const { rosterId, establishmentId, crewId } = await emptyRoster(t);
      return { method: 'PATCH', params: { rosterId }, headers: { 'if-match': '1' }, body: { establishmentId, name: 'Escala', crewIds: [crewId], from: '2026-11-16', to: '2026-11-22', shifts: [] } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/rosters/[rosterId]/preview',
    route: previewGet,
    arrange: async t => ({ params: { rosterId: (await emptyRoster(t)).rosterId } }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/rosters/[rosterId]/publish',
    route: publishPost,
    arrange: async t => ({ method: 'POST', params: { rosterId: (await emptyRoster(t)).rosterId }, headers: { 'if-match': '1' }, body: {} }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/rosters/[rosterId]/versions',
    route: versionsGet,
    arrange: async t => ({ params: { rosterId: (await emptyRoster(t)).rosterId } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/roster',
    route: myRosterGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ relationships: [] });
    },
  });
});

describe('Overtime Authorisations', () => {
  /** A relationship in the fake people port, in a Legal Entity of the Organization. */
  async function someone(t: TestContext) {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Ana Ribeiro', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  }

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/overtime',
    route: overtimePost,
    arrange: async t => ({ method: 'POST', body: { relationshipId: (await someone(t)).relationshipId, from: '2026-11-16', to: '2026-11-16', maxSeconds: 3600, reason: 'Lote' } }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/overtime/[authorisationId]/withdraw',
    route: withdrawPost,
    arrange: async (t) => {
      const row = await asked(t.ctx, { relationshipId: (await someone(t)).relationshipId });
      return { method: 'POST', params: { authorisationId: row.id }, headers: { 'if-match': String(row.version) }, body: {} };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/overtime',
    route: overtimeGet,
    arrange: async (t) => {
      await asked(t.ctx, { relationshipId: (await someone(t)).relationshipId });
      return { query: {} };
    },
    anotherOrganization: emptyList,
    population: {
      capability: 'huvela.time.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await asked(t.ctx, { relationshipId: subject.relationshipId });
        return { request: { query: {} }, markers: [subject.relationshipId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/overtime',
    route: myOvertimeGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyList,
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/overtime',
    route: teamOvertimeGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyList,
  });
});
