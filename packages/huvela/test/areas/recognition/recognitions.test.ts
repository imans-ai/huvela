/**
 * The `recognition` area through its entry point (ADR 0132): each preference and the publication
 * rule over several recipients; the `ask_me_first` Inbox item; hiding and withdrawing remove a
 * Recognition everywhere; the limits; reports, moderation and the 90-day disposal of a removed
 * message through the privacy kernel's item clock; recipients without a Host User; the Visibility
 * Restriction; typed errors and audit events.
 */
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  answerPublication, forFeed, hideMine, mine, moderate, moderationQueue, receivedBy, recognise, report, saveSettings, setPreference, wall, withdraw,
} from '../../../server/areas/recognition';
import { privacy } from '../../../server/areas/recognition/privacy';
import { recognitionRecognition } from '../../../server/areas/recognition/schema';
import { removedTextClock } from '../../../server/areas/recognition/signals';
import { inbox } from '../../../server/kernel/inbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { approveDisposal, clockedItemOf, executeDisposal, proposeDisposal, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { Instant } from '../../../server/kernel/time';
import { auditEventsOf, expectAuditEvent, linkFor } from '../../support';
import { CONFIGURE, MODERATE, USE, type World, day, restricted, world } from './world';

beforeAll(() => {
  registerProcessingDeclarations(privacy.map(declaration => ({ module: 'recognition', declaration })));
});

async function events(w: World, type: string) {
  const rows = await w.t.db.select().from(outboxEvent).where(eq(outboxEvent.type, type));
  return rows.filter(row => row.organizationId === w.t.organization.id).map(row => (row.data as { recognitionId: string }).recognitionId);
}

const wallIds = async (ctx: World['t']['ctx']) => (await wall(ctx, {})).items.map(card => card.id);

describe('each recipient’s preference', () => {
  it('publishes at once for publicly, the Organization’s default', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const card = await expectAuditEvent(w.t, { action: 'recognition.recognition.given', subject: { kind: 'recognition' } }, () =>
      recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(), audience: 'public' }));
    expect(card).toMatchObject({ role: 'author', publication: 'public', value: { code: 'together', labels: { 'pt-br': 'Fazer juntos' } } });
    const caio = await w.user('caio');
    expect(await wallIds(caio.ctx)).toEqual([card.id]);
    expect(await events(w, 'recognition.recognition.published.v1')).toEqual([card.id]);
    expect((await forFeed(caio.ctx, { ids: [card.id] })).items.map(item => item.id)).toEqual([card.id]);
  });

  it('asks first through an Inbox item, and publishes once the recipient allows it', async () => {
    const w = await world();
    const bia = await w.user('bia');
    await expectAuditEvent(w.t, { action: 'recognition.preference.set' }, () => setPreference(bia.ctx, { show: 'ask_me_first' }));
    const ana = await w.user('ana');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(), audience: 'public' });
    expect(card.publication).toBe('waiting');
    const caio = await w.user('caio');
    expect(await wallIds(caio.ctx)).toEqual([]);
    const items = (await inbox(bia.ctx, {})).items.filter(item => item.source === 'recognition.publication_questions');
    expect(items).toHaveLength(1);
    expect((await mine(bia.ctx, {})).questions.map(item => item.id)).toEqual([card.id]);
    const answered = await expectAuditEvent(w.t, { action: 'recognition.publication.allowed' }, () =>
      answerPublication(bia.ctx, { id: card.id, allow: true }, { expectedVersion: card.version }));
    expect(answered.myPart).toBe('allowed');
    expect(await wallIds(caio.ctx)).toEqual([card.id]);
    expect((await inbox(bia.ctx, {})).items.filter(item => item.source === 'recognition.publication_questions')).toEqual([]);
    await expect(answerPublication(bia.ctx, { id: card.id, allow: false })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'nothing_to_answer' } });
  });

  it('keeps it between author and recipient when the recipient says no or chose only_to_me', async () => {
    const w = await world();
    const bia = await w.user('bia');
    const caio = await w.user('caio');
    await setPreference(bia.ctx, { show: 'ask_me_first' });
    await setPreference(caio.ctx, { show: 'only_to_me' });
    const ana = await w.user('ana');
    const asked = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(1), audience: 'public' });
    await expectAuditEvent(w.t, { action: 'recognition.publication.kept_private' }, () => answerPublication(bia.ctx, { id: asked.id, allow: false }));
    const kept = await recognise(ana.ctx, { recipientIds: [w.people.caio.personId], valueCode: 'safety', message: w.text(2), audience: 'public' });
    expect(kept.publication).toBe('private');
    const davi = await w.user('davi');
    expect(await wallIds(davi.ctx)).toEqual([]);
    expect((await mine(caio.ctx, {})).received.map(item => [item.id, item.myPart])).toEqual([[kept.id, 'private']]);
    expect((await mine(ana.ctx, {})).given.map(item => item.publication)).toEqual(['private', 'private']);
    expect(await events(w, 'recognition.recognition.published.v1')).toEqual([]);
  });

  it('is public over several recipients only when every one allows it', async () => {
    const w = await world();
    const bia = await w.user('bia');
    await setPreference(bia.ctx, { show: 'ask_me_first' });
    const caio = await w.user('caio');
    const ana = await w.user('ana');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId, w.people.caio.personId], valueCode: 'together', message: w.text(), audience: 'public' });
    expect(card.recipients.map(item => item.name)).toEqual(expect.arrayContaining(['Bia Torres', 'Caio Lins']));
    const davi = await w.user('davi');
    expect(await wallIds(davi.ctx)).toEqual([]);
    expect((await mine(caio.ctx, {})).received.map(item => item.publication)).toEqual(['waiting']);
    await answerPublication(bia.ctx, { id: card.id, allow: true });
    expect(await wallIds(davi.ctx)).toEqual([card.id]);
  });

  it('keeps a private request off the wall whatever the preferences, and nothing is public while the wall is off', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const quiet = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(1), audience: 'private' });
    expect(quiet.publication).toBe('private');
    const loud = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(2), audience: 'public' });
    const davi = await w.user('davi');
    expect(await wallIds(davi.ctx)).toEqual([loud.id]);
    const admin = await w.user('edu', [USE, CONFIGURE]);
    await expectAuditEvent(w.t, { action: 'recognition.settings.saved' }, () =>
      saveSettings(admin.ctx, { wallOn: false, defaultPreference: 'publicly', allowance: 10, celebrationScope: 'establishment' }, { expectedVersion: 0 }));
    expect(await wall(davi.ctx, {})).toMatchObject({ enabled: false, items: [] });
    expect((await forFeed(davi.ctx, { ids: [loud.id] })).items).toEqual([]);
    expect((await mine(ana.ctx, {})).given).toHaveLength(2);
  });
});

describe('removing a Recognition', () => {
  it('by its recipient or its author removes it everywhere and starts the 90-day clock of its message', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const bia = await w.user('bia');
    const davi = await w.user('davi');
    const hidden = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(1), audience: 'public' });
    const withdrawn = await recognise(ana.ctx, { recipientIds: [w.people.davi.personId], valueCode: 'together', message: w.text(2), audience: 'public' });
    await expect(hideMine(ana.ctx, { id: hidden.id })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_recipient' } });
    await expect(withdraw(davi.ctx, { id: withdrawn.id })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_author' } });
    const caio = await w.user('caio');
    await expect(withdraw(caio.ctx, { id: hidden.id })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_author' } });
    await expect(hideMine(bia.ctx, { id: hidden.id }, { expectedVersion: hidden.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(w.t, { action: 'recognition.recognition.hidden_by_recipient' }, () => hideMine(bia.ctx, { id: hidden.id }, { expectedVersion: hidden.version }));
    await expectAuditEvent(w.t, { action: 'recognition.recognition.withdrawn' }, () => withdraw(ana.ctx, { id: withdrawn.id }));
    await expect(withdraw(ana.ctx, { id: withdrawn.id })).rejects.toMatchObject({ code: 'not_found' });
    for (const viewer of [ana, bia, caio, davi]) {
      expect(await wallIds(viewer.ctx)).toEqual([]);
      expect((await forFeed(viewer.ctx, { ids: [hidden.id, withdrawn.id] })).items).toEqual([]);
      const own = await mine(viewer.ctx, {});
      expect([...own.given, ...own.received]).toEqual([]);
    }
    expect((await receivedBy(bia.ctx, { personId: w.people.bia.personId, period: { from: day('2026-11-16'), to: day('2026-11-16') } })).items).toEqual([]);
    expect((await events(w, 'recognition.recognition.withdrawn.v1')).sort()).toEqual([hidden.id, withdrawn.id].sort());
    const clock = await clockedItemOf(w.t.ctx, { clock: removedTextClock, item: { kind: 'recognition' as never, id: hidden.id } });
    expect(clock).toMatchObject({ state: 'counting', dates: { removedOn: '2026-11-16' }, dueOn: '2027-02-14' });
  });
});

describe('the limits', () => {
  it('allow the monthly allowance, private ones included, and two to the same person a month', async () => {
    const w = await world();
    const admin = await w.user('edu', [USE, CONFIGURE]);
    await saveSettings(admin.ctx, { wallOn: true, defaultPreference: 'publicly', allowance: 3, celebrationScope: 'establishment' });
    const ana = await w.user('ana');
    for (const key of ['bia', 'caio', 'davi'] as const) await w.user(key);
    const to = (person: 'bia' | 'caio' | 'davi', n: number, audience: 'public' | 'private' = 'public') =>
      recognise(ana.ctx, { recipientIds: [w.people[person].personId], valueCode: 'together', message: w.text(n), audience });
    await to('bia', 1);
    await to('bia', 2, 'private');
    await expect(to('bia', 3)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'same_person_cap' } });
    const third = await to('caio', 3);
    await withdraw(ana.ctx, { id: third.id });
    await expect(to('davi', 4)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'allowance_reached' }, params: { allowance: 3 } });
    // A new calendar month gives the allowance back.
    w.clock.set(Instant.parse('2026-12-01T09:00:00Z'));
    await expect(to('bia', 5)).resolves.toMatchObject({ publication: 'public' });
  });
});

describe('typed errors', () => {
  it('refuse oneself, a short or long message, too many recipients, a missing or retired value and an inactive recipient', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const base = { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(), audience: 'public' as const };
    const rule = (name: string) => ({ details: { rule: name } });
    await expect(recognise(ana.ctx, { ...base, recipientIds: [w.people.ana.personId] })).rejects.toMatchObject({ code: 'invalid_input', ...rule('self_recognition') });
    await expect(recognise(ana.ctx, { ...base, message: 'Valeu!' })).rejects.toMatchObject({ code: 'invalid_input', ...rule('message_length') });
    await expect(recognise(ana.ctx, { ...base, message: 'x'.repeat(501) })).rejects.toMatchObject(rule('message_length'));
    await expect(recognise(ana.ctx, { ...base, recipientIds: [] })).rejects.toMatchObject(rule('recipient_count'));
    await expect(recognise(ana.ctx, { ...base, valueCode: null })).rejects.toMatchObject(rule('value_required'));
    await expect(recognise(ana.ctx, { ...base, valueCode: 'courage' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(recognise(ana.ctx, { ...base, recipientIds: [w.people.leaver.personId] })).rejects.toMatchObject(rule('recipient_not_active'));
    await expect(recognise(ana.ctx, { ...base, recipientIds: [w.people.starter.personId] })).rejects.toMatchObject(rule('recipient_not_active'));
    const unlinked = await w.t.asUser({ id: 'user-nobody', name: 'Ninguém' }, { permissions: [USE] });
    await expect(recognise(unlinked.ctx, base)).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_linked' } });
    const without = await w.t.asUser({ id: 'user-without', name: 'Sem permissão' }, { permissions: [] });
    await expect(recognise(without.ctx, base)).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('take no value while the Organization has none', async () => {
    const w = await world({ values: false });
    const ana = await w.user('ana');
    await w.user('bia');
    await expect(recognise(ana.ctx, { recipientIds: [w.people.bia.personId], message: w.text(), audience: 'public' })).resolves.toMatchObject({ value: null });
  });
});

describe('a recipient without a Host User', () => {
  it('waits: never public, nobody else sees it, and their preference applies once they can sign in', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.gil.personId], valueCode: 'safety', message: w.text(), audience: 'public' });
    expect(card.publication).toBe('waiting');
    const davi = await w.user('davi');
    expect(await wallIds(davi.ctx)).toEqual([]);
    const gil = await w.t.asUser({ id: 'user-gil', name: 'gil' }, { permissions: [USE] });
    await linkFor(w.t, gil, w.people.gil.personId);
    expect((await mine(gil.ctx, {})).received.map(item => item.myPart)).toEqual(['allowed']);
    expect(await wallIds(davi.ctx)).toEqual([card.id]);
  });
});

describe('a Visibility Restriction', () => {
  it('keeps every Recognition naming the person off the wall and names them as a colleague', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(), audience: 'public' });
    const davi = await w.user('davi');
    expect(await wallIds(davi.ctx)).toEqual([card.id]);
    restricted.add(w.people.bia.personId);
    expect(await wallIds(davi.ctx)).toEqual([]);
    expect((await forFeed(davi.ctx, { ids: [card.id] })).items).toEqual([]);
    const given = (await mine(ana.ctx, {})).given;
    expect(given[0]).toMatchObject({ publication: 'private', recipients: [{ name: null, restricted: true }] });
    restricted.clear();
  });
});

describe('reports and moderation', () => {
  it('queue a report with its 72-hour target, hide with a reason, tell the author, and dispose of the message after 90 days', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(), audience: 'public' });
    const davi = await w.user('davi');
    await expectAuditEvent(w.t, { action: 'recognition.report.opened' }, () => report(davi.ctx, { id: card.id, reason: 'offensive', note: 'Tom inadequado' }));
    await expect(report(davi.ctx, { id: card.id, reason: 'other' })).rejects.toMatchObject({ details: { rule: 'already_reported' } });
    await expect(moderationQueue(davi.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    const moderator = await w.user('edu', [USE, MODERATE]);
    const queue = await moderationQueue(moderator.ctx, {});
    expect(queue.reported).toEqual([expect.objectContaining({
      recognition: expect.objectContaining({ id: card.id, message: w.text() }),
      reasons: [{ reason: 'offensive', note: 'Tom inadequado', reportedAt: Instant.parse('2026-11-16T13:00:00Z') }],
      dueAt: '2026-11-19T13:00:00.000Z',
      overdue: false,
    })]);
    expect(JSON.stringify(queue)).not.toContain(w.people.davi.personId);
    w.clock.set(Instant.plus(w.clock.now(), Duration.hours(73)));
    expect((await moderationQueue(moderator.ctx, {})).reported[0]?.overdue).toBe(true);
    await expect(moderate(moderator.ctx, { id: card.id, decision: 'hide', reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await expect(moderate(ana.ctx, { id: card.id, decision: 'hide', reason: 'x' })).rejects.toMatchObject({ code: 'no_permission' });
    const decided = await expectAuditEvent(w.t, { action: 'recognition.recognition.hidden_by_moderator', reason: 'Linguagem ofensiva' }, () =>
      moderate(moderator.ctx, { id: card.id, decision: 'hide', reason: 'Linguagem ofensiva' }));
    expect(decided).toEqual({ id: card.id, decision: 'hide', closed: 1 });
    expect(await wallIds(davi.ctx)).toEqual([]);
    expect((await mine(ana.ctx, {})).given).toEqual([]);
    expect((await moderationQueue(moderator.ctx, {}))).toMatchObject({ reported: [], hidden: [{ id: card.id, reason: 'Linguagem ofensiva', message: w.text() }] });
    const told = (await auditEventsOf(w.t)).filter(event => event.action === 'recognition.recognition.hidden_by_moderator');
    expect(told).toHaveLength(1);
    expect(await events(w, 'recognition.recognition.withdrawn.v1')).toEqual([card.id]);

    // Ninety days after it was hidden, disposal clears the message and keeps the moderation fact.
    const privacyOfficer = await w.t.asUser({ id: 'privacy-officer', name: 'DPO' }, { permissions: ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve'] });
    w.clock.set(Instant.parse('2027-02-18T13:00:00Z'));
    const batch = (await proposeDisposal(privacyOfficer.ctx, {}))!;
    expect(batch.clockedItems.map(item => item.item.id)).toEqual([card.id]);
    await approveDisposal(privacyOfficer.ctx, { batchId: batch.id, reason: 'Revisão trimestral' });
    await executeDisposal(privacyOfficer.ctx, { batchId: batch.id });
    const [row] = await w.t.db.select().from(recognitionRecognition).where(eq(recognitionRecognition.id, card.id));
    expect(row).toMatchObject({ message: null, state: 'hidden_by_moderator', moderationReason: 'Linguagem ofensiva' });
  });

  it('keeps a reported Recognition with the reports closed', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const card = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(), audience: 'public' });
    const davi = await w.user('davi');
    await report(davi.ctx, { id: card.id, reason: 'not_a_recognition' });
    const moderator = await w.user('edu', [USE, MODERATE]);
    await expectAuditEvent(w.t, { action: 'recognition.recognition.kept' }, () => moderate(moderator.ctx, { id: card.id, decision: 'keep', reason: 'Agradecimento legítimo' }));
    expect((await moderationQueue(moderator.ctx, {})).reported).toEqual([]);
    expect(await wallIds(davi.ctx)).toEqual([card.id]);
    await expect(moderate(moderator.ctx, { id: card.id, decision: 'keep', reason: 'De novo' })).rejects.toMatchObject({ details: { rule: 'nothing_to_decide' } });
  });
});

describe('what performance reads', () => {
  it('returns what the viewer could already see, in the period', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const bia = await w.user('bia');
    const shown = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(1), audience: 'public' });
    const quiet = await recognise(ana.ctx, { recipientIds: [w.people.bia.personId], valueCode: 'safety', message: w.text(2), audience: 'private' });
    const period = { from: day('2026-11-16'), to: day('2026-11-16') };
    expect((await receivedBy(bia.ctx, { personId: w.people.bia.personId, period })).items.map(item => item.id).sort()).toEqual([shown.id, quiet.id].sort());
    const davi = await w.user('davi');
    expect((await receivedBy(davi.ctx, { personId: w.people.bia.personId, period })).items.map(item => item.id)).toEqual([shown.id]);
    expect((await receivedBy(davi.ctx, { personId: w.people.bia.personId, period: { from: day('2026-10-01'), to: day('2026-10-31') } })).items).toEqual([]);
  });
});
