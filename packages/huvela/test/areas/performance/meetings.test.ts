/**
 * 1:1 meetings through the `performance` entry point: the series life cycle, Meetings with their
 * agenda, Shared Notes and Author Notes, cadence, action items carried over, the end of a manager
 * series on `people.management.changed.v1` (at once, or on a future date by due work), the handover
 * note, history shared only by the report's consent, the `mentor` port `learning` uses, the `.ics`
 * file, cadence health, typed refusals and audit events.
 */
import { describe, expect, it } from 'vitest';
import {
  acceptSeries, cadenceHealth, endMentorSeries, endSeries, icsFor, meeting, mySeries, openMentorSeries, planMeeting, saveActionItem, saveAgendaItem, saveAuthorNote,
  performanceSettings, saveCycleDraft, savePerformanceSettings, saveSharedNotes, series, setMeetingState, shareHistory, startSeries, writeHandoverNote,
} from '../../../server/areas/performance';
import { managementChanged } from '../../../server/areas/people';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { runDue } from '../../../server/kernel/scheduler';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import { TEST_NOW, auditEventsOf, expectAuditEvent, recordTestAuditEvent, testSubjectKind } from '../../support';
import { type Member, type World, days, publishedTemplate, world } from './world';

const zone = TimeZone.parse('America/Sao_Paulo');

/** Publishes the people area's management change, as its commands do. */
const announce = defineCommand('performance-test.announceManagementChange', async (ctx, input: { effectiveDate: LocalDate; relationshipIds: Id[] }) => {
  await recordTestAuditEvent(ctx);
  await publish(ctx, managementChanged, { subject: { kind: testSubjectKind, id: input.relationshipIds[0]! }, data: { effectiveDate: input.effectiveDate, relationshipIds: input.relationshipIds } });
});

/** `learning`'s command around the port: it authorises and audits its own work. */
const asLearning = <T>(name: string, run: (ctx: CommandContext) => Promise<T>) => defineCommand(`performance-test.${name}`, async (ctx, _input: Record<string, never>) => {
  await recordTestAuditEvent(ctx);
  return run(ctx);
});

const ctxOf = (member: Member) => member.user!.ctx;

/** The manager's series with Ana, with one Meeting planned today. */
async function managerSeries(w: World) {
  const started = await startSeries(ctxOf(w.manager), { kind: 'manager_report', relationshipId: w.ana.relationshipId, cadence: 'biweekly' });
  const planned = await planMeeting(ctxOf(w.manager), { seriesId: started.id, on: days(0), time: LocalTime.parse('09:30:00'), timeZone: zone });
  return { seriesId: started.id, meetingId: planned.id };
}

/** Moves Ana under a new manager in the fake people port. */
function moveAna(w: World, managerRelationshipId: Id) {
  w.t.people.addRelationship({ relationshipId: w.ana.relationshipId, personId: w.ana.personId, legalEntityId: w.legalEntityId, start: LocalDate.parse('2024-01-02'), managerId: managerRelationshipId });
}

describe('the series life cycle', () => {
  it('uses Organization defaults in new cycles and series and copies agenda topics to the new meeting', async () => {
    const w = await world();
    const { defaults } = await performanceSettings(w.t.ctx, {});
    const settings = { ...defaults, cutoffDays: 2, cadence: 'monthly' as const,
      agendaTemplates: [{ title: 'Monthly follow-up', topics: ['Review the last action', 'Agree on a next step'] }] };
    await expect(performanceSettings(ctxOf(w.ana), {})).rejects.toMatchObject({ code: 'no_permission' });
    await expectAuditEvent(w.t, { action: 'performance.settings.saved' }, () => savePerformanceSettings(w.t.ctx, settings, { expectedVersion: 0 }));
    await expect(savePerformanceSettings(w.t.ctx, settings, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    const draft = await saveCycleDraft(w.t.ctx, { name: 'New cycle', templateVersionId: await publishedTemplate(w),
      period: { from: days(-30), to: days(-1) }, referenceDate: days(0),
      schedule: { answeringDue: days(10), conclusionDue: days(20), releaseFrom: days(20), releaseUntil: days(30) } });
    expect(draft.schedule.answeringCutoff).toBe(days(12));
    const started = await startSeries(ctxOf(w.manager), { kind: 'manager_report', relationshipId: w.ana.relationshipId });
    expect(await series(ctxOf(w.manager), { seriesId: started.id })).toMatchObject({ cadence: 'monthly' });
    const planned = await planMeeting(ctxOf(w.manager), { seriesId: started.id, on: days(0), agendaTopics: settings.agendaTemplates[0]!.topics });
    expect(await meeting(ctxOf(w.manager), { meetingId: planned.id })).toMatchObject({ agenda: [{ text: 'Review the last action' }, { text: 'Agree on a next step' }] });
  });

  it('starts a manager series at once, keeps one live series per pair and kind, and refuses one who is not the line manager', async () => {
    const w = await world();
    const started = await expectAuditEvent(w.t, { action: 'performance.series.started', subject: { kind: 'performance_series', personId: w.ana.personId } }, () =>
      startSeries(ctxOf(w.manager), { kind: 'manager_report', relationshipId: w.ana.relationshipId }));
    expect(started.state).toBe('active');
    await expect(startSeries(ctxOf(w.manager), { kind: 'manager_report', relationshipId: w.ana.relationshipId })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'meetings.series_exists' } });
    await expect(startSeries(ctxOf(w.hr), { kind: 'manager_report', relationshipId: w.ana.relationshipId })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'meetings.not_line_manager' } });
    await expect(startSeries(ctxOf(w.ana), { kind: 'peer', relationshipId: w.ana.relationshipId })).rejects.toMatchObject({ details: { rule: 'meetings.series_with_oneself' } });
  });

  it('proposes peer and skip-level series, which start when the other person accepts or end when they decline', async () => {
    const w = await world();
    const peer = await startSeries(ctxOf(w.ana), { kind: 'peer', relationshipId: w.hr.relationshipId, cadence: 'monthly' });
    expect(peer.state).toBe('proposed');
    await expect(acceptSeries(ctxOf(w.ana), { seriesId: peer.id }, { expectedVersion: peer.version })).rejects.toMatchObject({ details: { rule: 'meetings.counterpart_accepts' } });
    expect((await mySeries(ctxOf(w.hr), {})).find(row => row.id === peer.id)).toMatchObject({ awaitingMyAcceptance: true, kind: 'peer' });
    const accepted = await acceptSeries(ctxOf(w.hr), { seriesId: peer.id }, { expectedVersion: peer.version });
    expect(accepted.state).toBe('active');

    await expect(startSeries(ctxOf(w.manager), { kind: 'skip_level', relationshipId: w.ana.relationshipId })).rejects.toMatchObject({ details: { rule: 'meetings.not_second_level' } });
    const skip = await startSeries(ctxOf(w.chief), { kind: 'skip_level', relationshipId: w.ana.relationshipId });
    expect(skip.state).toBe('proposed');
    const declined = await expectAuditEvent(w.t, { action: 'performance.series.declined' }, () => endSeries(ctxOf(w.ana), { seriesId: skip.id }, { expectedVersion: skip.version }));
    expect(declined.state).toBe('ended');
    expect((await series(ctxOf(w.ana), { seriesId: skip.id })).endReason).toBe('declined');
  });
});

describe('Meetings', () => {
  it('lets both add to the agenda, only the author edit an item, both write Shared Notes, and plans the next Meeting by cadence when held', async () => {
    const w = await world();
    const { seriesId, meetingId } = await managerSeries(w);
    const mine = await saveAgendaItem(ctxOf(w.manager), { meetingId, text: 'Plano de férias da equipe' });
    await saveAgendaItem(ctxOf(w.ana), { meetingId, text: 'Curso de empilhadeira', reference: { kind: 'review', id: seriesId } });
    await expect(saveAgendaItem(ctxOf(w.ana), { meetingId, itemId: mine.id, text: 'Outra coisa' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'meetings.agenda_item_not_yours' } });
    await saveAgendaItem(ctxOf(w.ana), { meetingId, itemId: mine.id, done: true });

    const before = await meeting(ctxOf(w.ana), { meetingId });
    expect(before.agenda?.map(item => [item.text, item.done, item.mine])).toEqual([['Plano de férias da equipe', true, false], ['Curso de empilhadeira', false, true]]);
    expect(before.agenda?.[1]?.reference).toEqual({ kind: 'review', id: seriesId, label: null, href: null });
    expect(before.goalsBrief).toBeNull();

    const saved = await saveSharedNotes(ctxOf(w.ana), { meetingId, notes: 'Combinamos revisar as escalas.' }, { expectedVersion: before.version });
    await expect(saveSharedNotes(ctxOf(w.manager), { meetingId, notes: 'Outra versão' }, { expectedVersion: before.version })).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await meeting(ctxOf(w.manager), { meetingId })).sharedNotes).toBe('Combinamos revisar as escalas.');

    const held = await expectAuditEvent(w.t, { action: 'performance.meeting.held' }, () => setMeetingState(ctxOf(w.manager), { meetingId, state: 'held' }, { expectedVersion: saved.version }));
    expect(held.nextMeetingId).not.toBeNull();
    const view = await series(ctxOf(w.ana), { seriesId });
    expect(view.meetings.map(entry => [entry.on, entry.state])).toEqual([[days(0), 'held'], [days(14), 'planned']]);
    expect(view.health).toMatchObject({ health: 'healthy', lastHeldOn: days(0), nextOn: days(14) });
    expect((await mySeries(ctxOf(w.ana), {}))[0]).toMatchObject({ id: seriesId, nextMeeting: { on: days(14) }, counterpart: { personId: w.manager.personId, hasAccount: true } });
    await expect(setMeetingState(ctxOf(w.manager), { meetingId, state: 'skipped' })).rejects.toMatchObject({ details: { rule: 'meetings.state_change' } });
  });

  it('keeps each Author Note readable by its author only', async () => {
    const w = await world();
    const { meetingId } = await managerSeries(w);
    await expectAuditEvent(w.t, { action: 'performance.author_note.saved', subject: { kind: 'performance_author_note', personId: w.manager.personId } }, () =>
      saveAuthorNote(ctxOf(w.manager), { meetingId, body: 'Perguntar sobre a certificação de empilhadeira.' }));
    await saveAuthorNote(ctxOf(w.ana), { meetingId, body: 'Pedir retorno sobre o turno da noite.' });
    expect((await meeting(ctxOf(w.manager), { meetingId })).authorNote?.body).toBe('Perguntar sobre a certificação de empilhadeira.');
    expect((await meeting(ctxOf(w.ana), { meetingId })).authorNote?.body).toBe('Pedir retorno sobre o turno da noite.');
    const asHr = await meeting(ctxOf(w.hr), { meetingId });
    expect(asHr).toMatchObject({ role: 'observer', agenda: null, sharedNotes: null, authorNote: null, openActionItems: null });
    const asAdministrator = await meeting(w.t.ctx, { meetingId }).catch(() => null);
    expect(JSON.stringify(asAdministrator ?? {})).not.toContain('certificação');
  });

  it('marks what the manager records for a report without a user account', async () => {
    const w = await world();
    const started = await startSeries(ctxOf(w.manager), { kind: 'manager_report', relationshipId: w.bruno.relationshipId, cadence: 'monthly' });
    const planned = await planMeeting(ctxOf(w.manager), { seriesId: started.id, on: days(-3) });
    await saveSharedNotes(ctxOf(w.manager), { meetingId: planned.id, notes: 'Conversamos sobre o novo turno.' });
    const view = await series(ctxOf(w.manager), { seriesId: started.id });
    expect(view.participants.b).toMatchObject({ personId: w.bruno.personId, hasAccount: false });
    expect(view.meetings[0]).toMatchObject({ recordedByManager: true });
  });

  it('refuses a time without a zone and a Meeting on an ended series', async () => {
    const w = await world();
    const { seriesId } = await managerSeries(w);
    await expect(planMeeting(ctxOf(w.manager), { seriesId, on: days(3), time: LocalTime.parse('10:00:00') })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'meetings.zone_required' } });
    const view = await series(ctxOf(w.manager), { seriesId });
    await endSeries(ctxOf(w.manager), { seriesId }, { expectedVersion: view.version });
    await expect(planMeeting(ctxOf(w.ana), { seriesId, on: days(3) })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'meetings.series_ended' } });
  });

  it('gives a participant the .ics file with the date and a link only, and refuses an observer', async () => {
    const w = await world();
    const { meetingId } = await managerSeries(w);
    const meetingView = await meeting(ctxOf(w.manager), { meetingId });
    await saveSharedNotes(ctxOf(w.manager), { meetingId, notes: 'Conteúdo que não vai para o calendário' }, { expectedVersion: meetingView.version });
    const file = await icsFor(ctxOf(w.ana), { meetingId });
    expect(file.content).toContain('DTSTART;TZID=America/Sao_Paulo:');
    expect(file.content).toContain('SUMMARY:1:1');
    expect(file.content).not.toContain('Conteúdo');
    await expect(icsFor(ctxOf(w.hr), { meetingId })).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('a change of reporting line', () => {
  it('ends the manager series, opens the one with the new manager, carries the report\'s open items, and keeps the outgoing manager\'s Author Notes for 30 days', async () => {
    const w = await world();
    const { seriesId, meetingId } = await managerSeries(w);
    const view = await meeting(ctxOf(w.manager), { meetingId });
    await saveSharedNotes(ctxOf(w.manager), { meetingId, notes: 'Histórico combinado com a Ana.' }, { expectedVersion: view.version });
    await saveAuthorNote(ctxOf(w.manager), { meetingId, body: 'Nota da gestora que sai.' });
    const anaItem = await saveActionItem(ctxOf(w.ana), { seriesId, text: 'Inscrever-se no curso de NR-11', dueOn: days(20), meetingId });
    const managerItem = await saveActionItem(ctxOf(w.manager), { seriesId, text: 'Rever a escala de março' });
    const doneItem = await saveActionItem(ctxOf(w.ana), { seriesId, text: 'Atualizar o crachá' });
    await saveActionItem(ctxOf(w.ana), { seriesId, itemId: doneItem.id, state: 'done' }, { expectedVersion: doneItem.version });

    moveAna(w, w.chief.relationshipId);
    await announce(w.t.ctx, { effectiveDate: days(0), relationshipIds: [w.ana.relationshipId] });
    await drainOutbox(w.t.ctx);

    const ended = await series(ctxOf(w.ana), { seriesId });
    expect(ended).toMatchObject({ state: 'ended', endReason: 'reporting_line_changed', endedOn: days(0) });
    expect(ended.successorId).not.toBeNull();
    expect(ended.actionItems?.map(item => item.id)).toEqual([managerItem.id, doneItem.id]);
    expect((await auditEventsOf(w.t)).map(event => event.action)).toEqual(expect.arrayContaining(['performance.series.ended', 'performance.series.carried_over']));

    const successor = await series(ctxOf(w.chief), { seriesId: ended.successorId! });
    expect(successor).toMatchObject({ role: 'participant', kind: 'manager_report', state: 'active', cadence: 'biweekly', predecessor: { id: seriesId, sharedHistory: null } });
    expect(successor.actionItems).toEqual([expect.objectContaining({ id: anaItem.id, carried: true, dueOn: days(20) })]);

    const outgoing = await series(ctxOf(w.manager), { seriesId });
    expect(outgoing).toMatchObject({ role: 'former_participant', actionItems: null, canWriteHandover: true });
    const outgoingMeeting = await meeting(ctxOf(w.manager), { meetingId });
    expect(outgoingMeeting).toMatchObject({ agenda: null, sharedNotes: null, authorNote: { body: 'Nota da gestora que sai.' } });
    await expect(saveSharedNotes(ctxOf(w.manager), { meetingId, notes: 'x' })).rejects.toMatchObject({ details: { rule: 'meetings.series_ended' } });

    // Running the reaction again changes nothing.
    await announce(w.t.ctx, { effectiveDate: days(0), relationshipIds: [w.ana.relationshipId] });
    await drainOutbox(w.t.ctx);
    expect((await mySeries(ctxOf(w.ana), {})).filter(row => row.kind === 'manager_report').map(row => row.state)).toEqual(['active', 'ended']);

    w.clock.set(Instant.plus(TEST_NOW, Duration.hours(24 * 31)));
    await expect(series(ctxOf(w.manager), { seriesId })).rejects.toMatchObject({ code: 'not_found' });
    expect((await series(ctxOf(w.ana), { seriesId })).state).toBe('ended');
  });

  it('lets the outgoing manager write one handover note, which the report and the new manager see', async () => {
    const w = await world();
    const { seriesId } = await managerSeries(w);
    moveAna(w, w.chief.relationshipId);
    await announce(w.t.ctx, { effectiveDate: days(0), relationshipIds: [w.ana.relationshipId] });
    await drainOutbox(w.t.ctx);
    await expect(writeHandoverNote(ctxOf(w.ana), { seriesId, body: 'x' })).rejects.toMatchObject({ details: { rule: 'meetings.series_ended' } });
    await expectAuditEvent(w.t, { action: 'performance.handover_note.written' }, () =>
      writeHandoverNote(ctxOf(w.manager), { seriesId, body: 'A Ana está terminando a certificação de empilhadeira; vale acompanhar.' }));
    await expect(writeHandoverNote(ctxOf(w.manager), { seriesId, body: 'De novo' })).rejects.toMatchObject({ details: { rule: 'meetings.handover_written' } });
    const ended = await series(ctxOf(w.ana), { seriesId });
    expect(ended.handoverNote?.body).toContain('certificação de empilhadeira');
    const successor = await series(ctxOf(w.chief), { seriesId: ended.successorId! });
    expect(successor.handoverNote?.author.personId).toBe(w.manager.personId);
    expect((await series(ctxOf(w.manager), { seriesId })).canWriteHandover).toBe(false);
  });

  it('shows the new manager the earlier Shared Notes only after the report shares them', async () => {
    const w = await world();
    const { seriesId, meetingId } = await managerSeries(w);
    const view = await meeting(ctxOf(w.manager), { meetingId });
    const saved = await saveSharedNotes(ctxOf(w.ana), { meetingId, notes: 'Quero migrar para a manutenção.' }, { expectedVersion: view.version });
    await setMeetingState(ctxOf(w.ana), { meetingId, state: 'held' }, { expectedVersion: saved.version });
    moveAna(w, w.chief.relationshipId);
    await announce(w.t.ctx, { effectiveDate: days(0), relationshipIds: [w.ana.relationshipId] });
    await drainOutbox(w.t.ctx);

    const ended = await series(ctxOf(w.ana), { seriesId });
    expect(ended.sharing).toEqual({ sharedWithId: null, targets: [expect.objectContaining({ seriesId: ended.successorId, manager: expect.objectContaining({ personId: w.chief.personId }) })] });
    expect(JSON.stringify(await series(ctxOf(w.chief), { seriesId: ended.successorId! }))).not.toContain('manutenção');
    await expect(shareHistory(ctxOf(w.chief), { seriesId, withSeriesId: ended.successorId! })).rejects.toMatchObject({ code: 'no_access' });

    await expectAuditEvent(w.t, { action: 'performance.series.history_shared' }, () =>
      shareHistory(ctxOf(w.ana), { seriesId, withSeriesId: ended.successorId! }, { expectedVersion: ended.version }));
    const successor = await series(ctxOf(w.chief), { seriesId: ended.successorId! });
    expect(successor.predecessor?.sharedHistory).toEqual([expect.objectContaining({ on: days(0), sharedNotes: 'Quero migrar para a manutenção.' })]);
    expect(JSON.stringify(successor)).not.toContain('Nota');
  });

  it('checks a future-dated change again on its effective date, by due work', async () => {
    const w = await world();
    const { seriesId } = await managerSeries(w);
    moveAna(w, w.chief.relationshipId);
    await announce(w.t.ctx, { effectiveDate: days(3), relationshipIds: [w.ana.relationshipId] });
    await drainOutbox(w.t.ctx);
    expect((await series(ctxOf(w.ana), { seriesId })).state).toBe('active');
    w.clock.set(Instant.plus(TEST_NOW, Duration.hours(72)));
    expect(await runDue(w.t.ctx, {})).toMatchObject({ gaveUp: 0 });
    expect(await series(ctxOf(w.ana), { seriesId })).toMatchObject({ state: 'ended', endedOn: days(3) });
  });
});

describe('the mentor port served to learning.mentoringSeries', () => {
  it('opens an active mentor series once, and ends it once', async () => {
    const w = await world();
    const open = asLearning('openMentoring', ctx => openMentorSeries(ctx, { mentorPersonId: w.hr.personId, menteePersonId: w.ana.personId, programmeRef: 'learning:mentoring:1' }));
    const first = await open(w.t.ctx, {});
    const again = await open(w.t.ctx, {});
    expect(again.seriesId).toBe(first.seriesId);
    expect(await series(ctxOf(w.ana), { seriesId: first.seriesId })).toMatchObject({ kind: 'mentor', state: 'active', participants: { a: { personId: w.hr.personId }, b: { personId: w.ana.personId } } });
    await planMeeting(ctxOf(w.hr), { seriesId: first.seriesId, on: days(7) });

    const end = asLearning('closeMentoring', ctx => endMentorSeries(ctx, { seriesId: first.seriesId, reason: 'The Mentoring Relationship closed' }));
    expect(await end(w.t.ctx, {})).toEqual({ seriesId: first.seriesId, ended: true });
    expect(await end(w.t.ctx, {})).toEqual({ seriesId: first.seriesId, ended: false });
    expect(await series(ctxOf(w.ana), { seriesId: first.seriesId })).toMatchObject({ state: 'ended', endReason: 'mentoring_closed' });
  });
});

describe('cadence health', () => {
  it('shows a manager above and HR the dates and cadence of the series below them, never content', async () => {
    const w = await world();
    const { seriesId } = await managerSeries(w);
    w.clock.set(Instant.plus(TEST_NOW, Duration.hours(24 * 61)));
    const team = await cadenceHealth(ctxOf(w.chief), { scope: 'team' });
    expect(team).toEqual([expect.objectContaining({ seriesId, cadence: 'biweekly', health: expect.objectContaining({ health: 'stale', lastHeldOn: null }) })]);
    const organization = await cadenceHealth(ctxOf(w.hr), { scope: 'organization' });
    expect(organization.map(row => row.seriesId)).toEqual([seriesId]);
    await expect(cadenceHealth(ctxOf(w.manager), { scope: 'organization' })).rejects.toMatchObject({ code: 'no_permission' });
    expect(await cadenceHealth(ctxOf(w.ana), { scope: 'team' })).toEqual([]);
  });
});
