/**
 * The Inbox through its entry point (ADR 0007): approval steps, Tasks and Acceptances appear for
 * the person they wait for and for nobody else; a decided step, a completed Task and a given
 * Acceptance disappear; the order by due state; keyset paging across the three sources that stays
 * stable while items are acted on; a Substitute's steps; the per-source access re-check; the
 * badge's counts and the Home card; the routes and their access cases; the demo personas. Then the
 * source registry: a registered source's items merged and paged with the built ones, a failing
 * source left out and reported, and the Inbox's own acknowledgement source, cleared per viewer.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { type RouteDefinition, decideCase, defineRequestType, openCase, registerRequestType, setSubstitute } from '../../../server/kernel/approvals';
import { demo as approvalsDemo } from '../../../server/kernel/approvals/demo';
import { acceptDocument, acceptanceToShow, createPolicy } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { demo as documentsDemo } from '../../../server/kernel/documents/demo';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { createContext } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import {
  type InboxItem, type InboxKind, type InboxSource, type InboxSourceItem, acknowledgementSeen, inbox, inboxCount, markSeen, registerInboxSource,
  requestAcknowledgement,
} from '../../../server/kernel/inbox';
import { demo } from '../../../server/kernel/inbox/demo';
import { homeCards } from '../../../server/kernel/nav';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { type TaskTemplateDefinition, completeTask, instantiateChecklist, publishTemplateVersion } from '../../../server/kernel/tasks';
import { demo as tasksDemo } from '../../../server/kernel/tasks/demo';
import { LocalDate } from '../../../server/kernel/time';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import countRoute from '../../../server/api/huvela/ui/inbox/count.get';
import inboxRoute from '../../../server/api/huvela/ui/inbox/index.get';
import seenRoute from '../../../server/api/huvela/ui/inbox/seen.post';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
  testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const ANCHOR = LocalDate.parse('2026-11-16');
const after = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' }) as const;
const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;
const ACTING = ['huvela.self.use', 'huvela.approvals.decide', 'huvela.tasks.use'] as const;

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(
    registerDefaults('access', accessDefaults),
    registerDefaults('documents', documentsDefaults),
    registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration }))),
  );
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/** The line manager decides, within two calendar days. */
const MANAGER: RouteDefinition = {
  stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 2, unit: 'calendar_days' } }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

function leaveType(): void {
  perTest.push(registerRequestType(defineRequestType({
    key: 'inbox-test.leave',
    labelKey: 'huvela.inbox-test.leave',
    subjectKind: testSubjectKind,
    facts: { days: 'number' },
    defaultRoute: MANAGER,
    async onResolved() {},
  })));
}

/** A late and a later Task for the line manager, and one for the employee herself. */
const REVIEW: TaskTemplateDefinition = {
  items: [
    { key: 'late', title: 'Confirm the job', owner: { kind: 'line_manager', level: 1 }, due: before(3), evidence: { kind: 'confirmation' } },
    { key: 'later', title: 'Plan the year', owner: { kind: 'line_manager', level: 1 }, due: after(5), evidence: { kind: 'none' } },
    { key: 'confirm', title: 'Confirm your data', owner: { kind: 'participant', role: 'employee' }, due: after(0), evidence: { kind: 'confirmation' } },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

interface Person {
  readonly relationshipId: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly le: Id;
  readonly manager: Person;
  readonly employee: Person;
  readonly outsider: Person;
  readonly managerUser: TestContext;
  readonly employeeUser: TestContext;
  readonly outsiderUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: ACTING });
  await linkFor(t, user, personId);
  return user;
}

/** Mário manages Eva; Otto is in the same Legal Entity and has nothing waiting. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [le] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le!, start: START });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: le!, start: START, managerId: manager.relationshipId });
  const outsider = t.people.addRelationship({ name: 'Otto Outsider', legalEntityId: le!, start: START });
  return {
    t,
    le: le!,
    manager,
    employee,
    outsider,
    managerUser: await userFor(t, 'manager', manager.personId),
    employeeUser: await userFor(t, 'employee', employee.personId),
    outsiderUser: await userFor(t, 'outsider', outsider.personId),
  };
}

/** One of each source: Eva's leave for Mário to decide, the review Checklist about Eva, and a policy for both to accept. */
async function arrange(w: World) {
  leaveType();
  const opened = await openCase(w.employeeUser.ctx, {
    requestType: 'inbox-test.leave',
    subject: { kind: testSubjectKind, id: newId(), personId: w.employee.personId, relationshipId: w.employee.relationshipId, legalEntityId: w.le },
    revision: '1',
    facts: { days: 3 },
  });
  if (opened.status === 'not_coverable') throw new Error('expected a case');
  const version = await publishTemplateVersion(w.t.ctx, { key: 'inbox-test.review', name: 'Review', definition: REVIEW });
  const started = await instantiateChecklist(w.t.ctx, {
    templateVersionId: version.id,
    anchor: ANCHOR,
    subject: { kind: testSubjectKind, id: newId(), relationshipId: w.employee.relationshipId },
    participants: { employee: [{ personId: w.employee.personId, userId: null }] },
  });
  const taskOf = (key: string) => started.tasks.find(item => item.key === key)!.taskId;
  await createPolicy(w.t.ctx, {
    legalEntityId: w.le,
    title: 'Code of conduct',
    text: 'Treat everyone with respect.',
    members: { list: [{ relationshipId: w.manager.relationshipId }, { relationshipId: w.employee.relationshipId }] },
  });
  return { caseId: opened.caseId, late: taskOf('late'), later: taskOf('later'), confirm: taskOf('confirm') };
}

const all = async (user: TestContext, kind?: InboxKind) => (await inbox(user.ctx, { kind: kind ?? null, limit: 100 })).items;
const shape = (items: readonly InboxItem[]) => items.map(item => [item.kind, item.title ?? item.titleKey, item.due, item.dueOn]);

describe('what waits for the current person', () => {
  it('merges the three sources for the person they wait for, in due order, and for nobody else', async () => {
    const w = await world();
    const arranged = await arrange(w);

    const mine = await inbox(w.managerUser.ctx, {});
    expect(shape(mine.items)).toEqual([
      ['task', 'Confirm the job', 'overdue', '2026-11-13'],
      ['approval', 'huvela.inbox-test.leave', 'dated', LocalDate.addDays(TODAY, 2)],
      ['task', 'Plan the year', 'dated', '2026-11-21'],
      ['acceptance', 'Code of conduct', 'undated', null],
    ]);
    expect(mine.next).toBeNull();
    expect(mine.counts).toEqual({ total: 4, overdue: 1, approval: 1, task: 2, acceptance: 1, work: 0, acknowledgement: 0 });
    expect(mine.unavailable).toEqual([]);
    const [late, approval, , acceptance] = mine.items;
    expect(late).toMatchObject({ id: `task:${arranged.late}`, source: 'tasks.pending_tasks', sourceId: arranged.late, party: { role: 'subject', name: 'Eva Employee' }, link: expect.stringContaining(arranged.late) });
    expect(approval).toMatchObject({ kind: 'approval', party: { role: 'requester', name: 'Eva Employee' }, onBehalfOf: null, approval: { caseId: arranged.caseId, stageKey: 'manager' } });
    expect(approval!.link).toContain(arranged.caseId);
    expect(acceptance).toMatchObject({ kind: 'acceptance', link: '/huvela/me/policies', acceptance: { title: 'Code of conduct', personId: w.manager.personId, state: 'pending' } });

    expect(shape(await all(w.employeeUser))).toEqual([
      ['task', 'Confirm your data', 'dated', '2026-11-16'],
      ['acceptance', 'Code of conduct', 'undated', null],
    ]);
    expect(await all(w.outsiderUser)).toEqual([]);
    expect(await inboxCount(w.outsiderUser.ctx, {})).toEqual({ total: 0, approval: 0, task: 0, acceptance: 0, work: 0, acknowledgement: 0 });
    expect(await inboxCount(w.managerUser.ctx, {})).toEqual({ total: 4, approval: 1, task: 2, acceptance: 1, work: 0, acknowledgement: 0 });
  });

  it('shows one kind on request, with the counts of every kind', async () => {
    const w = await world();
    await arrange(w);
    const tasks = await inbox(w.managerUser.ctx, { kind: 'task' });
    expect(tasks.items.map(item => item.kind)).toEqual(['task', 'task']);
    expect(tasks.counts).toMatchObject({ total: 4, approval: 1, task: 2, acceptance: 1 });
  });

  it('drops a decided step, a completed Task and a given Acceptance, acted on through their owners with the item\'s version', async () => {
    const w = await world();
    const arranged = await arrange(w);
    const items = await all(w.managerUser);
    const byKind = (kind: InboxKind) => items.find(item => item.kind === kind)!;

    await decideCase(w.managerUser.ctx, { caseId: arranged.caseId, outcome: 'approved' }, { expectedVersion: byKind('approval').version });
    expect((await all(w.managerUser)).map(item => item.kind)).toEqual(['task', 'task', 'acceptance']);

    const late = items.find(item => item.sourceId === arranged.late)!;
    await completeTask(w.managerUser.ctx, { taskId: arranged.late, evidence: { kind: 'confirmation', confirmed: true } }, { expectedVersion: late.version });
    expect((await all(w.managerUser)).map(item => item.sourceId)).not.toContain(arranged.late);

    const request = byKind('acceptance');
    const shown = await acceptanceToShow(w.managerUser.ctx, { requestId: request.sourceId });
    await acceptDocument(w.managerUser.ctx, { requestId: request.sourceId, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
    expect(shape(await all(w.managerUser))).toEqual([['task', 'Plan the year', 'dated', '2026-11-21']]);
    expect(await inboxCount(w.managerUser.ctx, {})).toEqual({ total: 1, approval: 0, task: 1, acceptance: 0, work: 0, acknowledgement: 0 });
    // Eva's own items are untouched.
    expect((await all(w.employeeUser)).map(item => item.kind)).toEqual(['task', 'acceptance']);
  });
});

describe('paging', () => {
  it('walks the three sources one page at a time, each item once and in order', async () => {
    const w = await world();
    await arrange(w);
    const whole = (await all(w.managerUser)).map(item => item.id);
    const walked: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page: Awaited<ReturnType<typeof inbox>> = await inbox(w.managerUser.ctx, { after: cursor, limit: 1 });
      walked.push(...page.items.map(item => item.id));
      cursor = page.next;
      if (!cursor) break;
    }
    expect(walked).toEqual(whole);
  });

  it('stays stable while items are acted on between pages', async () => {
    const w = await world();
    const arranged = await arrange(w);
    const first = await inbox(w.managerUser.ctx, { limit: 2 });
    expect(first.items.map(item => item.kind)).toEqual(['task', 'approval']);
    const approval = first.items[1]!;
    await decideCase(w.managerUser.ctx, { caseId: arranged.caseId, outcome: 'approved' }, { expectedVersion: approval.version });
    const second = await inbox(w.managerUser.ctx, { after: first.next, limit: 2 });
    expect(shape(second.items)).toEqual([
      ['task', 'Plan the year', 'dated', '2026-11-21'],
      ['acceptance', 'Code of conduct', 'undated', null],
    ]);
    expect(second.next).toBeNull();
    expect(second.counts.total).toBe(3);
  });

  it('refuses a cursor it did not write', async () => {
    const w = await world();
    await expect(inbox(w.managerUser.ctx, { after: 'not-a-cursor' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'inbox.cursor_invalid' } });
  });
});

describe('Substitutes and the access re-check per source', () => {
  it('shows a Substitute the steps they stand in for, naming the approver', async () => {
    const w = await world();
    const arranged = await arrange(w);
    const deputy = w.t.people.addRelationship({ name: 'Diana Deputy', legalEntityId: w.le, start: START });
    const deputyUser = await userFor(w.t, 'deputy', deputy.personId);
    await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: LocalDate.addDays(TODAY, -1), to: LocalDate.addDays(TODAY, 9) });
    const items = await all(deputyUser);
    expect(items.map(item => [item.kind, item.onBehalfOf])).toEqual([['approval', 'Mário Manager']]);
    expect(items[0]).toMatchObject({ approval: { caseId: arranged.caseId } });
  });

  it('reads a source only when the session may act on it: no approval steps without the right to decide, no Tasks without Tasks', async () => {
    const w = await world();
    await arrange(w);
    const selfOnly = await w.t.asUser({ id: 'manager', name: 'manager' }, { permissions: ['huvela.self.use'] });
    expect((await all(selfOnly)).map(item => item.kind)).toEqual(['acceptance']);
    expect(await inboxCount(selfOnly.ctx, {})).toEqual({ total: 1, approval: 0, task: 0, acceptance: 1, work: 0, acknowledgement: 0 });
    const noDecide = await w.t.asUser({ id: 'manager', name: 'manager' }, { permissions: ['huvela.self.use', 'huvela.tasks.use'] });
    expect((await inbox(noDecide.ctx, {})).counts).toMatchObject({ approval: 0, task: 2, acceptance: 1 });
  });

  it('shows nothing to a user linked to no Person', async () => {
    const w = await world();
    await arrange(w);
    const unlinked = await w.t.asUser({ id: 'unlinked', name: 'unlinked' }, { permissions: ACTING });
    expect(await inbox(unlinked.ctx, {})).toEqual({ items: [], next: null, counts: { total: 0, overdue: 0, approval: 0, task: 0, acceptance: 0, work: 0, acknowledgement: 0 }, unavailable: [], today: TODAY });
  });
});

describe('the Home card', () => {
  // The composition root, run by every test context, registers the card.
  it('shows everyone holding huvela.self.use for whom something waits the counts and the first three items, linking to the Inbox', async () => {
    const w = await world();
    await arrange(w);
    const cardOf = async (user: TestContext) => (await homeCards(user.ctx, {})).cards.find(card => card.id === 'inbox.pending');
    const card = await cardOf(w.managerUser);
    expect(card?.data).toMatchObject({ total: 4, overdue: 1, link: '/huvela/inbox' });
    const items = (card?.data as { items: { kind: string; due: string }[] }).items;
    expect(items.map(item => [item.kind, item.due])).toEqual([['task', 'overdue'], ['approval', 'dated'], ['task', 'dated']]);
    // Nothing waits for Otto: the card, a doorway to the Inbox, is not shown.
    expect(await cardOf(w.outsiderUser)).toBeUndefined();
  });
});

describe('the routes', () => {
  it('serve a page by kind and size, and the counts', async () => {
    const w = await world();
    await arrange(w);
    const page = await w.managerUser.request<{ items: InboxItem[]; next: string | null }>(inboxRoute, { query: { kind: 'task', limit: '1' } });
    expect(page.status).toBe(200);
    expect(page.body.items.map(item => item.title)).toEqual(['Confirm the job']);
    expect(page.body.next).not.toBeNull();
    const refused = await w.managerUser.request(inboxRoute, { query: { kind: 'notification' } });
    expect(refused).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
    const count = await w.managerUser.request(countRoute, {});
    expect(count).toMatchObject({ status: 200, body: { total: 4, approval: 1, task: 2, acceptance: 1 } });
  });
});

/** Something waits for the arranging user (Mário's step); another Organization's session sees an empty Inbox. */
async function arrangeForRoute(t: TestContext) {
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: legalEntityId!, start: START });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: legalEntityId!, start: START, managerId: manager.relationshipId });
  await linkFor(t, t, manager.personId);
  leaveType();
  await openCase(t.ctx, {
    requestType: 'inbox-test.leave',
    subject: { kind: testSubjectKind, id: newId(), personId: employee.personId, relationshipId: employee.relationshipId, legalEntityId: legalEntityId! },
    revision: '1',
  });
  return {};
}

describeAccessCases({
  name: 'GET /api/huvela/ui/inbox',
  route: inboxRoute,
  arrange: arrangeForRoute,
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [], next: null, counts: { total: 0 } } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/inbox/count',
  route: countRoute,
  arrange: arrangeForRoute,
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { total: 0 } }),
});

/** A source of review work held in memory, keyed by the Host User it waits for. */
function workSource(items: Readonly<Record<string, readonly InboxSourceItem[]>>, extra: Partial<InboxSource> = {}): InboxSource {
  const mine = (ctx: { actor: { kind: string; userId?: string } }) => (ctx.actor.kind === 'user' ? items[ctx.actor.userId!] ?? [] : []);
  return {
    key: 'inbox-test.review_work',
    kind: 'work',
    async pending(ctx) {
      return mine(ctx as never);
    },
    async count(ctx) {
      const own = mine(ctx as never);
      return { total: own.length, overdue: own.filter(item => item.overdue).length };
    },
    ...extra,
  };
}

const REVIEWS: Readonly<Record<string, readonly InboxSourceItem[]>> = {
  manager: [
    { id: 'review-1', titleKey: 'huvela.inbox-test.write_review', params: { name: 'Eva Employee' }, party: { role: 'subject', name: 'Eva Employee' }, dueOn: LocalDate.parse('2026-11-10'), overdue: true, link: '/huvela/inbox-test/reviews/1', version: 3, detail: { cycle: '2026' } },
    { id: 'review-2', title: 'Calibrate the team', dueOn: LocalDate.parse('2026-11-30'), link: '/huvela/inbox-test/reviews/2' },
  ],
};

describe('a registered source', () => {
  it('merges its items with the built ones, in due order, paged, and counts them', async () => {
    const w = await world();
    await arrange(w);
    perTest.push(registerInboxSource(workSource(REVIEWS)));

    const mine = await inbox(w.managerUser.ctx, {});
    expect(shape(mine.items)).toEqual([
      ['work', 'huvela.inbox-test.write_review', 'overdue', '2026-11-10'],
      ['task', 'Confirm the job', 'overdue', '2026-11-13'],
      ['approval', 'huvela.inbox-test.leave', 'dated', LocalDate.addDays(TODAY, 2)],
      ['task', 'Plan the year', 'dated', '2026-11-21'],
      ['work', 'Calibrate the team', 'dated', '2026-11-30'],
      ['acceptance', 'Code of conduct', 'undated', null],
    ]);
    expect(mine.items[0]).toEqual({
      id: 'inbox-test.review_work:review-1',
      kind: 'work',
      source: 'inbox-test.review_work',
      sourceId: 'review-1',
      title: null,
      titleKey: 'huvela.inbox-test.write_review',
      params: { name: 'Eva Employee' },
      documentType: null,
      party: { role: 'subject', name: 'Eva Employee' },
      onBehalfOf: null,
      since: null,
      dueOn: '2026-11-10',
      due: 'overdue',
      urgency: 'overdue',
      link: '/huvela/inbox-test/reviews/1',
      version: 3,
      detail: { cycle: '2026' },
    });
    expect(mine.counts).toEqual({ total: 6, overdue: 2, approval: 1, task: 2, acceptance: 1, work: 2, acknowledgement: 0 });
    expect(await inboxCount(w.managerUser.ctx, {})).toEqual({ total: 6, approval: 1, task: 2, acceptance: 1, work: 2, acknowledgement: 0 });
    expect((await inbox(w.managerUser.ctx, { kind: 'work' })).items.map(item => item.sourceId)).toEqual(['review-1', 'review-2']);
    // Eva has no review work.
    expect((await all(w.employeeUser)).map(item => item.kind)).toEqual(['task', 'acceptance']);

    const walked: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page: Awaited<ReturnType<typeof inbox>> = await inbox(w.managerUser.ctx, { after: cursor, limit: 2 });
      walked.push(...page.items.map(item => item.id));
      cursor = page.next;
      if (!cursor) break;
    }
    expect(walked).toEqual(mine.items.map(item => item.id));

    const card = (await homeCards(w.managerUser.ctx, {})).cards.find(entry => entry.id === 'inbox.pending');
    expect(card?.data).toMatchObject({ total: 6, overdue: 2, items: [{ kind: 'work', params: { name: 'Eva Employee' }, link: '/huvela/inbox-test/reviews/1' }, { kind: 'task' }, { kind: 'approval' }] });
  });

  it('is asked for the page it is for, and only when its kind is shown', async () => {
    const w = await world();
    const asked: unknown[] = [];
    perTest.push(registerInboxSource(workSource(REVIEWS, {
      async pending(_ctx, page) {
        asked.push(page);
        return REVIEWS.manager!;
      },
    })));
    const first = await inbox(w.managerUser.ctx, { limit: 1 });
    await inbox(w.managerUser.ctx, { after: first.next, limit: 1 });
    await inbox(w.managerUser.ctx, { kind: 'acceptance' });
    expect(asked).toEqual([
      { after: null, limit: 1 },
      { after: { due: 'overdue', dueOn: '2026-11-10', since: null }, limit: 1 },
    ]);
  });

  it('is read only for a viewer holding its Permission', async () => {
    const w = await world();
    perTest.push(registerInboxSource(workSource(REVIEWS, { permission: 'huvela.inbox_test.review' })));
    expect((await inbox(w.managerUser.ctx, {})).counts.work).toBe(0);
    expect((await inboxCount(w.managerUser.ctx, {})).work).toBe(0);
    const reviewer = await w.t.asUser({ id: 'manager', name: 'manager' }, { permissions: [...ACTING, 'huvela.inbox_test.review'] });
    expect((await inbox(reviewer.ctx, {})).counts.work).toBe(2);
  });

  it('that fails, even with a broken statement, is left out and reported while the rest is shown', async () => {
    const w = await world();
    await arrange(w);
    perTest.push(registerInboxSource(workSource(REVIEWS, {
      key: 'inbox-test.broken',
      async pending(ctx) {
        await ctx.tx.execute(sql`select * from "huvela"."no_such_table"`);
        return [];
      },
    })));
    perTest.push(registerInboxSource(workSource(REVIEWS, {
      key: 'inbox-test.uncountable',
      async count() {
        throw new Error('the source is down');
      },
    })));
    perTest.push(registerInboxSource(workSource({ manager: [{ id: 'no link', title: 'Nowhere' }] }, { key: 'inbox-test.wrong' })));
    const page = await inbox(w.managerUser.ctx, {});
    expect(page.items.map(item => item.kind)).toEqual(['task', 'approval', 'task', 'acceptance']);
    expect([...page.unavailable].sort()).toEqual(['inbox-test.broken', 'inbox-test.uncountable', 'inbox-test.wrong']);
    expect((await inboxCount(w.managerUser.ctx, {})).approval).toBe(1);
    const response = await w.managerUser.request<{ unavailable: string[] }>(inboxRoute, {});
    expect(response.status).toBe(200);
    expect(response.body.unavailable).toContain('inbox-test.broken');
  });

  it('is registered once under a key of its module, with the kinds a source may give', () => {
    const source = workSource(REVIEWS);
    perTest.push(registerInboxSource(source));
    expect(() => registerInboxSource(source)).not.toThrow();
    expect(() => registerInboxSource(workSource(REVIEWS))).toThrow(/registered twice/);
    expect(() => registerInboxSource(workSource(REVIEWS, { key: 'reviews' }))).toThrow(/<module>\.<snake_case>/);
    expect(() => registerInboxSource(workSource(REVIEWS, { key: 'tasks.pending_tasks' }))).toThrow(/built in/);
    expect(() => registerInboxSource(workSource(REVIEWS, { key: 'inbox-test.other', kind: 'approval' as never }))).toThrow(/work or acknowledgement/);
    expect(() => registerInboxSource(workSource(REVIEWS, { key: 'inbox-test.seen', kind: 'acknowledgement' }))).toThrow(/acknowledge\(\)/);
  });
});

const NOTICE = newId();

/** Asks Mário and Eva (Mário twice) to see the same notice, through the Inbox's own source. */
async function askBoth(w: World) {
  return requestAcknowledgement(w.t.ctx, {
    key: 'inbox-test.notice',
    subject: { kind: testSubjectKind, id: NOTICE, legalEntityId: w.le },
    recipients: [w.manager.personId, w.employee.personId, w.manager.personId],
    titleKey: 'huvela.inbox-test.canteen_hours',
    params: { hour: 11 },
    link: '/huvela/inbox-test/notices/1',
  });
}

describe('Inbox Acknowledgements', () => {
  it('wait for each Person asked, once, undated, until they say they saw it', async () => {
    const w = await world();
    const asked = await expectAuditEvent(w.t, { action: 'inbox.acknowledgement.requested', changed: ['inbox_acknowledgement.recipient_person_id'] }, () => askBoth(w));
    expect(asked.created).toHaveLength(2);
    expect((await askBoth(w)).created).toEqual([]);

    const [item] = await all(w.managerUser);
    expect(item).toMatchObject({
      kind: 'acknowledgement',
      source: 'inbox.acknowledgements',
      titleKey: 'huvela.inbox-test.canteen_hours',
      params: { hour: 11 },
      due: 'undated',
      dueOn: null,
      since: w.t.clock.now(),
      link: '/huvela/inbox-test/notices/1',
      version: 1,
      detail: null,
    });
    expect((await inbox(w.managerUser.ctx, {})).counts).toMatchObject({ total: 1, acknowledgement: 1 });
    expect(await inboxCount(w.employeeUser.ctx, {})).toMatchObject({ total: 1, acknowledgement: 1 });
    expect(await all(w.outsiderUser)).toEqual([]);
  });

  it('clear for the viewer who saw it only, with an audit event and an outbox event', async () => {
    const w = await world();
    await askBoth(w);
    const [item] = await all(w.managerUser);
    await expectAuditEvent(w.t, { action: 'inbox.acknowledgement.seen', subject: { personId: w.manager.personId }, changed: ['inbox_acknowledgement.seen_at'] }, () =>
      markSeen(w.managerUser.ctx, { id: item!.id }));
    expect(await all(w.managerUser)).toEqual([]);
    expect(await inboxCount(w.managerUser.ctx, {})).toMatchObject({ total: 0, acknowledgement: 0 });
    expect((await all(w.employeeUser)).map(entry => entry.kind)).toEqual(['acknowledgement']);
    const events = await w.t.db.select({ data: outboxEvent.data }).from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, acknowledgementSeen.type)));
    expect(events).toEqual([{ data: expect.objectContaining({ acknowledgementId: item!.sourceId, key: 'inbox-test.notice', personId: w.manager.personId }) }]);

    // Seen already, someone else's, another kind or made up: not found.
    await expect(markSeen(w.managerUser.ctx, { id: item!.id })).rejects.toMatchObject({ code: 'not_found' });
    const [evas] = await all(w.employeeUser);
    await expect(markSeen(w.managerUser.ctx, { id: evas!.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(markSeen(w.managerUser.ctx, { id: 'inbox.acknowledgements:not-an-id' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(markSeen(w.managerUser.ctx, { id: 'task:whatever' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await all(w.employeeUser)).map(entry => entry.kind)).toEqual(['acknowledgement']);
  });

  it('are refused without a key of the asking module, a title or a recipient', async () => {
    const w = await world();
    const base = { key: 'inbox-test.notice', subject: { kind: testSubjectKind, id: newId() }, recipients: [w.employee.personId], title: 'Hello' };
    await expect(requestAcknowledgement(w.t.ctx, { ...base, key: 'notice' })).rejects.toMatchObject({ details: { rule: 'inbox.acknowledgement_key_invalid' } });
    await expect(requestAcknowledgement(w.t.ctx, { ...base, title: ' ' })).rejects.toMatchObject({ details: { rule: 'inbox.acknowledgement_title_missing' } });
    await expect(requestAcknowledgement(w.t.ctx, { ...base, recipients: [] })).rejects.toMatchObject({ details: { rule: 'inbox.acknowledgement_recipients_missing' } });
    await expect(requestAcknowledgement(w.t.ctx, { ...base, link: 'https://example.com' })).rejects.toMatchObject({ details: { rule: 'inbox.acknowledgement_link_invalid' } });
  });

  it('of a registered source are recorded by that source', async () => {
    const w = await world();
    const seen: string[] = [];
    const waiting = new Set(['notice-1', 'notice-2']);
    const source: InboxSource = {
      key: 'inbox-test.read_confirmations',
      kind: 'acknowledgement',
      async pending() {
        return [...waiting].map(id => ({ id, title: `Announcement ${id}` }));
      },
      async count() {
        return { total: waiting.size, overdue: 0 };
      },
      async acknowledge(ctx, item) {
        if (!waiting.delete(item.id)) return false;
        seen.push(item.id);
        await recordTestAuditEvent(ctx, 'inbox-test.notice.seen');
        return true;
      },
    };
    perTest.push(registerInboxSource(source));
    const items = await all(w.employeeUser, 'acknowledgement');
    expect(items.map(item => item.id)).toEqual(['inbox-test.read_confirmations:notice-1', 'inbox-test.read_confirmations:notice-2']);
    await markSeen(w.employeeUser.ctx, { id: items[0]!.id });
    expect(seen).toEqual(['notice-1']);
    await expect(markSeen(w.employeeUser.ctx, { id: items[0]!.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('inbox-test.notice.seen');
  });

  it('are seen through the route', async () => {
    const w = await world();
    await askBoth(w);
    const [item] = await all(w.employeeUser);
    const response = await w.employeeUser.request(seenRoute, { method: 'POST', body: { id: item!.id } });
    expect(response).toMatchObject({ status: 200, body: { id: item!.id } });
    expect(await all(w.employeeUser)).toEqual([]);
    expect(await w.employeeUser.request(seenRoute, { method: 'POST', body: {} })).toMatchObject({ status: 400 });
  });
});

describeAccessCases({
  name: 'POST /api/huvela/ui/inbox/seen',
  route: seenRoute,
  async arrange(t) {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: legalEntityId!, start: START });
    await linkFor(t, t, person.personId);
    const asked = await requestAcknowledgement(t.ctx, { key: 'inbox-test.notice', subject: { kind: testSubjectKind, id: newId() }, recipients: [person.personId], title: 'Hello' });
    return { method: 'POST', body: { id: `inbox.acknowledgements:${asked.created[0]}` } };
  },
});

describe('the demo', () => {
  it('gives every persona an Inbox with the kinds the shared story leaves for it', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await loadDemo(ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'approvals', demo: approvalsDemo },
        { module: 'tasks', demo: tasksDemo },
        { module: 'documents', demo: documentsDemo },
        { module: 'inbox', demo },
      ],
    });
    const pageOf = async (key: string) => {
      const persona = await t.asUser({ id: `demo-persona:${key}`, name: key }, { permissions: ACTING });
      const personaCtx = createContext({ host: { ...host, session: persona.session }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
      return inbox(personaCtx, { limit: 100 });
    };
    const kindsOf = async (key: string) => new Set((await pageOf(key)).items.map(item => item.kind));
    expect(await kindsOf('employee')).toEqual(new Set(['task', 'acceptance', 'acknowledgement']));
    // The manager's Inbox shows the split view: fifteen items or more, in every urgency group, approvals
    // she may approve without input (the bulk bar) and one she decides on the plant manager's behalf.
    const manager = await pageOf('manager');
    expect(new Set(manager.items.map(item => item.kind))).toEqual(new Set(['approval', 'task', 'acknowledgement']));
    expect(manager.items.length).toBeGreaterThanOrEqual(15);
    expect(new Set(manager.items.map(item => item.urgency))).toEqual(new Set(['overdue', 'today', 'this_week', 'later']));
    const approvals = manager.items.filter((item): item is Extract<InboxItem, { kind: 'approval' }> => item.kind === 'approval');
    expect(approvals.filter(item => item.approval.stepKind !== 'sole_authority').length).toBeGreaterThanOrEqual(2);
    expect(approvals.filter(item => item.onBehalfOf !== null)).toHaveLength(1);
    expect(await kindsOf('hr_generalist')).toEqual(new Set(['approval', 'task']));
    expect(await kindsOf('administrator')).toEqual(new Set(['approval', 'task']));
    expect(await kindsOf('payroll_analyst')).toEqual(new Set(['task', 'acceptance']));
  });
});
