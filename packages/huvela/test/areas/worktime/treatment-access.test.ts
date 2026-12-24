/**
 * Access cases of the `treatment` group as data. Every route: the Host denies without its
 * Permission, and another Organization is not served; a time specialist's bulk Justification about
 * themself is refused under a Grant over everyone. Who may ask about whose day, and through which
 * route it goes, is a table over the treatment world, whose relationships, reporting line and time
 * administrator Grants are real.
 */
import { describe, expect, it } from 'vitest';
import { type RequestTreatmentInput, myTreatments, requestTreatment, teamTreatmentQueue, treatmentRequests } from '../../../server/areas/worktime';
import answerPost from '../../../server/api/huvela/ui/worktime/contests/[contestId]/answer.post';
import contestWithdrawPost from '../../../server/api/huvela/ui/worktime/contests/[contestId]/withdraw.post';
import declaredWithdrawPost from '../../../server/api/huvela/ui/worktime/declared-time/[declaredTimeId]/withdraw.post';
import myAdjustmentGet from '../../../server/api/huvela/ui/worktime/me/adjustment.get';
import myContestsPost from '../../../server/api/huvela/ui/worktime/me/contests.post';
import myDeclaredPost from '../../../server/api/huvela/ui/worktime/me/declared-time.post';
import myTreatmentsGet from '../../../server/api/huvela/ui/worktime/me/treatments.get';
import myTreatmentsPost from '../../../server/api/huvela/ui/worktime/me/treatments.post';
import teamTreatmentsGet from '../../../server/api/huvela/ui/worktime/team/treatments.get';
import teamTreatmentsPost from '../../../server/api/huvela/ui/worktime/team/treatments.post';
import treatmentsGet from '../../../server/api/huvela/ui/worktime/treatments.get';
import treatmentsPost from '../../../server/api/huvela/ui/worktime/treatments.post';
import decidePost from '../../../server/api/huvela/ui/worktime/treatments/[requestId]/decide.post';
import withdrawPost from '../../../server/api/huvela/ui/worktime/treatments/[requestId]/withdraw.post';
import bulkPost from '../../../server/api/huvela/ui/worktime/treatments/justifications.post';
import { type Id, newId } from '../../../server/kernel/ids';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, grantFor, testLegalEntities } from '../../support';
import { sp } from './results-world';
import { treatmentWorld } from './treatment-world';

const DATE = '2026-11-10';
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');

/** A relationship in the fake people port, in a Legal Entity of the Organization. */
async function someone(t: TestContext) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  return t.people.addRelationship({ name: 'Ana Ribeiro', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-02') });
}

const include = { kind: 'include', instant: sp(DATE, '17:00'), timeZone: SAO_PAULO, direction: 'out', reasonCode: 'forgot_to_punch' };
const treatmentBody = (relationshipId: string) => ({ relationshipId, day: DATE, operations: [include], justifications: [], reason: 'Esqueci de marcar a saída.' });
const bulkBody = (relationshipId: string) => ({
  items: [{ relationshipId, day: DATE, deviation: 'late' }],
  reasonCode: 'system_outage',
  disposition: 'excused_paid',
  note: 'Relógio fora do ar.',
});

/** The same request through the entry point: include the forgotten exit of the day. */
const askFor = (relationshipId: Id): RequestTreatmentInput => ({
  relationshipId,
  day: LocalDate.parse(DATE),
  operations: [{ kind: 'include', instant: sp(DATE, '17:00'), timeZone: SAO_PAULO, direction: 'out', reasonCode: 'forgot_to_punch' }],
  justifications: [],
  reason: 'Esqueci de marcar a saída.',
});

const emptyLists = (response: { status: number; body: unknown }) => {
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ requests: [], declared: [], contests: [] });
};

describe('the worker\'s routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/treatments',
    route: myTreatmentsGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyLists,
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/adjustment',
    route: myAdjustmentGet,
    arrange: async () => ({ query: { day: DATE } }),
    anotherOrganization: (response) => {
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'no_access' });
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/me/treatments',
    route: myTreatmentsPost,
    arrange: async t => ({ method: 'POST', body: treatmentBody((await someone(t)).relationshipId) }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/me/declared-time',
    route: myDeclaredPost,
    arrange: async t => ({
      method: 'POST',
      body: {
        relationshipId: (await someone(t)).relationshipId,
        day: DATE,
        startsAt: sp(DATE, '08:00'),
        endsAt: sp(DATE, '17:00'),
        timeZone: SAO_PAULO,
        reasonCode: 'external_work',
      },
    }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/me/contests',
    route: myContestsPost,
    arrange: async t => ({ method: 'POST', body: { relationshipId: (await someone(t)).relationshipId, target: 'day', day: DATE, text: 'O cálculo do dia está errado.' } }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/treatments/[requestId]/withdraw',
    route: withdrawPost,
    arrange: async () => ({ method: 'POST', params: { requestId: newId() }, body: {} }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/declared-time/[declaredTimeId]/withdraw',
    route: declaredWithdrawPost,
    arrange: async () => ({ method: 'POST', params: { declaredTimeId: newId() }, body: {} }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/contests/[contestId]/withdraw',
    route: contestWithdrawPost,
    arrange: async () => ({ method: 'POST', params: { contestId: newId() }, body: {} }),
  });
});

describe('the manager\'s routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/treatments',
    route: teamTreatmentsGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyLists,
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/team/treatments',
    route: teamTreatmentsPost,
    arrange: async t => ({ method: 'POST', body: treatmentBody((await someone(t)).relationshipId) }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/treatments/[requestId]/decide',
    route: decidePost,
    arrange: async () => ({ method: 'POST', params: { requestId: newId() }, body: { outcome: 'approve' } }),
  });
});

describe('the time specialist\'s routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/treatments',
    route: treatmentsGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyLists,
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/treatments',
    route: treatmentsPost,
    arrange: async t => ({ method: 'POST', body: treatmentBody((await someone(t)).relationshipId) }),
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/treatments/justifications',
    route: bulkPost,
    arrange: async t => ({ method: 'POST', body: bulkBody((await someone(t)).relationshipId) }),
    selfWrite: {
      capability: 'huvela.time.treat',
      arrange: async (_t, subject) => ({ request: { method: 'POST', body: bulkBody(subject.relationshipId) } }),
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/contests/[contestId]/answer',
    route: answerPost,
    arrange: async () => ({ method: 'POST', params: { contestId: newId() }, body: { outcome: 'dismissed', answer: 'O cálculo segue a escala.' } }),
  });
});

/**
 * Who asks to fix whose day, as data, over the treatment world: the worker about their own day
 * (to the line manager), the manager about a current report (to a time specialist), a time
 * specialist whose Grant covers the company (applied at once). Anyone else is refused with
 * `no_access`, and nothing is written.
 */
type Viewer = 'report' | 'manager' | 'specialist' | 'outsider';
const REQUEST_CASES: readonly { viewer: Viewer; about: 'report' | 'manager'; outcome: 'worker' | 'manager' | 'hr' | 'no_access' }[] = [
  { viewer: 'report', about: 'report', outcome: 'worker' },
  { viewer: 'report', about: 'manager', outcome: 'no_access' },
  { viewer: 'manager', about: 'report', outcome: 'manager' },
  { viewer: 'manager', about: 'manager', outcome: 'worker' },
  { viewer: 'specialist', about: 'report', outcome: 'hr' },
  { viewer: 'outsider', about: 'report', outcome: 'no_access' },
];

describe('who may ask to fix a day', () => {
  it.each(REQUEST_CASES)('the $viewer about the $about: $outcome', async ({ viewer, about, outcome }) => {
    const w = await treatmentWorld();
    let ctx = w.hrA.ctx;
    if (viewer === 'report') ctx = w.reportSession.ctx;
    if (viewer === 'manager') ctx = w.managerSession.ctx;
    if (viewer === 'outsider') {
      const [otherLegalEntityId] = await testLegalEntities(w.t, 1);
      const outsider = await w.t.asUser({ id: 'treatment-outsider', name: 'Outsider' }, { permissions: 'all' });
      await grantFor(w.t, outsider, { capabilities: ['huvela.time.view', 'huvela.time.treat'], legalEntityIds: [otherLegalEntityId!] });
      ctx = outsider.ctx;
    }
    const ask = requestTreatment(ctx, askFor(w[about].relationshipId));
    if (outcome === 'no_access') {
      await expect(ask).rejects.toMatchObject({ code: 'no_access' });
      expect((await treatmentRequests(w.t.ctx, { state: 'all' })).requests).toEqual([]);
      return;
    }
    await expect(ask).resolves.toMatchObject({ origin: outcome, state: outcome === 'hr' ? 'applied' : 'requested' });
  });

  it('shows each lens only what is its own: the worker their requests, the manager a report\'s, the specialist the company\'s', async () => {
    const w = await treatmentWorld();
    const asked = await requestTreatment(w.reportSession.ctx, askFor(w.report.relationshipId));
    const ids = (lists: { requests: readonly { id: string }[] }) => lists.requests.map(request => request.id);
    expect(ids(await myTreatments(w.reportSession.ctx, {}))).toEqual([asked.id]);
    expect(ids(await myTreatments(w.managerSession.ctx, {}))).toEqual([]);
    expect(ids(await teamTreatmentQueue(w.managerSession.ctx, {}))).toEqual([asked.id]);
    await expect(teamTreatmentQueue(w.reportSession.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    expect(ids(await treatmentRequests(w.hrA.ctx, {}))).toEqual([asked.id]);
    await expect(treatmentRequests(w.reportSession.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    const [otherLegalEntityId] = await testLegalEntities(w.t, 1);
    const outsider = await w.t.asUser({ id: 'treatment-lens-outsider', name: 'Outsider' }, { permissions: 'all' });
    await grantFor(w.t, outsider, { capabilities: ['huvela.time.view'], legalEntityIds: [otherLegalEntityId!] });
    expect(ids(await treatmentRequests(outsider.ctx, {}))).toEqual([]);
  });
});
