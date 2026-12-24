/**
 * What the Inbox's split view reads, through the entry point: each waiting item's urgency (overdue,
 * today, this week, later) read on the page's day; the history of what the viewer already decided,
 * completed, accepted or saw, newest first and paged; and a bulk approval, which is each item
 * decided through the approvals module's own decision with the item's version, one of them refused
 * while the others are decided and audited as single decisions are.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type RouteDefinition, decideCase, defineRequestType, openCase, registerRequestType, withdrawCase } from '../../../server/kernel/approvals';
import { acceptDocument, acceptanceToShow, createPolicy } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, newId } from '../../../server/kernel/ids';
import {
  type InboxHistoryItem, type InboxItem, type InboxSource, inbox, inboxHistory, markSeen, registerInboxSource, requestAcknowledgement,
} from '../../../server/kernel/inbox';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { type TaskTemplateDefinition, completeTask, instantiateChecklist, publishTemplateVersion } from '../../../server/kernel/tasks';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import historyRoute from '../../../server/api/huvela/ui/inbox/history.get';
import {
  type TestContext, TEST_NOW, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities, testSubjectKind,
} from '../../support';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const ACTING = ['huvela.self.use', 'huvela.approvals.decide', 'huvela.tasks.use'] as const;
const after = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' }) as const;
const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;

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

function claimType(): void {
  perTest.push(registerRequestType(defineRequestType({
    key: 'inbox-split.claim',
    labelKey: 'huvela.inbox-split.claim',
    subjectKind: testSubjectKind,
    facts: { amount: 'number' },
    defaultRoute: MANAGER,
    async onResolved() {},
  })));
}

/** One Task in every urgency group for the line manager, anchored on today. */
const ROUTINE: TaskTemplateDefinition = {
  items: [
    { key: 'late', title: 'Late', owner: { kind: 'line_manager', level: 1 }, due: before(2), evidence: { kind: 'none' } },
    { key: 'today', title: 'Today', owner: { kind: 'line_manager', level: 1 }, due: after(0), evidence: { kind: 'none' } },
    { key: 'week', title: 'This week', owner: { kind: 'line_manager', level: 1 }, due: after(6), evidence: { kind: 'none' } },
    { key: 'later', title: 'Later', owner: { kind: 'line_manager', level: 1 }, due: after(7), evidence: { kind: 'none' } },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly le: Id;
  readonly manager: { readonly relationshipId: Id; readonly personId: Id };
  readonly employee: { readonly relationshipId: Id; readonly personId: Id };
  readonly managerUser: TestContext;
  readonly employeeUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: ACTING });
  await linkFor(t, user, personId);
  return user;
}

/** Mário manages Eva, on a clock the test moves. */
async function world(): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [le] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le!, start: START });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: le!, start: START, managerId: manager.relationshipId });
  return {
    t,
    clock,
    le: le!,
    manager,
    employee,
    managerUser: await userFor(t, 'manager', manager.personId),
    employeeUser: await userFor(t, 'employee', employee.personId),
  };
}

/** Eva asks Mário to decide a claim. */
async function claim(w: World, amount: number): Promise<Id> {
  const opened = await openCase(w.employeeUser.ctx, {
    requestType: 'inbox-split.claim',
    subject: { kind: testSubjectKind, id: newId(), personId: w.employee.personId, relationshipId: w.employee.relationshipId, legalEntityId: w.le },
    revision: '1',
    facts: { amount },
  });
  if (opened.status === 'not_coverable') throw new Error('expected a case');
  return opened.caseId;
}

async function routine(w: World) {
  const version = await publishTemplateVersion(w.t.ctx, { key: 'inbox-split.routine', name: 'Routine', definition: ROUTINE });
  const started = await instantiateChecklist(w.t.ctx, {
    templateVersionId: version.id,
    anchor: TODAY,
    subject: { kind: testSubjectKind, id: newId(), relationshipId: w.employee.relationshipId },
  });
  return (key: string) => started.tasks.find(item => item.key === key)!.taskId;
}

const pending = async (user: TestContext) => (await inbox(user.ctx, { limit: 100 })).items;

describe('the urgency of what waits', () => {
  it('puts each item in overdue, today, this week or later, read on the page\'s day', async () => {
    const w = await world();
    claimType();
    await claim(w, 10);
    await routine(w);
    await requestAcknowledgement(w.t.ctx, {
      key: 'inbox-split.notice',
      subject: { kind: testSubjectKind, id: newId(), legalEntityId: w.le },
      recipients: [w.manager.personId],
      title: 'The canteen opens at eleven',
    });

    const page = await inbox(w.managerUser.ctx, { limit: 100 });
    expect(page.today).toBe(TODAY);
    expect(page.items.map(item => [item.title ?? item.titleKey, item.urgency])).toEqual([
      ['Late', 'overdue'],
      ['Today', 'today'],
      ['huvela.inbox-split.claim', 'this_week'],
      ['This week', 'this_week'],
      ['Later', 'later'],
      ['The canteen opens at eleven', 'later'],
    ]);
    const [approval] = page.items.filter((item): item is Extract<InboxItem, { kind: 'approval' }> => item.kind === 'approval');
    expect(approval?.approval.stepKind).toBe('approver');

    // Two days on, the claim is due today and the week reaches the later Task.
    w.clock.advance(Duration.hours(48));
    const moved = await pending(w.managerUser);
    expect(moved.map(item => [item.title ?? item.titleKey, item.urgency])).toEqual([
      ['Late', 'overdue'],
      ['Today', 'overdue'],
      ['huvela.inbox-split.claim', 'today'],
      ['This week', 'this_week'],
      ['Later', 'this_week'],
      ['The canteen opens at eleven', 'later'],
    ]);
  });
});

const outcomes = (items: readonly InboxHistoryItem[]) => items.map(item => [item.kind, item.title ?? item.titleKey, item.outcome]);

describe('the history', () => {
  it('lists what the viewer decided, completed, accepted and saw, newest first, and only theirs', async () => {
    const w = await world();
    claimType();
    const taskOf = await routine(w);
    const caseId = await claim(w, 20);
    await createPolicy(w.t.ctx, {
      legalEntityId: w.le,
      title: 'Code of conduct',
      text: 'Treat everyone with respect.',
      members: { list: [{ relationshipId: w.manager.relationshipId }] },
    });
    await requestAcknowledgement(w.t.ctx, {
      key: 'inbox-split.notice',
      subject: { kind: testSubjectKind, id: newId(), legalEntityId: w.le },
      recipients: [w.manager.personId],
      title: 'The canteen opens at eleven',
    });
    expect((await inboxHistory(w.managerUser.ctx, {})).items).toEqual([]);
    const items = await pending(w.managerUser);
    const of = (kind: InboxItem['kind']) => items.find(item => item.kind === kind)!;

    w.clock.advance(Duration.hours(1));
    await decideCase(w.managerUser.ctx, { caseId, outcome: 'rejected', comment: 'Over the limit.' }, { expectedVersion: of('approval').version });
    w.clock.advance(Duration.hours(1));
    const late = items.find(item => item.sourceId === taskOf('late'))!;
    await completeTask(w.managerUser.ctx, { taskId: late.sourceId as Id, evidence: { kind: 'none' } }, { expectedVersion: late.version });
    w.clock.advance(Duration.hours(1));
    const request = of('acceptance');
    const shown = await acceptanceToShow(w.managerUser.ctx, { requestId: request.sourceId as Id });
    await acceptDocument(w.managerUser.ctx, { requestId: request.sourceId as Id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
    w.clock.advance(Duration.hours(1));
    await markSeen(w.managerUser.ctx, { id: of('acknowledgement').id });

    const history = await inboxHistory(w.managerUser.ctx, {});
    expect(outcomes(history.items)).toEqual([
      ['acknowledgement', 'The canteen opens at eleven', 'seen'],
      ['acceptance', 'Code of conduct', 'accepted'],
      ['task', 'Late', 'completed'],
      ['approval', 'huvela.inbox-split.claim', 'rejected'],
    ]);
    expect(history.next).toBeNull();
    expect(history.unavailable).toEqual([]);
    expect(history.items[3]).toMatchObject({ party: { role: 'requester', name: 'Eva Employee' }, link: expect.stringContaining(caseId) });
    expect(history.items[2]).toMatchObject({ party: { role: 'subject', name: 'Eva Employee' }, link: expect.stringContaining(late.sourceId) });
    expect(history.items.map(item => item.decidedAt)).toEqual([...history.items.map(item => item.decidedAt)].sort().reverse());

    expect(outcomes((await inboxHistory(w.managerUser.ctx, { kind: 'task' })).items)).toEqual([['task', 'Late', 'completed']]);
    expect((await inboxHistory(w.employeeUser.ctx, {})).items).toEqual([]);
    // What was decided has left what waits.
    expect((await pending(w.managerUser)).map(item => item.kind)).toEqual(['task', 'task', 'task']);
  });

  it('pages newest first, each item once, through decisions taken at the same instant', async () => {
    const w = await world();
    claimType();
    const cases = [await claim(w, 1), await claim(w, 2), await claim(w, 3)];
    const items = await pending(w.managerUser);
    // Two decisions at one instant, the third an hour later.
    for (const [index, caseId] of cases.entries()) {
      if (index === 2) w.clock.advance(Duration.hours(1));
      const item = items.find(entry => entry.kind === 'approval' && entry.approval.caseId === caseId)!;
      await decideCase(w.managerUser.ctx, { caseId, outcome: 'approved' }, { expectedVersion: item.version });
    }
    const whole = (await inboxHistory(w.managerUser.ctx, { limit: 100 })).items.map(item => item.id);
    expect(whole).toHaveLength(3);
    const walked: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page: Awaited<ReturnType<typeof inboxHistory>> = await inboxHistory(w.managerUser.ctx, { after: cursor, limit: 1 });
      walked.push(...page.items.map(item => item.id));
      cursor = page.next;
      if (!cursor) break;
    }
    expect(walked).toEqual(whole);
    await expect(inboxHistory(w.managerUser.ctx, { after: 'not-a-cursor' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'inbox.cursor_invalid' } });
  });

  it('takes a registered source\'s history, and leaves out a source that fails', async () => {
    const w = await world();
    const source = (key: string, history: InboxSource['history']): InboxSource => ({
      key,
      kind: 'work',
      async pending() {
        return [];
      },
      async count() {
        return { total: 0, overdue: 0 };
      },
      history,
    });
    perTest.push(registerInboxSource(source('inbox-split.reviews', async () => [
      { id: 'review-1', title: 'Review of Eva', decidedAt: Instant.plus(TEST_NOW, Duration.hours(-2)), outcome: 'done', link: '/huvela/inbox-split/reviews/1' },
    ])));
    perTest.push(registerInboxSource(source('inbox-split.broken', async () => {
      throw new Error('down');
    })));
    const history = await inboxHistory(w.managerUser.ctx, {});
    expect(history.items).toEqual([expect.objectContaining({ id: 'inbox-split.reviews:review-1', kind: 'work', source: 'inbox-split.reviews', outcome: 'done' })]);
    expect(history.unavailable).toEqual(['inbox-split.broken']);
  });

  it('is served by its route, by kind and size', async () => {
    const w = await world();
    claimType();
    const caseId = await claim(w, 5);
    const [item] = await pending(w.managerUser);
    await decideCase(w.managerUser.ctx, { caseId, outcome: 'approved' }, { expectedVersion: item!.version });
    const response = await w.managerUser.request<{ items: InboxHistoryItem[]; next: string | null }>(historyRoute, { query: { kind: 'approval', limit: '10' } });
    expect(response.status).toBe(200);
    expect(response.body.items.map(entry => entry.outcome)).toEqual(['approved']);
    expect(await w.managerUser.request(historyRoute, { query: { kind: 'notification' } })).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/inbox/history',
  route: historyRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [], next: null } }),
});

describe('a bulk approval', () => {
  it('decides each item through the decision command with its version, audits each, and reports the one refused with its reason', async () => {
    const w = await world();
    claimType();
    const cases = [await claim(w, 11), await claim(w, 12), await claim(w, 13)];
    const selection = (await pending(w.managerUser)).filter((item): item is Extract<InboxItem, { kind: 'approval' }> => item.kind === 'approval');
    expect(selection).toHaveLength(3);
    // Eva withdraws the second claim after Mário selected it.
    const withdrawn = cases[1]!;
    const status = selection.find(item => item.approval.caseId === withdrawn)!;
    await withdrawCase(w.employeeUser.ctx, { caseId: withdrawn, reason: null }, { expectedVersion: status.version });

    const before = (await auditEventsOf(w.t)).length;
    const results: { id: string; ok: boolean; code?: string }[] = [];
    for (const item of selection) {
      try {
        await decideCase(w.managerUser.ctx, { caseId: item.approval.caseId, outcome: 'approved' }, { expectedVersion: item.version });
        results.push({ id: item.id, ok: true });
      }
      catch (error) {
        if (!(error instanceof HuvelaError)) throw error;
        results.push({ id: item.id, ok: false, code: error.code });
      }
    }
    expect(results.filter(result => result.ok)).toHaveLength(2);
    const refused = results.filter(result => !result.ok);
    expect(refused).toEqual([{ id: status.id, ok: false, code: expect.any(String) }]);
    const decided = (await auditEventsOf(w.t)).slice(before).filter(event => event.action === 'approvals.approval_case.decided');
    expect(decided.map(event => event.subject.id).sort()).toEqual([cases[0], cases[2]].sort());
    expect(await pending(w.managerUser)).toEqual([]);
    expect((await inboxHistory(w.managerUser.ctx, {})).items.map(item => item.outcome)).toEqual(['approved', 'approved']);
  });
});
