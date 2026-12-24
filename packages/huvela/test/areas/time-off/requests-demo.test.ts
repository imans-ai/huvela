/**
 * The balances and requests share of the demo story: the Lisbon entity on a fictional company
 * policy with its lots and an opening balance from its Import Run, and requests in every state of the
 * group, a pending one of the employee persona waiting for the manager persona. The whole
 * story is loaded as the development middleware loads it.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { myTimeOff, teamTimeOff } from '../../../server/areas/time-off';
import { privacyDeclarations } from '../../../server/composition';
import { timeOffEntitlementLot, timeOffPolicy, timeOffRequest } from '../../../server/areas/time-off/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { PERSONA_USER_PREFIX } from '../../../server/kernel/access';
import { approvalCase } from '../../../server/kernel/approvals/schema';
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

const org = () => eq(timeOffRequest.organizationId, t.organization.id);

describe('the demo\'s requests', () => {
  it('shows Cláudia her past and upcoming leave, and two requests from her reports', async () => {
    const admin = await t.asUser({ id: `${PERSONA_USER_PREFIX}administrator` }, { permissions: 'all' });
    const as = createContext({ host: { session: admin.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const own = (await myTimeOff(as, {})).relationships.find(item => item.relationshipId === s.persona('administrator').relationshipId);
    expect(own?.past.length).toBeGreaterThan(0);
    expect(own?.upcoming.length).toBeGreaterThan(0);
    const team = await teamTimeOff(as, {});
    expect(team.pending).toEqual(expect.arrayContaining(['pending-people-payroll', 'pending-people-hr'].map(key =>
      expect.objectContaining({ id: s.id(`time-off:request:${key}`) }))));
  });

  it('are in every state of the group, numbered, with a real Approval Case for the pending ones', async () => {
    const rows = await t.db.select().from(timeOffRequest).where(org());
    const byKey = (key: string) => rows.find(row => row.id === s.id(`time-off:request:${key}`));
    expect(byKey('draft')?.state).toBe('draft');
    expect(byKey('pending-sales')?.state).toBe('pending');
    expect(byKey('returned')?.state).toBe('returned');
    expect(byKey('approved')).toMatchObject({ state: 'approved', fulfilment: 'done' });
    expect(byKey('approved')?.absenceIds).toHaveLength(1);
    expect(byKey('rejected')?.state).toBe('rejected');
    expect(byKey('withdrawn')?.state).toBe('withdrawn');
    expect(byKey('cancelled')?.state).toBe('cancelled');
    expect(byKey('pending-lisbon')?.state).toBe('pending');
    const persona = byKey('pending-persona');
    expect(persona).toMatchObject({ state: 'pending', relationshipId: s.persona('employee').relationshipId });
    const [opened] = await t.db.select().from(approvalCase).where(and(eq(approvalCase.organizationId, t.organization.id), eq(approvalCase.id, persona!.approvalCaseId!)));
    expect(opened?.requestType).toBe('time-off.request');
    expect(rows.every(row => /^\d{4}\/\d{5}$/.test(row.number))).toBe(true);
  });
});

describe('the demo\'s Lisbon balances', () => {
  it('come from a fictional company policy, with the representative\'s opening balance', async () => {
    const policies = await t.db.select().from(timeOffPolicy).where(eq(timeOffPolicy.organizationId, t.organization.id));
    expect(policies.map(policy => [policy.name, policy.absenceTypeCode, policy.state])).toEqual([['Férias anuais (política da empresa)', 'generic.annual_leave', 'active']]);
    const representative = s.relationship('relationship:europe-representative');
    const lots = await t.db.select().from(timeOffEntitlementLot)
      .where(and(eq(timeOffEntitlementLot.organizationId, t.organization.id), eq(timeOffEntitlementLot.relationshipId, representative.id)));
    expect(lots.map(lot => lot.source).sort()).toEqual(expect.arrayContaining(['opening', 'policy']));
  });
});
