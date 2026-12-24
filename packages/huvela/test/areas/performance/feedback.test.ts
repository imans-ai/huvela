/**
 * Feedback through the `performance` entry point, on the in-memory database: each visibility as of
 * the read, the edit lock and withdrawal, archiving, Feedback Requests with their answers, declines
 * and expiry, reports and the three moderation outcomes, the counts HR sees, the typed refusals and
 * the audit events.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  PERFORMANCE_MODERATE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, type SendFeedbackInput, archiveFeedback, counts, declineRequest, editFeedback, feedbackFor,
  feedbackRecipient, moderate, moderationQueue, myRequests, openFeedback, reportFeedback, requestFeedback, sendFeedback, withdrawFeedback,
} from '../../../server/areas/performance';
import type { Id } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, type LocalDate } from '../../../server/kernel/time';
import { TEST_NOW, auditEventsOf, expectAuditEvent, grantFor } from '../../support';
import { type Member, SINCE, type World, days, world } from './world';

let w: World;
let carla: Member;
let moderator: Member;

beforeAll(async () => {
  w = await world();
  carla = await w.member('Carla Colega');
  moderator = await w.member('Mário Moderador', { permissions: [PERFORMANCE_PARTICIPATE, PERFORMANCE_MODERATE, PERFORMANCE_VIEW] });
  await grantFor(w.t, moderator.user!, { capabilities: [PERFORMANCE_MODERATE, PERFORMANCE_VIEW] });
}, 120_000);

const at = (date: LocalDate) => w.clock.set(Instant.parse(`${date}T12:00:00.000Z`));
const backToToday = () => w.clock.set(TEST_NOW);

function send(from: Member, to: Member, extra: Partial<SendFeedbackInput> = {}) {
  return sendFeedback(from.user!.ctx, { recipientPersonId: to.personId, framework: 'none', body: { text: 'Obrigada pela ajuda no fechamento do mês.' }, ...extra });
}

/** The ids of what `viewer` reads as received by `about`. */
async function receivedIds(viewer: Member, about: Member): Promise<Id[]> {
  return (await feedbackFor(viewer.user!.ctx, { personId: about.personId })).received.map(item => item.id);
}

/**
 * The audit event was recorded. (Looked up among all events: the expiry test writes one dated in
 * the future, which sorts after anything recorded today.)
 */
async function expectRecorded(expected: { action: string; subjectId: Id; reason?: string }): Promise<void> {
  const events = await auditEventsOf(w.t);
  expect(events.some(event => event.action === expected.action && event.subject.id === expected.subjectId && (expected.reason === undefined || event.reason === expected.reason))).toBe(true);
}

async function refusal(promise: Promise<unknown>): Promise<{ code: string; rule: unknown }> {
  const error = await promise.then(() => null, (caught: { code: string; details?: { rule?: unknown } }) => caught);
  if (!error) throw new Error('the command was not refused');
  return { code: error.code, rule: error.details?.rule };
}

describe('sending and reading', () => {
  it('tells the recipient it arrived, shows the text once they open it, and ends the edit window then', async () => {
    const sent = await send(carla, w.ana);
    expect(sent).toMatchObject({ reader: 'author', visibility: 'recipient', editable: true, body: { text: 'Obrigada pela ajuda no fechamento do mês.' } });
    const before = (await feedbackFor(w.ana.user!.ctx, { personId: w.ana.personId })).received.find(item => item.id === sent.id);
    expect(before).toMatchObject({ reader: 'recipient', opened: false, body: null, author: { name: 'Carla Colega' } });
    const opened = await expectAuditEvent(w.t, { action: 'performance.feedback.opened', subject: { kind: 'performance_feedback', id: sent.id } }, () => openFeedback(w.ana.user!.ctx, { feedbackId: sent.id }));
    expect(opened).toMatchObject({ opened: true, body: { text: 'Obrigada pela ajuda no fechamento do mês.' } });
    const given = (await feedbackFor(carla.user!.ctx, { personId: carla.personId })).given.find(item => item.id === sent.id);
    expect(given).toMatchObject({ reader: 'author', editable: false });
    const notices = await myNotifications(w.ana.user!.ctx, {});
    expect(notices.items.map(item => item.type)).toContain('performance.feedback_received');
  });

  it('shows the manager of the relationship today what was sent recipient-and-manager, and nobody else anything (access cases)', async () => {
    const own = await send(carla, w.ana, { body: { text: 'Para a Ana somente.' } });
    const shared = await send(carla, w.ana, { visibility: 'recipient_and_manager', body: { text: 'Para a Ana e a gestora.' } });
    const cases: readonly { viewer: Member; reads: readonly Id[]; hides: readonly Id[] }[] = [
      { viewer: w.ana, reads: [own.id, shared.id], hides: [] },
      { viewer: w.manager, reads: [shared.id], hides: [own.id] },
      // The second-level manager, a colleague, HR with a Grant over everyone and a moderator read nothing.
      { viewer: w.chief, reads: [], hides: [own.id, shared.id] },
      { viewer: carla, reads: [], hides: [own.id, shared.id] },
      { viewer: w.hr, reads: [], hides: [own.id, shared.id] },
      { viewer: moderator, reads: [], hides: [own.id, shared.id] },
    ];
    for (const entry of cases) {
      const ids = await receivedIds(entry.viewer, w.ana);
      for (const id of entry.reads) expect(ids, `${entry.viewer.personId} reads ${id}`).toContain(id);
      for (const id of entry.hides) expect(ids, `${entry.viewer.personId} does not read ${id}`).not.toContain(id);
    }
    const managerView = (await feedbackFor(w.manager.user!.ctx, { personId: w.ana.personId })).received.find(item => item.id === shared.id);
    expect(managerView).toMatchObject({ reader: 'manager', body: { text: 'Para a Ana e a gestora.' } });
  });

  it('reads the manager as of the read: an Acting Manager reads while they stand in, and not before or after', async () => {
    const lead = await w.member('Lia Líder');
    const report = await w.member('Rui Liderado', { managerId: lead.relationshipId });
    const acting = await w.member('Ivo Interino');
    w.t.people.setActing(lead.relationshipId, acting.relationshipId, { from: days(5), to: days(30) });
    const shared = await send(carla, report, { visibility: 'recipient_and_manager' });
    expect(await receivedIds(lead, report)).toContain(shared.id);
    expect(await receivedIds(acting, report)).not.toContain(shared.id);
    at(days(6));
    expect(await receivedIds(acting, report)).toContain(shared.id);
    at(days(31));
    expect(await receivedIds(acting, report)).not.toContain(shared.id);
    backToToday();
  });

  it('asks for the relationship when the manager is included and the recipient holds two', async () => {
    const paula = await w.member('Paula Dupla', { managerId: w.manager.relationshipId });
    const second = w.t.people.addRelationship({ personId: paula.personId, legalEntityId: w.legalEntityId, start: SINCE, managerId: w.chief.relationshipId });
    const recipient = await feedbackRecipient(carla.user!.ctx, { personId: paula.personId });
    expect(recipient).toMatchObject({ relationshipRequired: true, hasAccount: true });
    expect(recipient.relationships.map(entry => entry.manager?.name).sort()).toEqual(['Clara Chefe', 'Marta Gestora']);
    expect(await refusal(send(carla, paula, { visibility: 'recipient_and_manager' }))).toEqual({ code: 'invalid_input', rule: 'relationship_required' });
    const shared = await send(carla, paula, { visibility: 'recipient_and_manager', recipientRelationshipId: second.relationshipId });
    expect(await receivedIds(w.chief, paula)).toContain(shared.id);
    expect(await receivedIds(w.manager, paula)).not.toContain(shared.id);
    expect((await send(carla, paula)).recipient.relationshipId).toBeNull();
  });

  it('refuses with typed errors', async () => {
    expect(await refusal(send(carla, carla))).toEqual({ code: 'invalid_input', rule: 'own_feedback' });
    expect(await refusal(send(carla, w.ana, { framework: 'sbi', body: { situation: 'Na reunião' } }))).toEqual({ code: 'invalid_input', rule: 'body_required' });
    expect(await refusal(send(carla, w.ana, { framework: 'none', body: { start: 'x' } }))).toEqual({ code: 'invalid_input', rule: 'unknown_part' });
    const gone = w.t.people.addRelationship({ name: 'Gil Desligado', legalEntityId: w.legalEntityId, start: SINCE, end: days(-10) });
    expect(await refusal(sendFeedback(carla.user!.ctx, { recipientPersonId: gone.personId, framework: 'none', body: { text: 'Olá' } }))).toEqual({ code: 'domain_rule_violated', rule: 'recipient_not_active' });
    // The arranging session is linked to no Person: it can never be an author.
    expect(await refusal(sendFeedback(w.t.ctx, { recipientPersonId: w.ana.personId, framework: 'none', body: { text: 'Olá' } }))).toEqual({ code: 'no_access', rule: 'not_linked' });
  });

  it('reaches a Person without a user account as a recipient', async () => {
    const sent = await send(w.manager, w.bruno, { visibility: 'recipient_and_manager' });
    expect(sent.recipient).toMatchObject({ personId: w.bruno.personId, relationshipId: w.bruno.relationshipId });
    expect(await receivedIds(w.manager, w.bruno)).toContain(sent.id);
  });
});

describe('the edit lock, withdrawal and archiving', () => {
  it('lets the author edit until the recipient opens it, then refuses', async () => {
    const sent = await send(carla, w.ana);
    const edited = await expectAuditEvent(w.t, { action: 'performance.feedback.edited', subject: { id: sent.id } }, () => editFeedback(carla.user!.ctx, {
      feedbackId: sent.id,
      framework: 'start_stop_continue',
      body: { continue: 'Revisar a escala comigo antes de publicar.' },
    }, { expectedVersion: sent.version }));
    expect(edited).toMatchObject({ framework: 'start_stop_continue', body: { continue: 'Revisar a escala comigo antes de publicar.' }, editable: true });
    await openFeedback(w.ana.user!.ctx, { feedbackId: sent.id });
    const opened = (await feedbackFor(carla.user!.ctx, { personId: carla.personId })).given.find(item => item.id === sent.id)!;
    expect(await refusal(editFeedback(carla.user!.ctx, { feedbackId: sent.id, body: { continue: 'Outra coisa' } }, { expectedVersion: opened.version }))).toEqual({ code: 'domain_rule_violated', rule: 'already_opened' });
    expect(await refusal(editFeedback(w.ana.user!.ctx, { feedbackId: sent.id, body: { text: 'x' } }, { expectedVersion: opened.version }))).toMatchObject({ code: 'not_found' });
  });

  it('hides a withdrawn item from everyone, its author included', async () => {
    const sent = await send(carla, w.ana, { visibility: 'recipient_and_manager' });
    await expectAuditEvent(w.t, {
      action: 'performance.feedback.withdrawn',
      subject: { kind: 'performance_feedback', id: sent.id, personId: w.ana.personId },
      changed: [{ field: 'performance_feedback.state', from: 'sent', to: 'withdrawn' }],
    }, () => withdrawFeedback(carla.user!.ctx, { feedbackId: sent.id }, { expectedVersion: sent.version }));
    expect(await receivedIds(w.ana, w.ana)).not.toContain(sent.id);
    expect(await receivedIds(w.manager, w.ana)).not.toContain(sent.id);
    expect((await feedbackFor(carla.user!.ctx, { personId: carla.personId })).given.map(item => item.id)).not.toContain(sent.id);
    expect(await refusal(withdrawFeedback(carla.user!.ctx, { feedbackId: sent.id }))).toMatchObject({ code: 'not_found' });
    expect(await refusal(openFeedback(w.ana.user!.ctx, { feedbackId: sent.id }))).toMatchObject({ code: 'not_found' });
  });

  it('lets the recipient archive an item and bring it back; nobody else may', async () => {
    const sent = await send(carla, w.ana);
    expect(await archiveFeedback(w.ana.user!.ctx, { feedbackId: sent.id })).toMatchObject({ archived: true, opened: true });
    expect(await archiveFeedback(w.ana.user!.ctx, { feedbackId: sent.id, archived: false })).toMatchObject({ archived: false });
    expect(await refusal(archiveFeedback(carla.user!.ctx, { feedbackId: sent.id }))).toMatchObject({ code: 'not_found' });
  });
});

describe('Feedback Requests', () => {
  it('collects an answer, a decline and an expiry, and closes the request', async () => {
    const asked = await expectAuditEvent(w.t, { action: 'performance.feedback_request.made' }, () => requestFeedback(w.ana.user!.ctx, {
      inviteePersonIds: [carla.personId, w.chief.personId, w.bruno.personId],
      prompt: 'Como foi a minha apresentação do plano de turnos?',
    }));
    expect(asked).toMatchObject({ askedAs: 'self', state: 'open', dueOn: days(14), subject: { personId: w.ana.personId } });
    expect(asked.invitations.map(item => item.state)).toEqual(['pending', 'pending', 'pending']);

    const invited = (await myRequests(carla.user!.ctx, {})).invited.find(item => item.requestId === asked.id)!;
    expect(invited).toMatchObject({ state: 'pending', answerVisibility: 'recipient', asker: { name: 'Ana Avaliada' }, prompt: 'Como foi a minha apresentação do plano de turnos?' });
    const answer = await expectAuditEvent(w.t, { action: 'performance.feedback.answered' }, () => sendFeedback(carla.user!.ctx, {
      invitationId: invited.id,
      framework: 'sbi',
      body: { situation: 'Na reunião de segunda.', behaviour: 'Você mostrou os números de cada turno.', impact: 'Todos entenderam a mudança.' },
    }));
    expect(answer).toMatchObject({ recipient: { personId: w.ana.personId }, visibility: 'recipient', answersRequest: true });
    expect(await receivedIds(w.manager, w.ana)).not.toContain(answer.id);
    expect(await refusal(sendFeedback(carla.user!.ctx, { invitationId: invited.id, framework: 'none', body: { text: 'De novo' } }))).toEqual({ code: 'domain_rule_violated', rule: 'invitation_closed' });

    const chiefInvitation = (await myRequests(w.chief.user!.ctx, {})).invited.find(item => item.requestId === asked.id)!;
    await expectAuditEvent(w.t, {
      action: 'performance.feedback_request.declined',
      changed: [{ field: 'performance_feedback_invitation.state', from: 'pending', to: 'declined' }],
    }, () => declineRequest(w.chief.user!.ctx, { invitationId: chiefInvitation.id, reason: 'Não acompanhei esse trabalho.' }));
    expect((await myNotifications(w.ana.user!.ctx, {})).items.map(item => item.type)).toContain('performance.feedback_declined');

    let mine = (await myRequests(w.ana.user!.ctx, {})).asked.find(item => item.id === asked.id)!;
    expect(mine.invitations.map(item => [item.invitee.name, item.state, item.declineReason])).toEqual([
      ['Carla Colega', 'answered', null],
      ['Clara Chefe', 'declined', 'Não acompanhei esse trabalho.'],
      ['Bruno Sem Conta', 'pending', null],
    ]);
    expect(mine.state).toBe('open');

    // The day after the due date the last invitation reads expired, and the due work stores it.
    at(days(15));
    mine = (await myRequests(w.ana.user!.ctx, {})).asked.find(item => item.id === asked.id)!;
    expect(mine).toMatchObject({ state: 'closed' });
    expect(mine.invitations[2]).toMatchObject({ state: 'expired' });
    await runDue(w.t.ctx);
    expect((await myNotifications(w.ana.user!.ctx, {})).items.map(item => item.type)).toContain('performance.feedback_expired');
    backToToday();
    mine = (await myRequests(w.ana.user!.ctx, {})).asked.find(item => item.id === asked.id)!;
    expect(mine.state).toBe('closed');
    expect(mine.invitations[2]).toMatchObject({ state: 'expired' });
  });

  it('lets the manager today ask about a report, the answer visible to them by default, and nobody else', async () => {
    const asked = await requestFeedback(w.manager.user!.ctx, { subjectPersonId: w.ana.personId, inviteePersonIds: [carla.personId], dueOn: days(7) });
    expect(asked).toMatchObject({ askedAs: 'manager', subject: { relationshipId: w.ana.relationshipId } });
    const invited = (await myRequests(carla.user!.ctx, {})).invited.find(item => item.requestId === asked.id)!;
    expect(invited).toMatchObject({ answerVisibility: 'recipient_and_manager', asker: { name: 'Marta Gestora' }, subject: { name: 'Ana Avaliada' } });
    const answer = await sendFeedback(carla.user!.ctx, { invitationId: invited.id, framework: 'none', body: { text: 'A Ana organizou bem a passagem de turno.' } });
    expect(answer.visibility).toBe('recipient_and_manager');
    expect(await receivedIds(w.manager, w.ana)).toContain(answer.id);

    expect(await refusal(requestFeedback(carla.user!.ctx, { subjectPersonId: w.ana.personId, inviteePersonIds: [w.chief.personId] }))).toEqual({ code: 'no_access', rule: 'not_manager' });
    expect(await refusal(requestFeedback(w.chief.user!.ctx, { subjectPersonId: w.ana.personId, inviteePersonIds: [carla.personId] }))).toEqual({ code: 'no_access', rule: 'not_manager' });
    expect(await refusal(requestFeedback(w.ana.user!.ctx, { inviteePersonIds: [w.ana.personId] }))).toEqual({ code: 'invalid_input', rule: 'subject_invited' });
    expect(await refusal(requestFeedback(w.ana.user!.ctx, { inviteePersonIds: [] }))).toEqual({ code: 'invalid_input', rule: 'invitee_count' });
    expect(await refusal(requestFeedback(w.ana.user!.ctx, { inviteePersonIds: [carla.personId], dueOn: days(91) }))).toEqual({ code: 'invalid_input', rule: 'due_out_of_range' });
  });
});

describe('reports and moderation', () => {
  it('opens the reported item to a moderator, who may dismiss the report', async () => {
    const sent = await send(carla, w.ana, { body: { text: 'Um comentário que a Ana prefere levar à moderação.' } });
    await reportFeedback(w.ana.user!.ctx, { feedbackId: sent.id, reason: 'not_about_work', note: 'Não é sobre trabalho.' });
    await expectRecorded({ action: 'performance.feedback.reported', subjectId: sent.id });
    expect(await refusal(reportFeedback(w.ana.user!.ctx, { feedbackId: sent.id, reason: 'other' }))).toEqual({ code: 'domain_rule_violated', rule: 'already_reported' });
    const queue = await moderationQueue(moderator.user!.ctx, {});
    const item = queue.items.find(entry => entry.itemId === sent.id)!;
    expect(item).toMatchObject({ feedback: { body: { text: 'Um comentário que a Ana prefere levar à moderação.' } }, reports: [{ reason: 'not_about_work', note: 'Não é sobre trabalho.', by: 'recipient' }] });
    await moderate(moderator.user!.ctx, { itemId: sent.id, outcome: 'dismissed', reason: 'Dentro das diretrizes.' });
    await expectRecorded({ action: 'performance.feedback.report_dismissed', subjectId: sent.id, reason: 'Dentro das diretrizes.' });
    expect((await moderationQueue(moderator.user!.ctx, {})).items.map(entry => entry.itemId)).not.toContain(sent.id);
    expect(await receivedIds(w.ana, w.ana)).toContain(sent.id);
    expect((await myNotifications(carla.user!.ctx, {})).items.map(entry => entry.type)).toContain('performance.feedback_moderated');
    expect(await refusal(moderate(moderator.user!.ctx, { itemId: sent.id, outcome: 'redacted' }))).toEqual({ code: 'domain_rule_violated', rule: 'nothing_to_decide' });
  });

  it('redacts the text, leaving a stub to its readers', async () => {
    const sent = await send(carla, w.ana, { visibility: 'recipient_and_manager' });
    await reportFeedback(w.manager.user!.ctx, { feedbackId: sent.id, reason: 'personal_data' });
    expect((await moderationQueue(moderator.user!.ctx, {})).items.find(entry => entry.itemId === sent.id)?.reports).toMatchObject([{ by: 'manager' }]);
    await moderate(moderator.user!.ctx, { itemId: sent.id, outcome: 'redacted' });
    const stub = (await feedbackFor(carla.user!.ctx, { personId: carla.personId })).given.find(item => item.id === sent.id);
    expect(stub).toMatchObject({ state: 'redacted', body: null, editable: false });
    expect((await feedbackFor(w.manager.user!.ctx, { personId: w.ana.personId })).received.find(item => item.id === sent.id)).toMatchObject({ state: 'redacted', body: null });
  });

  it('withdraws an item from everyone', async () => {
    const sent = await send(carla, w.ana);
    await reportFeedback(w.ana.user!.ctx, { feedbackId: sent.id, reason: 'abusive' });
    await moderate(moderator.user!.ctx, { itemId: sent.id, outcome: 'withdrawn', reason: 'Fora das diretrizes.' });
    expect(await receivedIds(w.ana, w.ana)).not.toContain(sent.id);
    expect((await feedbackFor(carla.user!.ctx, { personId: carla.personId })).given.map(item => item.id)).not.toContain(sent.id);
  });

  it('never lets someone moderate an item they wrote, nor report their own or one they do not read', async () => {
    const sent = await send(moderator, w.ana);
    await reportFeedback(w.ana.user!.ctx, { feedbackId: sent.id, reason: 'other' });
    expect((await moderationQueue(moderator.user!.ctx, {})).items.map(entry => entry.itemId)).not.toContain(sent.id);
    expect(await refusal(moderate(moderator.user!.ctx, { itemId: sent.id, outcome: 'withdrawn' }))).toMatchObject({ code: 'not_found' });
    expect(await refusal(reportFeedback(moderator.user!.ctx, { feedbackId: sent.id, reason: 'other' }))).toEqual({ code: 'domain_rule_violated', rule: 'own_feedback_report' });
    expect(await refusal(reportFeedback(carla.user!.ctx, { feedbackId: sent.id, reason: 'other' }))).toMatchObject({ code: 'not_found' });
    // A moderator without the Permission is refused outright.
    expect(await refusal(moderationQueue(carla.user!.ctx, {}))).toMatchObject({ code: 'no_permission' });
  });
});

describe('what HR sees', () => {
  it('counts items and people, withheld below five people', async () => {
    const empty = await counts(moderator.user!.ctx, { from: days(100), to: days(110) });
    expect(empty).toMatchObject({ minimum: 5, received: { items: null, people: null }, given: { items: null, people: null } });
    for (const to of [w.ana, w.bruno, w.chief, w.manager, w.hr]) await send(carla, to);
    const today = await counts(moderator.user!.ctx, { from: days(0), to: days(0) });
    expect(today.received.people).toBeGreaterThanOrEqual(5);
    expect(today.received.items).toBeGreaterThanOrEqual(5);
    // Everything was given by a handful of people: who gave is withheld.
    expect(today.given.people === null || today.given.people >= 5).toBe(true);
    expect(JSON.stringify(today)).not.toContain('Obrigada');
  });
});
