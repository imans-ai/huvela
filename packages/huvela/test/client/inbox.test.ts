/**
 * The pure part of the Inbox screens: an item's title, context, action and due state in words, the
 * navigation badge written on the Inbox's row, and the renderer a registered source's items get.
 */
import { describe, expect, it } from 'vitest';
import { INBOX_NAV_ITEM, inboxChanged, onInboxChanged, setNavBadge } from '../../app/kernel/inbox/badge';
import { type InboxItem, actionLabel, badgeText, dueColor, dueText, itemContext, itemTitle } from '../../app/kernel/inbox/forms';
import { createInboxRendererRegistry } from '../../app/kernel/inbox/renderers';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const copy: Record<string, string> = { 'huvela.documents.types.policy': 'Policy', 'huvela.tasks.builtin.review': 'Review the access' };
const translated = (key: string, params?: Record<string, unknown>) => copy[key] ?? t(key, params);

const task: InboxItem = {
  id: 'task:t1',
  kind: 'task',
  source: 'tasks.pending_tasks',
  sourceId: 't1',
  title: 'Plan the year',
  titleKey: null,
  params: null,
  documentType: null,
  party: { role: 'subject', name: 'Eva' },
  onBehalfOf: null,
  since: null,
  dueOn: '2026-11-13',
  due: 'overdue',
  urgency: 'overdue',
  link: '/huvela/tasks/t1',
  version: 1,
  task: { listId: 'l1', templateName: 'Review', templateNameKey: null, requirement: 'none' },
};

describe('an Inbox item in words', () => {
  it('names an item by its copy key, else its own title, else its Document type, else its kind', () => {
    expect(itemTitle({ kind: 'task', title: 'Plan', titleKey: 'huvela.tasks.builtin.review', documentType: null }, translated)).toBe('Review the access');
    expect(itemTitle({ kind: 'task', title: 'Plan', titleKey: 'huvela.tasks.builtin.unknown', documentType: null }, translated)).toBe('Plan');
    expect(itemTitle({ kind: 'acceptance', title: null, titleKey: null, documentType: 'policy' }, translated)).toBe('Policy');
    expect(itemTitle({ kind: 'acceptance', title: null, titleKey: null, documentType: 'house_rules' }, translated)).toBe('house_rules');
    expect(itemTitle({ kind: 'approval', title: null, titleKey: null, documentType: null }, translated)).toBe('huvela.inbox.kinds.approval');
  });

  it('says what kind of work it is and who it is about, the action and the due state', () => {
    expect(itemContext(task, t)).toBe('huvela.inbox.kinds.task · huvela.inbox.party.subject {"name":"Eva"}');
    expect(itemContext({ ...task, party: null }, t)).toBe('huvela.inbox.kinds.task');
    expect(actionLabel(task, t)).toBe('huvela.inbox.actions.task');
    const day = (date: string) => `day ${date}`;
    expect(dueText(task, t, day)).toBe('huvela.inbox.due.overdue_since {"date":"day 2026-11-13"}');
    expect(dueText({ due: 'dated', dueOn: '2026-11-20' }, t, day)).toBe('huvela.inbox.due.on {"date":"day 2026-11-20"}');
    expect(dueText({ due: 'undated', dueOn: null }, t, day)).toBe('huvela.inbox.due.none');
    expect(dueColor('overdue')).toBe('error');
    expect(dueColor('dated')).toBe('neutral');
  });
});

const notice: InboxItem = {
  ...task,
  id: 'inbox.acknowledgements:k1',
  kind: 'acknowledgement',
  source: 'inbox.acknowledgements',
  sourceId: 'k1',
  title: null,
  titleKey: 'huvela.inbox-test.canteen',
  params: { hour: 11 },
  party: null,
  dueOn: null,
  due: 'undated',
  urgency: 'later',
  link: null,
  detail: null,
};

describe('an item of a registered source in words', () => {
  it('fills its copy key with its parameters and names its own action', () => {
    expect(itemTitle(notice, t)).toBe('huvela.inbox-test.canteen {"hour":11}');
    expect(itemTitle({ ...notice, params: null }, (key: string) => (key === 'huvela.inbox-test.canteen' ? 'Canteen' : key))).toBe('Canteen');
    expect(itemContext(notice, t)).toBe('huvela.inbox.kinds.acknowledgement');
    expect(actionLabel(notice, t)).toBe('huvela.inbox.actions.acknowledgement');
    expect(actionLabel({ kind: 'work' }, t)).toBe('huvela.inbox.actions.work');
  });
});

describe('the renderers of registered sources', () => {
  const ReviewWork = { name: 'ReviewWorkPane' };

  it('give a source its registered pane, and the default pane (none) to every other', () => {
    const renderers = createInboxRendererRegistry();
    renderers.register({ source: 'performance.review_work', pane: ReviewWork });
    expect(renderers.rendererFor('performance.review_work')?.pane).toBe(ReviewWork);
    expect(renderers.rendererFor('intranet.read_confirmations')).toBeNull();
    expect(renderers.rendererFor(notice.source)).toBeNull();
  });

  it('replace a source registered again, and refuse a key that is not a source key', () => {
    const renderers = createInboxRendererRegistry();
    const Again = { name: 'Again' };
    renderers.register({ source: 'performance.review_work', pane: ReviewWork });
    renderers.register({ source: 'performance.review_work', pane: Again });
    expect(renderers.rendererFor('performance.review_work')?.pane).toBe(Again);
    expect(() => renderers.register({ source: 'review work', pane: ReviewWork })).toThrow(/<module>\.<snake_case>/);
  });

  it('approve with no input only the items of a bulk approvable source that its approval accepts', () => {
    const renderers = createInboxRendererRegistry();
    renderers.register({
      source: 'tasks.pending_tasks',
      pane: ReviewWork,
      bulkApprovable: true,
      approval: item => (item.kind === 'task' && item.task.requirement === 'none' ? { path: `/api/huvela/ui/tasks/${item.sourceId}/complete`, input: {}, expectedVersion: item.version } : null),
    });
    renderers.register({ source: 'inbox.acknowledgements', pane: ReviewWork });
    expect(renderers.approvalOf(task)).toEqual({ path: '/api/huvela/ui/tasks/t1/complete', input: {}, expectedVersion: 1 });
    expect(renderers.approvalOf({ ...task, task: { ...task.task, requirement: 'document' } })).toBeNull();
    expect(renderers.approvalOf(notice)).toBeNull();
    expect(() => renderers.register({ source: 'performance.review_work', bulkApprovable: true })).toThrow(/approval\(item\)/);
  });
});

describe('the navigation badge', () => {
  it('shows nothing at zero and caps at 99+', () => {
    expect(badgeText(0)).toBeUndefined();
    expect(badgeText(7)).toBe('7');
    expect(badgeText(120)).toBe('99+');
  });

  it('writes the count on the Inbox row of whichever manifest has it, and removes it at zero', () => {
    const manifests = [
      { nav: [{ items: [{ id: 'host-team' }] }] },
      { nav: [{ items: [{ id: 'huvela-home' }, { id: 'group', children: [{ id: INBOX_NAV_ITEM }] }] }] },
    ];
    expect(setNavBadge(manifests, INBOX_NAV_ITEM, '3')).toBe(true);
    expect(manifests[1]!.nav[0]!.items[1]!.children![0]).toEqual({ id: INBOX_NAV_ITEM, badge: '3' });
    expect(setNavBadge(manifests, INBOX_NAV_ITEM, undefined)).toBe(true);
    expect(manifests[1]!.nav[0]!.items[1]!.children![0]).toEqual({ id: INBOX_NAV_ITEM });
    expect(setNavBadge([{}], INBOX_NAV_ITEM, '1')).toBe(false);
  });

  it('tells listeners when a screen says the Inbox changed, until they stop', () => {
    let heard = 0;
    const stop = onInboxChanged(() => {
      heard += 1;
    });
    inboxChanged();
    stop();
    inboxChanged();
    expect(heard).toBe(1);
  });
});
