/**
 * The `moderation` group of the intranet through its entry point: Content Reports once per person,
 * the immediate hiding, the report threshold and its unit rule, no safeguard on official
 * announcements, decisions by non-parties, the one appeal and who may not decide it, the Publishing
 * Restriction (one Space at once, every Space with a second moderator), the hand-over to the ethics
 * channel through a fake intake, typed errors, audit events, and the access cases: no reporter is
 * named outside the moderators' case view, and nobody reads another person's reactions or reports.
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterEach, describe, expect, it } from 'vitest';
import {
  WARNING_CODES, appeal, comment, confirmGuidelines, decide, endRestriction, handOverToEthics, moderationCase, moderationQueue, publication, publish, report,
  restrictPublishing, saveAnnouncement, saveIssuer, savePost, setReaction, thread,
} from '../../../server/areas/intranet';
import { getEthicsReferral, listEthicsReferrals, saveEthicsChannel } from '../../../server/areas/governance';
import { registerEthicsIntake } from '../../../server/areas/intranet/ports';
import { type Id, newId } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { Instant, manualClock } from '../../../server/kernel/time';
import { ensureDefaults } from '../../../server/kernel/seeding';
import queueRoute from '../../../server/api/huvela/ui/intranet/moderation/index.get';
import caseRoute from '../../../server/api/huvela/ui/intranet/moderation/[caseId].get';
import { auditEventsOf, describeAccessCases, expectAuditEvent, linkFor, testLegalEntities } from '../../support';
import { day, world } from './world';

const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const READER: PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.post'];
const MODERATOR: PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.moderate'];
const p = (text: string) => `<p>${text}</p>`;
const PLANT = newId();
const OFFICE = newId();

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

/** A plant: readers in two units, a manager of one of them, and two moderators. */
async function setUp() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await ensureDefaults(w.t.ctx);
  const add = (name: string, unit: Id, managerId: Id | null = null) =>
    w.t.people.addRelationship({ name, legalEntityId: w.first, start: day('2022-03-01'), unitIds: [unit], managerId });
  const boss = add('Beto Chefe', PLANT);
  const people = {
    author: add('Ana Autora', PLANT),
    r1: add('Rita Um', PLANT, boss.relationshipId),
    r2: add('Raul Dois', PLANT),
    r3: add('Rosa Três', PLANT),
    r4: add('Rui Quatro', OFFICE),
    mod1: add('Marta Moderadora', OFFICE),
    mod2: add('Mauro Moderador', OFFICE),
    boss,
  };
  const as = async (key: keyof typeof people, permissions: PermissionCode[]) => {
    const context = await w.t.asUser({ id: `user-${key}`, name: key }, { permissions });
    await linkFor(w.t, context, people[key].personId);
    return context;
  };
  const users = {
    author: await as('author', READER),
    r1: await as('r1', READER),
    r2: await as('r2', READER),
    r3: await as('r3', READER),
    r4: await as('r4', READER),
    mod1: await as('mod1', [...READER, ...MODERATOR]),
    mod2: await as('mod2', [...READER, ...MODERATOR]),
    boss: await as('boss', [...READER, ...MODERATOR]),
  };
  for (const user of Object.values(users)) await confirmGuidelines(user.ctx, { version: 1 });
  const post = await savePost(users.author.ctx, { bodyHtml: p('Texto de exemplo que alguém achou ofensivo.') });
  return { ...w, clock, people, users, post };
}

type Setting = Awaited<ReturnType<typeof setUp>>;

const target = (s: Setting) => ({ kind: 'publication' as const, id: s.post.id });

async function caseOf(s: Setting) {
  const queue = await moderationQueue(s.users.mod1.ctx, {});
  return queue.items.find(item => item.target.id === s.post.id)!;
}

describe('Content Reports', () => {
  it('are made once by someone who sees the content and is not its author', async () => {
    const s = await setUp();
    const made = await expectAuditEvent(s.t, { action: 'intranet.content.reported', subject: { kind: 'intranet_moderation_case' }, reason: 'offensive' },
      () => report(s.users.r1.ctx, { target: target(s), reason: 'offensive', note: 'Achei desrespeitoso.' }));
    expect(made).toMatchObject({ hidden: false, ethics: null });
    await expect(report(s.users.r1.ctx, { target: target(s), reason: 'spam' })).rejects.toMatchObject({ details: { rule: 'already_reported' } });
    await expect(report(s.users.author.ctx, { target: target(s), reason: 'spam' })).rejects.toMatchObject({ details: { rule: 'own_content' } });
    const agency = await s.user('agency', READER);
    await expect(report(agency.ctx, { target: target(s), reason: 'spam' })).rejects.toMatchObject({ code: 'not_found' });
    // No audit event names the reporter as its subject.
    expect((await auditEventsOf(s.t)).filter(event => event.subject.personId === s.people.r1.personId && event.action.startsWith('intranet.content'))).toEqual([]);
  });

  it('hide the item pending review at the third reporter, unless all three belong to one unit of a Space spanning several', async () => {
    const s = await setUp();
    await report(s.users.r1.ctx, { target: target(s), reason: 'offensive' });
    await report(s.users.r2.ctx, { target: target(s), reason: 'offensive' });
    // Three reporters of the plant only: a group of one unit cannot hide what the whole Mural reads.
    expect((await report(s.users.r3.ctx, { target: target(s), reason: 'offensive' })).hidden).toBe(false);
    const fourth = await expectAuditEvent(s.t, { action: 'intranet.content.hidden_pending_review', reason: 'threshold' },
      () => report(s.users.r4.ctx, { target: target(s), reason: 'offensive' }));
    expect(fourth.hidden).toBe(true);
    await expect(publication(s.users.r1.ctx, { id: s.post.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await publication(s.users.author.ctx, { id: s.post.id })).flagged).toBe(true);
    const item = await caseOf(s);
    expect(item).toMatchObject({ heldBy: 'threshold', reports: 4, reasons: ['offensive'], state: 'open' });
    // The queue names no reporter.
    expect(JSON.stringify(item)).not.toContain(s.people.r1.personId);
  });

  it('hide at once a report about the reporter\'s own image, decided first; never an official announcement', async () => {
    const s = await setUp();
    const result = await report(s.users.r1.ctx, { target: target(s), reason: 'my_image' });
    expect(result.hidden).toBe(true);
    const other = await savePost(s.users.r2.ctx, { bodyHtml: p('Outra postagem.') });
    await report(s.users.r3.ctx, { target: { kind: 'publication', id: other.id }, reason: 'spam' });
    const queue = await moderationQueue(s.users.mod1.ctx, {});
    expect(queue.items.map(item => [item.target.id, item.urgent])).toEqual([[s.post.id, true], [other.id, false]]);

    const issuer = await saveIssuer(s.comms.ctx, { kind: 'legal_entity', referenceId: s.first, name: 'Taruvel Indústria' });
    const notice = await saveAnnouncement(s.comms.ctx, { issuerId: issuer.id, category: 'general', priority: 'normal', authoritativeLocale: 'pt-br', variants: [{ locale: 'pt-br', title: 'Parada da linha 2', bodyHtml: p('Na quinta.') }] });
    await publish(s.comms.ctx, { id: notice.id, acknowledged: [...WARNING_CODES] });
    expect((await report(s.users.r1.ctx, { target: { kind: 'publication', id: notice.id }, reason: 'private_matter' })).hidden).toBe(false);
  });
});

describe('decisions and the appeal', () => {
  it('removes with a reason shown in place and to the author, who appeals once; the remover and the reporters\' line may not decide it', async () => {
    const s = await setUp();
    const said = await comment(s.users.r2.ctx, { publicationId: s.post.id, bodyHtml: p('Comentário de exemplo fora das regras.') });
    await report(s.users.r1.ctx, { target: { kind: 'comment', id: said.id }, reason: 'offensive' });
    const opened = (await moderationQueue(s.users.mod1.ctx, {})).items[0]!;
    await expect(decide(s.users.r1.ctx, { caseId: opened.id, outcome: 'dismiss' })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(decide(s.users.mod1.ctx, { caseId: opened.id, outcome: 'remove' }, { expectedVersion: opened.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expect(decide(s.users.mod1.ctx, { caseId: opened.id, outcome: 'remove', reason: 'x' }, { expectedVersion: opened.version + 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const removed = await expectAuditEvent(s.t, { action: 'intranet.moderation_case.decided', reason: 'remove' },
      () => decide(s.users.mod1.ctx, { caseId: opened.id, outcome: 'remove', reason: 'Ofensa a colegas.' }, { expectedVersion: opened.version }));
    expect(removed.state).toBe('decided');

    const others = await thread(s.users.r3.ctx, { publicationId: s.post.id });
    expect(others.comments[0]).toMatchObject({ state: 'removed', bodyHtml: null, removalReason: 'Ofensa a colegas.', appeal: null });
    const own = (await thread(s.users.r2.ctx, { publicationId: s.post.id })).comments[0]!;
    expect(own).toMatchObject({ state: 'removed', removalReason: 'Ofensa a colegas.', appeal: { canAppeal: true, appealed: false } });
    const told = (await myNotifications(s.users.r2.ctx, {})).items.find(item => item.type === 'intranet.content_removed')!;
    expect(told.params).toMatchObject({ reason: 'Ofensa a colegas.' });
    expect(JSON.stringify(told)).not.toContain(s.people.r1.personId);
    expect((await myNotifications(s.users.r1.ctx, {})).items.map(item => item.type)).toContain('intranet.report_decided');

    await expect(appeal(s.users.r3.ctx, { caseId: opened.id, text: 'Não fui eu' }, { expectedVersion: removed.version })).rejects.toMatchObject({ code: 'not_found' });
    const appealed = await expectAuditEvent(s.t, { action: 'intranet.moderation_case.appealed' },
      () => appeal(s.users.r2.ctx, { caseId: own.appeal!.caseId, text: 'Era uma brincadeira entre amigos.' }, { expectedVersion: own.appeal!.version }));
    expect(appealed).toMatchObject({ state: 'appealed', appealed: true, canAppeal: false });
    await expect(appeal(s.users.r2.ctx, { caseId: opened.id, text: 'De novo' })).rejects.toMatchObject({ details: { rule: 'already_appealed' } });

    // Not the remover; not the reporter's line manager.
    await expect(decide(s.users.mod1.ctx, { caseId: opened.id, outcome: 'uphold', reason: 'Mantido.' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'appeal_decider_excluded' } });
    await expect(decide(s.users.boss.ctx, { caseId: opened.id, outcome: 'uphold', reason: 'Mantido.' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'appeal_decider_excluded' } });
    await expect(decide(s.users.mod2.ctx, { caseId: opened.id, outcome: 'remove', reason: 'Mantido.' })).rejects.toMatchObject({ details: { rule: 'outcome_not_for_stage' } });
    const closed = await decide(s.users.mod2.ctx, { caseId: opened.id, outcome: 'uphold', reason: 'A regra vale para brincadeiras.' });
    expect(closed).toMatchObject({ state: 'closed', outcome: 'uphold', outcomes: [], blocked: 'case_closed' });
    expect(closed.decisions.map(item => [item.stage, item.outcome, item.decidedBy])).toEqual([['first', 'remove', 'Marta Moderadora'], ['appeal', 'uphold', 'Mauro Moderador']]);
    expect((await myNotifications(s.users.r2.ctx, {})).items.map(item => item.type)).toContain('intranet.appeal_decided');
  });

  it('keeps the parties out of a first decision and restores a dismissed item', async () => {
    const s = await setUp();
    await report(s.users.mod2.ctx, { target: target(s), reason: 'my_image' });
    const item = await caseOf(s);
    expect((await moderationCase(s.users.mod2.ctx, { id: item.id })).blocked).toBe('party_to_case');
    await expect(decide(s.users.mod2.ctx, { caseId: item.id, outcome: 'dismiss' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'party_to_case' } });
    const view = await moderationCase(s.users.mod1.ctx, { id: item.id });
    expect(view.reportsMade.map(entry => [entry.reporter.name, entry.reason])).toEqual([['Mauro Moderador', 'my_image']]);
    expect(view.outcomes).toEqual(['dismiss', 'hide', 'remove', 'lock_comments']);
    await decide(s.users.mod1.ctx, { caseId: item.id, outcome: 'dismiss' });
    expect((await publication(s.users.r1.ctx, { id: s.post.id })).flagged).toBe(false);
    // The author's view of their post names no reporter.
    expect(JSON.stringify(await publication(s.users.author.ctx, { id: s.post.id }))).not.toContain(s.people.mod2.personId);
  });
});

describe('the Publishing Restriction', () => {
  it('bars posting and commenting in one Space at once, never reading or reacting, and ends early', async () => {
    const s = await setUp();
    const mural = (await publication(s.users.author.ctx, { id: s.post.id })).space.id;
    await expect(restrictPublishing(s.users.mod1.ctx, { personId: s.people.r2.personId, spaceId: mural, days: 31, reason: 'spam' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'restriction_days' } });
    const set = await expectAuditEvent(s.t, { action: 'intranet.restriction.set', subject: { kind: 'intranet_publishing_restriction', personId: s.people.r2.personId } },
      () => restrictPublishing(s.users.mod1.ctx, { personId: s.people.r2.personId, spaceId: mural, days: 7, reason: 'spam', note: 'Várias propagandas.' }));
    expect(set).toMatchObject({ state: 'active', inForce: true, days: 7 });
    await expect(savePost(s.users.r2.ctx, { bodyHtml: p('Promoção!') })).rejects.toMatchObject({ details: { rule: 'publishing_restricted' } });
    await expect(comment(s.users.r2.ctx, { publicationId: s.post.id, bodyHtml: p('Promoção!') })).rejects.toMatchObject({ details: { rule: 'publishing_restricted' } });
    await expect(setReaction(s.users.r2.ctx, { target: target(s), code: 'like' })).resolves.toMatchObject({ mine: 'like' });
    expect((await myNotifications(s.users.r2.ctx, {})).items.map(item => item.type)).toContain('intranet.publishing_restricted');
    await endRestriction(s.users.mod1.ctx, { id: set.id, reason: 'Conversamos.' }, { expectedVersion: set.version });
    await expect(savePost(s.users.r2.ctx, { bodyHtml: p('Desculpem o spam.') })).resolves.toMatchObject({ held: false });
  });

  it('takes a second moderator for every Space', async () => {
    const s = await setUp();
    const proposed = await restrictPublishing(s.users.mod1.ctx, { personId: s.people.r2.personId, days: 3, reason: 'harassment' });
    expect(proposed).toMatchObject({ state: 'proposed', inForce: false, canConfirm: false, space: null });
    await expect(savePost(s.users.r2.ctx, { bodyHtml: p('Ainda posso.') })).resolves.toBeTruthy();
    await expect(restrictPublishing(s.users.mod1.ctx, { confirm: proposed.id }, { expectedVersion: proposed.version }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'second_person_required' } });
    const confirmed = await restrictPublishing(s.users.mod2.ctx, { confirm: proposed.id }, { expectedVersion: proposed.version });
    expect(confirmed).toMatchObject({ state: 'active', inForce: true });
    await expect(savePost(s.users.r2.ctx, { bodyHtml: p('Agora não.') })).rejects.toMatchObject({ details: { rule: 'publishing_restricted' } });
    expect((await moderationQueue(s.users.mod1.ctx, {})).restrictions.map(item => item.id)).toContain(proposed.id);
  });
});

describe('the hand-over to the ethics channel', () => {
  it('passes the case and, only with consent, the reporter, through the intake', async () => {
    const s = await setUp();
    const handler = await s.t.asUser({ id: 'ethics-handler' }, { permissions: ['huvela.ethics.handle'] });
    await saveEthicsChannel(handler.ctx, { address: 'etica@exemplo.test', receiving: true });
    const harassment = await report(s.users.r1.ctx, { target: target(s), reason: 'harassment', shareWithEthics: false });
    expect(harassment.ethics).toEqual({ channel: { receiving: true, address: 'etica@exemplo.test' } });
    await report(s.users.r4.ctx, { target: target(s), reason: 'harassment', shareWithEthics: true });
    const item = await caseOf(s);
    const view = await moderationCase(s.users.mod1.ctx, { id: item.id });
    expect(view).toMatchObject({ ethicsSuggested: true, handover: null, ethics: { address: 'etica@exemplo.test' } });
    const handed = await expectAuditEvent(s.t, { action: 'intranet.moderation_case.handed_to_ethics' },
      () => handOverToEthics(s.users.mod1.ctx, { caseId: item.id }, { expectedVersion: view.version }));
    expect(handed.handover).toMatchObject({ reporterShared: true });
    const { items } = await listEthicsReferrals(handler.ctx, {});
    expect(items).toHaveLength(1);
    expect(await getEthicsReferral(handler.ctx, { id: items[0]!.id })).toMatchObject({ sourceArea: 'intranet',
      sourceRecord: { kind: 'intranet_moderation_case', id: item.id }, reporterShared: true });
    await expect(handOverToEthics(s.users.mod1.ctx, { caseId: item.id })).rejects.toMatchObject({ details: { rule: 'already_handed_over' } });
    const events = await auditEventsOf(s.t);
    expect(JSON.stringify(events.filter(event => event.action === 'intranet.moderation_case.handed_to_ethics'))).not.toContain(s.people.r4.personId);
  });

  it('refers the case anonymously when no reporter has consented', async () => {
    const s = await setUp();
    const handler = await s.t.asUser({ id: 'ethics-handler' }, { permissions: ['huvela.ethics.handle'] });
    await saveEthicsChannel(handler.ctx, { address: 'etica@exemplo.test', receiving: true });
    await report(s.users.r1.ctx, { target: target(s), reason: 'harassment', shareWithEthics: false });
    const item = await caseOf(s);
    await handOverToEthics(s.users.mod1.ctx, { caseId: item.id });
    const { items } = await listEthicsReferrals(handler.ctx, {});
    expect(items).toMatchObject([{ sourceArea: 'intranet', reporterShared: false }]);
  });

  it('is refused while there is no intake, or the channel is not receiving', async () => {
    const s = await setUp();
    cleanups.push(registerEthicsIntake(null));
    await report(s.users.r1.ctx, { target: target(s), reason: 'harassment' });
    const item = await caseOf(s);
    expect((await moderationCase(s.users.mod1.ctx, { id: item.id })).ethics).toBeNull();
    await expect(handOverToEthics(s.users.mod1.ctx, { caseId: item.id })).rejects.toMatchObject({ details: { rule: 'ethics_intake_unavailable' } });
    cleanups.push(registerEthicsIntake({
      status: async () => ({ receiving: false, address: 'etica@exemplo.test' }),
      refer: async () => ({ referralId: newId() }),
    }));
    await expect(handOverToEthics(s.users.mod1.ctx, { caseId: item.id })).rejects.toMatchObject({ details: { rule: 'ethics_channel_not_receiving' } });
  });
});

describe('access cases as data: who reads reactions and reports', () => {
  it('serves counts and the reader\'s own reaction, and the reports to moderators only', async () => {
    const s = await setUp();
    await setReaction(s.users.r1.ctx, { target: target(s), code: 'like' });
    await report(s.users.r2.ctx, { target: target(s), reason: 'spam', note: 'Propaganda.' });
    const seen = await thread(s.users.r3.ctx, { publicationId: s.post.id });
    const text = JSON.stringify(seen);
    for (const personId of [s.people.r1.personId, s.people.r2.personId]) expect(text).not.toContain(personId);
    expect(text).not.toContain('Propaganda.');
    await expect(moderationQueue(s.users.r3.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    const item = await caseOf(s);
    await expect(moderationCase(s.users.author.ctx, { id: item.id })).rejects.toMatchObject({ code: 'no_permission' });
    expect(JSON.stringify(await moderationCase(s.users.mod1.ctx, { id: item.id }))).toContain('Propaganda.');
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/intranet/moderation',
  route: queueRoute,
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await testLegalEntities(t, 1);
    return { query: {} };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/intranet/moderation/[caseId]',
  route: caseRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await testLegalEntities(t, 1);
    return { query: { caseId: newId() } };
  },
});
