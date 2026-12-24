/**
 * The `services` share of the demo story: the HR, Payroll, Employee relations and Lisbon HR Desks
 * with requests in the states the story describes, one of them a routing gap, read back by the
 * story's personas through the two lenses and the worklist, loaded with the cast people port and
 * the reference defaults (the HR generalist's and payroll analyst's profiles may answer a Desk).
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { articles, catalog, deskRequests, lookupIssuedDocument, myRequests, report, reviewItems, teamStatus, worklist } from '../../../server/areas/services';
import { privacy } from '../../../server/areas/services/privacy';
import { defaults as servicesDefaults } from '../../../server/areas/services/defaults';
import { servicesDesk, servicesRequest } from '../../../server/areas/services/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

function contextOf(t: TestContext, user: TestContext) {
  const host = { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

const AGENT: PermissionCode[] = ['huvela.self.use', 'huvela.services.for_me', 'huvela.services.handle', 'huvela.payroll_financial.read'];
const off: (() => void)[] = [];

beforeAll(() => {
  off.push(registerDefaults('access', accessDefaults), registerDefaults('services', servicesDefaults), registerDefaults('documents', documentDefaults), registerDefaults('people', peopleDefaults));
  off.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'services', declaration }))));
});
afterAll(() => {
  for (const undo of off) undo();
});

describe('the demo', () => {
  it('seeds the Desks and requests, including three issued letters, read by the story’s personas', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const wanted = new Set<string>(['services']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const loaded = await loadDemo(contextOf(t, t), { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');

    const desks = (await t.db.select().from(servicesDesk)).filter(row => row.organizationId === t.organization.id);
    expect(desks.map(desk => desk.key).sort()).toEqual(['employee_relations', 'hr', 'lisbon_hr', 'payroll']);
    expect(desks.find(desk => desk.key === 'employee_relations')!.memberPersonIds).toHaveLength(2);
    const requests = (await t.db.select().from(servicesRequest)).filter(row => row.organizationId === t.organization.id);
    expect(requests).toHaveLength(49);
    expect(new Set(requests.map(row => row.state))).toEqual(new Set(['open', 'waiting_requester', 'resolved', 'on_hold', 'cancelled', 'closed']));
    expect(new Set(requests.map(row => row.deskId)).size).toBe(4);
    // One routing gap: the Lisbon request, on a Desk whose only named member has no Grant yet.
    expect(requests.filter(row => row.uncovered)).toHaveLength(1);
    expect(requests.filter(row => row.assigneePersonId !== null).length).toBeGreaterThanOrEqual(4);
    expect(requests.filter(row => row.restricted)).toHaveLength(2);
    expect(requests.filter(row => row.origin === 'counter')).toHaveLength(2);
    expect(new Set(requests.map(row => row.protocol)).size).toBe(requests.length);
    expect(requests.filter(row => row.intakeVersionId !== null)).toHaveLength(1);
    expect(requests.filter(row => row.holdReason === 'opinion')).toHaveLength(1);
    expect(requests.some(row => row.reopenCount === 1)).toBe(true);
    const reader = await t.asUser({ id: 'demo-reports' }, { permissions: ['huvela.services.report'] });
    for (const months of [2, 1, 0]) {
      const today = Instant.inZone(t.clock.now(), TimeZone.utc).date;
      const on = LocalDate.addMonths(today, -months);
      const result = await report(reader.ctx, { by: 'service', measure: 'ratings', period: { from: on, to: on } });
      expect(result.rows).toContainEqual(expect.objectContaining({ key: 'services.pay_question', state: 'visible', value: 7 / 9 }));
    }

    const hr = contextOf(t, await t.asUser({ id: 'demo-persona:hr_generalist', name: 'Bruno' }, { permissions: AGENT }));
    const author = contextOf(t, await t.asUser({ id: 'demo-persona:administrator', name: 'Helena' }, { permissions: ['huvela.knowledge.write'] }));
    const knowledge = await articles(author, {});
    expect(knowledge).toHaveLength(15);
    for (const item of knowledge) expect(item.editions.map(edition => edition.locale)).toEqual(['en', 'es', 'pt-br']);
    const due = (await reviewItems(hr, {})).filter(item => item.reason === 'review_due');
    expect(due.map(item => item.key)).toEqual(['meal-voucher', 'time-bank']);
    for (const suffix of ['000001', '000002', '000003']) {
      const year = requests[0]!.protocol.split('/')[0];
      const issued = await lookupIssuedDocument(hr, { number: `HR-${year}/${suffix}` });
      expect(requests.find(row => row.id === issued.requestId)).toMatchObject({ resolutionCode: 'done' });
    }
    const hrOpen = (await deskRequests(hr, { view: 'open' })).items;
    expect(hrOpen.length).toBeGreaterThan(0);
    // The HR analyst is a named member of Employee relations: the confidential conversation is theirs to read.
    expect(hrOpen.some(item => item.restricted)).toBe(true);

    expect((await worklist(hr, { view: 'mine' })).items.length).toBeGreaterThan(0);
    // The people manager leads the HR Desk, the fallback: the Lisbon gap is listed for her, as metadata only.
    const lead = contextOf(t, await t.asUser({ id: 'demo-persona:administrator', name: 'Helena' }, { permissions: AGENT }));
    expect((await myRequests(lead, { scope: 'open' })).items).toContainEqual(expect.objectContaining({ sourceId: 'services.requests' }));
    expect((await myRequests(lead, { scope: 'closed' })).items).toContainEqual(expect.objectContaining({ sourceId: 'services.requests' }));
    expect((await worklist(lead, { view: 'unassigned' })).items).not.toHaveLength(0);
    expect((await worklist(lead, { view: 'overdue' })).items).not.toHaveLength(0);
    const gaps = (await worklist(lead, { view: 'routing_gaps' })).items;
    expect(gaps).toEqual([expect.objectContaining({ readable: false, requesterName: null, desk: expect.objectContaining({ key: 'lisbon_hr' }) })]);

    const payroll = contextOf(t, await t.asUser({ id: 'demo-persona:payroll_analyst', name: 'Larissa' }, { permissions: AGENT }));
    expect((await worklist(payroll, { view: 'overdue' })).items.length).toBeGreaterThan(0);
    const toTell = (await deskRequests(payroll, { view: 'to_tell' })).items;
    // Only the personas can sign in in the story, so every Desk Reply to anyone else waits in To tell;
    // the one taken at the counter had a failed phone attempt and is still there.
    expect(toTell).toContainEqual(expect.objectContaining({ origin: 'counter', toTell: 1 }));

    const employee = contextOf(t, await t.asUser({ id: 'demo-persona:employee', name: 'Josué' }, { permissions: ['huvela.self.use', 'huvela.services.for_me'] }));
    const mine = (await myRequests(employee, { scope: 'open' })).items.filter(item => item.sourceId === 'services.requests');
    expect(mine).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'waiting_for_you', waitingForYou: true })]));
    const manager = contextOf(t, await t.asUser({ id: 'demo-persona:manager', name: 'Supervisor' }, { permissions: ['huvela.team.use', 'huvela.self.use', 'huvela.services.for_me'] }));
    const team = await teamStatus(manager, {});
    expect(new Set(team.requests.map(row => row.relationshipId)).size).toBeGreaterThanOrEqual(3);
    expect((await catalog(manager, {})).bulletins).toEqual([expect.objectContaining({ kind: 'info', surface: 'catalog' })]);
  }, 300_000);
});
