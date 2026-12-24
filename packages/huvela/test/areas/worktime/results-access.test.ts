/**
 * Access cases of the `results` group as data, for the three lenses of a day. Every route: the Host
 * denies without its Permission, and another Organization is not served; the worker's statement is
 * their own and no Grant reaches them; a specialist's acknowledgement about themself is refused.
 * The lenses themselves (own days, current reports, a Grant's population) are a table over the
 * results world, whose relationships and reporting line are real.
 */
import { describe, expect, it } from 'vitest';
import { dayResult, myDay, myStatement, reportDay, reportStatement } from '../../../server/areas/worktime';
import dayGet from '../../../server/api/huvela/ui/worktime/day.get';
import exceptionsGet from '../../../server/api/huvela/ui/worktime/exceptions.get';
import acknowledgePost from '../../../server/api/huvela/ui/worktime/findings/acknowledge.post';
import myAttentionGet from '../../../server/api/huvela/ui/worktime/me/attention.get';
import myDayGet from '../../../server/api/huvela/ui/worktime/me/day.get';
import myDaysGet from '../../../server/api/huvela/ui/worktime/me/days.get';
import myStatementGet from '../../../server/api/huvela/ui/worktime/me/statement.get';
import teamAttentionGet from '../../../server/api/huvela/ui/worktime/team/attention.get';
import teamBoardGet from '../../../server/api/huvela/ui/worktime/team/board.get';
import teamDayGet from '../../../server/api/huvela/ui/worktime/team/day.get';
import teamAcknowledgePost from '../../../server/api/huvela/ui/worktime/team/findings/acknowledge.post';
import teamStatementGet from '../../../server/api/huvela/ui/worktime/team/statement.get';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, grantFor, testLegalEntities } from '../../support';
import { resultsWorld } from './results-world';

const DATE = '2026-11-10';
const MONTH = '2026-11';

/** A relationship in the fake people port, in a Legal Entity of the Organization. */
async function someone(t: TestContext) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  return t.people.addRelationship({ name: 'Ana Ribeiro', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-02') });
}

const item = { date: DATE, kind: 'short_break', anchor: 'day', fingerprint: 'x' };
const emptyList = (response: { status: number; body: unknown }) => {
  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
};

describe('the time specialist\'s lens', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/day',
    route: dayGet,
    arrange: async t => ({ query: { relationshipId: (await someone(t)).relationshipId, date: DATE } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/exceptions',
    route: exceptionsGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyList,
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/findings/acknowledge',
    route: acknowledgePost,
    arrange: async t => ({ method: 'POST', body: { relationshipId: (await someone(t)).relationshipId, items: [item] } }),
    selfWrite: {
      capability: 'huvela.time.treat',
      arrange: async (_t, subject) => ({ request: { method: 'POST', body: { relationshipId: subject.relationshipId, items: [item] } } }),
    },
  });
});

describe('the worker\'s lens', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/day',
    route: myDayGet,
    arrange: async () => ({ query: { date: DATE } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/statement',
    route: myStatementGet,
    arrange: async () => ({ query: { month: MONTH } }),
    selfOnly: {
      capability: 'huvela.time.view',
      arrange: async (_t, subject) => ({ request: { query: { month: MONTH, relationshipId: subject.relationshipId } }, markers: [subject.relationshipId] }),
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/days',
    route: myDaysGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ relationships: [] });
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/me/attention',
    route: myAttentionGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyList,
  });
});

describe('the manager\'s lens', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/day',
    route: teamDayGet,
    arrange: async t => ({ query: { relationshipId: (await someone(t)).relationshipId, date: DATE } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/statement',
    route: teamStatementGet,
    arrange: async t => ({ query: { relationshipId: (await someone(t)).relationshipId, month: MONTH } }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/board',
    route: teamBoardGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ managesAnyone: false, rows: [] });
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/team/attention',
    route: teamAttentionGet,
    arrange: async () => ({ query: {} }),
    anotherOrganization: emptyList,
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/team/findings/acknowledge',
    route: teamAcknowledgePost,
    arrange: async t => ({ method: 'POST', body: { relationshipId: (await someone(t)).relationshipId, items: [item] } }),
  });
});

/**
 * The three lenses of one day, as data, over the results world's real hires: who asks, through
 * which lens, about whom, and whether the day and (for the worker and the manager) the month's
 * statement are served. A relationship out of reach is `not_found`, never an empty day; a session
 * without the lens's Host Permission is refused before that.
 */
type Viewer = 'manager' | 'report' | 'specialist' | 'outsider';
const LENS_CASES: readonly { lens: 'me' | 'team' | 'time'; viewer: Viewer; about: 'manager' | 'report'; outcome: 'served' | 'not_found' | 'no_permission' }[] = [
  { lens: 'me', viewer: 'report', about: 'report', outcome: 'served' },
  { lens: 'me', viewer: 'report', about: 'manager', outcome: 'not_found' },
  { lens: 'me', viewer: 'specialist', about: 'report', outcome: 'not_found' },
  { lens: 'team', viewer: 'manager', about: 'report', outcome: 'served' },
  { lens: 'team', viewer: 'manager', about: 'manager', outcome: 'not_found' },
  { lens: 'team', viewer: 'report', about: 'manager', outcome: 'not_found' },
  { lens: 'team', viewer: 'specialist', about: 'report', outcome: 'not_found' },
  { lens: 'time', viewer: 'specialist', about: 'report', outcome: 'served' },
  { lens: 'time', viewer: 'outsider', about: 'report', outcome: 'not_found' },
  { lens: 'time', viewer: 'report', about: 'manager', outcome: 'no_permission' },
];

describe('the lenses of a day', () => {
  it.each(LENS_CASES)('$lens: the $viewer asking about the $about gets $outcome', async ({ lens, viewer, about, outcome }) => {
    const w = await resultsWorld();
    let ctx = w.t.ctx;
    if (viewer === 'manager') ctx = w.managerSession.ctx;
    if (viewer === 'report') ctx = w.reportSession.ctx;
    if (viewer === 'outsider') {
      const [otherLegalEntityId] = await testLegalEntities(w.t, 1);
      const outsider = await w.t.asUser({ id: 'results-outsider', name: 'Outsider' }, { permissions: 'all' });
      await grantFor(w.t, outsider, { capabilities: ['huvela.time.view', 'huvela.time.treat'], legalEntityIds: [otherLegalEntityId!] });
      ctx = outsider.ctx;
    }
    const relationshipId = w[about].relationshipId;
    const date = LocalDate.parse(DATE);
    const reads: (() => Promise<{ relationshipId: string }>)[] = lens === 'me'
      ? [() => myDay(ctx, { date, relationshipId }), () => myStatement(ctx, { month: MONTH, relationshipId })]
      : lens === 'team'
        ? [() => reportDay(ctx, { relationshipId, date }), () => reportStatement(ctx, { relationshipId, month: MONTH })]
        : [() => dayResult(ctx, { relationshipId, date })];
    for (const read of reads) {
      if (outcome === 'served') await expect(read()).resolves.toMatchObject({ relationshipId });
      else await expect(read()).rejects.toMatchObject({ code: outcome });
    }
  });
});
