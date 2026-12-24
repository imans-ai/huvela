import { describe, expect, it } from 'vitest';
import { myTeamInsights, myTeamInsightsInput } from '../../../server/areas/insights';
import { registerTeamInsightsSources } from '../../../server/areas/insights/boards/ports';
import { peoplePerson } from '../../../server/areas/people/identity/persons/schema';
import { peopleReportingEdge } from '../../../server/areas/people/management/schema';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { peopleSpine } from '../../../server/areas/people/spine/schema';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, linkFor, testLegalEntities } from '../../support';

const keys = ['headcount', 'fte', 'incoming', 'leaving', 'exits', 'turnover', 'absence_rate', 'overtime', 'hour_bank', 'vacation_risk', 'open_slots', 'time_to_fill', 'engagement'];

describe('My team insights', () => {
  it('returns only the fixed tiles and counts, withholding turnover below ten relationship-years', async () => {
    const t = await createTestContext({ permissions: ['huvela.team.use'] });
    let exposure = 9_999;
    const restore = registerTeamInsightsSources({
      async workforce() {
        return { current: [{ kind: 'employee', headcount: 4, fte: 3.5 }], trend: [], incoming: 2, leaving: 1, exits: 1, exposureYears: exposure / 1_000, historyIncomplete: false };
      },
      async additional() { return {}; },
    });
    try {
      const result = await myTeamInsights(t.ctx);
      expect(Object.keys(result.tiles)).toEqual(keys);
      expect(result.tiles).toMatchObject({
        exits: { state: 'value', value: 1 },
        turnover: { state: 'suppressed', reason: 'below_exposure' },
        incoming: { state: 'value', value: 2 },
        leaving: { state: 'value', value: 1 },
        absence_rate: { state: 'unavailable', reason: 'no_observations' },
      });
      exposure = 10_000;
      expect((await myTeamInsights(t.ctx)).tiles.turnover).toEqual({ state: 'value', value: 0.1 });
    }
    finally {
      restore();
    }
  });

  it('has a distinct empty state and requires the team permission', async () => {
    const t = await createTestContext({ permissions: ['huvela.team.use'] });
    expect(await myTeamInsights(t.ctx)).toMatchObject({ state: 'empty', tiles: {} });
    const other = await createTestContext({ permissions: [] });
    await expect(myTeamInsights(other.ctx)).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('counts indirect reports and historical leavers without releasing rows or counting unrelated exits', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const organizationId = t.organization.id;
    const start = LocalDate.parse('2024-01-01');
    const lastDay = LocalDate.parse('2026-06-01');
    async function relationship(name: string, managerId: Id | null, end: LocalDate | null = null) {
      const { personId, relationshipId } = t.people.addRelationship({ name, legalEntityId: legalEntityId!, start, ...(managerId ? { managerId } : {}), ...(end ? { end } : {}) });
      await t.db.insert(peoplePerson).values({ id: personId, organizationId });
      await t.db.insert(peopleRelationship).values({ id: relationshipId, organizationId, personId, legalEntityId: legalEntityId!, kind: 'employee', recordState: 'confirmed', startDate: start, endDate: end });
      const validTo = end ? LocalDate.addDays(end, 1) : null;
      await t.db.insert(peopleSpine).values({ organizationId, relationshipId, validFrom: start, validTo, countsAsHeadcount: true, fullTimeEquivalent: '0.5', separationClass: end ? 'voluntary' : null });
      if (managerId) await t.db.insert(peopleReportingEdge).values({ organizationId, reportRelationshipId: relationshipId, managerRelationshipId: managerId, source: 'explicit', validFrom: start, validTo });
      return { personId, relationshipId };
    }

    const manager = await relationship('Dora Duarte', null);
    const direct = await relationship('Ana Aguiar', manager.relationshipId);
    const indirect = await relationship('Gil Gomes', direct.relationshipId);
    const leaver = await relationship('Eli Esteves', indirect.relationshipId, lastDay);
    await relationship('Fabio Faria', null, lastDay);
    const viewer = await t.asUser({ id: 'team-manager', name: 'Dora Duarte' }, { permissions: ['huvela.team.use'] });
    await linkFor(t, viewer, manager.personId);

    const result = await myTeamInsights(viewer.ctx);
    expect(result.tiles).toMatchObject({
      headcount: { state: 'value', value: [{ kind: 'employee', value: 2 }] },
      fte: { state: 'value', value: [{ kind: 'employee', value: 1 }] },
      exits: { state: 'value', value: 1 },
      turnover: { state: 'suppressed', reason: 'below_exposure' },
    });
    expect(result.timeFreshness).toMatchObject({ provisional: true, calculatedAt: t.clock.now() });
    expect(JSON.stringify(result)).not.toMatch(new RegExp(`${leaver.personId}|${leaver.relationshipId}|Eli Esteves|voluntary`));
  });

  it.each([
    ['dimensions', ['protected']], ['dimensions', ['sex']], ['dimensions', ['age_band']], ['dimensions', ['separation_class']],
    ['filters', { reason: ['termination'] }], ['filters', { pay: ['salary'] }], ['filters', { performance: ['rating'] }],
    ['metric', 'unplanned_absence_rate'], ['scope', { kind: 'organization' }],
  ])('refuses caller-supplied %s %j', (key, value) => {
    expect(myTeamInsightsInput.safeParse({ [key]: value }).success).toBe(false);
  });
});
