/**
 * Goal Updates through the `goals` entry point: an update moves progress and declares the status; a
 * correction keeps the trail; a manager records for the owner, who is told; a Reporter posts
 * Readings alone; the reminder of a slot at the cadence; Stale after the grace period, paused by
 * leave; My team ordered by what needs action, never by progress; the hand-over note of a previous
 * manager; the worklist and the Home cards; typed errors and audit events.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activateGoal, attention, correctUpdate, draftGoal, goal, goalUpdates, manageAudience, postUpdate, recordHandoverNote, teamGoals,
} from '../../../server/areas/goals';
import { goalsHandoverNote, goalsReading, goalsUpdate, goalsUpdateEvidence } from '../../../server/areas/goals/schema';
import { registerAbsenceOverlay } from '../../../server/areas/people/ports';
import type { Id } from '../../../server/kernel/ids';
import { inbox } from '../../../server/kernel/inbox';
import { homeCards } from '../../../server/kernel/nav';
import { myNotifications } from '../../../server/kernel/notifications';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, auditEventsOf, expectAuditEvent, expectImmutable } from '../../support';
import { type Person, type World, day, definition, world } from './world';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

let keys = 0;
const key = () => `goals-update-${(keys += 1)}`;

/** An active goal of `owner` in Q4 2026 (approval `none`, biweekly updates), drafted by the owner. */
async function activeGoal(w: World, owner: Person, title = 'Reduzir o refugo') {
  const drafted = await draftGoal(owner.user.ctx, { cycleId: w.q4.id, owner: { kind: 'relationship', relationshipId: owner.relationshipId }, definition: definition(title) }, { idempotencyKey: key() });
  const active = await activateGoal(owner.user.ctx, { goalId: drafted.id }, { expectedVersion: drafted.version });
  return { id: active.id, version: active.version, lineId: active.keyResults[0]!.id };
}

/** The goals cards Home gives a person, by id, with their data. */
const goalsCards = async (person: Person) => Object.fromEntries((await homeCards(person.user.ctx, {})).cards.filter(card => card.id.startsWith('goals.')).map(card => [card.id, card.data]));

const notificationsOf = async (person: Person) => (await myNotifications(person.user.ctx, {})).items.filter(item => item.type?.startsWith('goals.'));

describe('a Goal Update', () => {
  it('moves progress and declares the status; the history shows it', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    const posted = await expectAuditEvent(w.t, { action: 'goals.update.posted', subject: { kind: 'goal', id: g.id, personId: w.ana.personId } }, () => postUpdate(w.ana.user.ctx, {
      goalId: g.id,
      asOf: day('2026-11-13'),
      status: 'on_track',
      note: { progress: 'Troca do bico dosador na linha 2.', obstacles: '  ', nextSteps: 'Medir por mais duas semanas.' },
      readings: [{ keyResultId: g.lineId, value: '6' }],
      evidence: [{ url: 'https://intranet.example.test/relatorio-refugo', label: 'Relatório' }],
    }, { idempotencyKey: key() }));
    expect(posted).toMatchObject({ view: 'full', status: 'on_track', lastUpdateOn: '2026-11-13', stale: false, owed: false, can: { post: true, declareStatus: true, onBehalf: false } });
    expect(posted.updates).toMatchObject([{
      asOf: '2026-11-13',
      status: 'on_track',
      author: { personId: w.ana.personId, name: 'Ana Operadora' },
      onBehalfOf: null,
      note: { progress: 'Troca do bico dosador na linha 2.', obstacles: null, nextSteps: 'Medir por mais duas semanas.' },
      readings: [{ keyResultId: g.lineId, value: '6' }],
      evidence: [{ url: 'https://intranet.example.test/relatorio-refugo', label: 'Relatório' }],
      canCorrect: true,
    }]);
    // A decreasing line from 8 to 4 read at 6 is half-way: progress moves, with its coverage.
    const detail = await goal(w.ana.user.ctx, { goalId: g.id });
    expect(detail).toMatchObject({ status: 'on_track', progress: { value: 0.5, coverage: 1 }, lastUpdateOn: '2026-11-13', stale: false });
    expect(detail.keyResults[0]!.measure).toMatchObject({ current: '6', attainment: 0.5, progress: 0.5 });
    // The manager sees it in full, a colleague not at all.
    expect((await goalUpdates(w.mara.user.ctx, { goalId: g.id })).updates).toHaveLength(1);
    await expect(goalUpdates(w.caio.user.ctx, { goalId: g.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('keeps a negative attainment signed and the progress floored, and a status alone counts as an update', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    await postUpdate(w.ana.user.ctx, { goalId: g.id, asOf: day('2026-11-10'), readings: [{ keyResultId: g.lineId, value: '9' }] }, { idempotencyKey: key() });
    const detail = await goal(w.ana.user.ctx, { goalId: g.id });
    expect(detail.keyResults[0]!.measure).toMatchObject({ attainment: -0.25, progress: 0 });
    expect(detail.status).toBe('not_reported');
    await postUpdate(w.ana.user.ctx, { goalId: g.id, asOf: day('2026-11-12'), status: 'at_risk' }, { idempotencyKey: key() });
    expect((await goal(w.ana.user.ctx, { goalId: g.id })).status).toBe('at_risk');
  });

  it('refuses with typed errors naming the field', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    const post = (input: Partial<Parameters<typeof postUpdate>[1]>, as = w.ana) => postUpdate(as.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), ...input }, { idempotencyKey: key() });
    await expect(post({ asOf: day('2026-11-20'), status: 'on_track' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'as_of_in_future', issues: [{ path: ['asOf'] }] } });
    await expect(post({ asOf: day('2026-09-30'), status: 'on_track' })).rejects.toMatchObject({ details: { rule: 'as_of_outside_cycle' } });
    await expect(post({})).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'empty_update' } });
    await expect(post({ readings: [{ keyResultId: g.id, value: '5' }] })).rejects.toMatchObject({ details: { rule: 'unknown_key_result', issues: [{ path: ['readings', 0, 'keyResultId'] }] } });
    await expect(post({ readings: [{ keyResultId: g.lineId, value: 'cinco' }] })).rejects.toMatchObject({ details: { issues: [{ path: ['readings', 0, 'value'], code: 'reading_value' }] } });
    await expect(post({ status: 'on_track' }, w.caio)).rejects.toMatchObject({ code: 'not_found' });
    const draft = await draftGoal(w.ana.user.ctx, { cycleId: w.q4.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: definition('Rascunho') }, { idempotencyKey: key() });
    await expect(postUpdate(w.ana.user.ctx, { goalId: draft.id, asOf: day('2026-11-13'), status: 'on_track' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'goal_not_active' } });
    expect((await auditEventsOf(w.t)).filter(event => event.action === 'goals.update.posted')).toHaveLength(0);
  });

  it('is recorded by the manager for the owner, labelled, without the status unless the cycle allows it, and the owner is told', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    await expect(postUpdate(w.mara.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), status: 'on_track' })).rejects.toMatchObject({ details: { rule: 'status_not_yours' } });
    const view = await postUpdate(w.mara.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), readings: [{ keyResultId: g.lineId, value: '7' }], note: { progress: 'Leitura do painel da linha.' } }, { idempotencyKey: key() });
    expect(view.can).toMatchObject({ post: true, declareStatus: false, onBehalf: true });
    expect(view.updates[0]).toMatchObject({ author: { personId: w.mara.personId }, onBehalfOf: { personId: w.ana.personId, name: 'Ana Operadora' }, status: null });
    expect(await notificationsOf(w.ana)).toMatchObject([{ type: 'goals.update_recorded_for_you', params: { dateOn: '2026-11-13' }, link: `/huvela/goals/${g.id}` }]);
  });

  it('is posted by a Reporter with Readings of their own line alone', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    const goalNow = await goal(w.ana.user.ctx, { goalId: g.id });
    await manageAudience(w.ana.user.ctx, { goalId: g.id, reporters: [{ keyResultId: g.lineId, relationshipId: w.caio.relationshipId }] }, { expectedVersion: goalNow.version });
    await expect(postUpdate(w.caio.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), note: { progress: 'Nota' } })).rejects.toMatchObject({ details: { rule: 'note_not_yours' } });
    await expect(postUpdate(w.caio.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), status: 'on_track' })).rejects.toMatchObject({ details: { rule: 'status_not_yours' } });
    const view = await postUpdate(w.caio.user.ctx, { goalId: g.id, asOf: day('2026-11-13'), readings: [{ keyResultId: g.lineId, value: '5' }] }, { idempotencyKey: key() });
    expect(view.can).toMatchObject({ post: true, declareStatus: false, note: false, keyResultIds: [g.lineId] });
    expect(view.updates[0]).toMatchObject({ author: { personId: w.caio.personId }, onBehalfOf: null, readings: [{ value: '5' }] });
  });
});

describe('a correction', () => {
  it('supersedes the author\'s update with a reason, keeps the trail, and counts instead of it', async () => {
    const w = await world();
    const g = await activeGoal(w, w.ana);
    const first = await postUpdate(w.ana.user.ctx, { goalId: g.id, asOf: day('2026-11-12'), status: 'on_track', readings: [{ keyResultId: g.lineId, value: '5' }] }, { idempotencyKey: key() });
    const original = first.updates[0]!;
    await expect(correctUpdate(w.ana.user.ctx, { updateId: original.id, reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await expect(correctUpdate(w.mara.user.ctx, { updateId: original.id, reason: 'Outro valor' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_your_update' } });
    const corrected = await expectAuditEvent(w.t, { action: 'goals.update.corrected', reason: 'Digitei o valor errado' }, () =>
      correctUpdate(w.ana.user.ctx, { updateId: original.id, reason: 'Digitei o valor errado', readings: [{ keyResultId: g.lineId, value: '7' }] }, { idempotencyKey: key() }));
    expect(corrected.updates).toHaveLength(2);
    const [latest, old] = corrected.updates;
    expect(latest).toMatchObject({ supersedesId: original.id, reason: 'Digitei o valor errado', status: 'on_track', readings: [{ value: '7' }], canCorrect: true });
    expect(old).toMatchObject({ id: original.id, supersededById: latest!.id, readings: [{ value: '5' }], canCorrect: false });
    expect((await goal(w.ana.user.ctx, { goalId: g.id })).keyResults[0]!.measure).toMatchObject({ current: '7', attainment: 0.25 });
    await expect(correctUpdate(w.ana.user.ctx, { updateId: original.id, reason: 'De novo' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'update_superseded' } });
    await expect(correctUpdate(w.caio.user.ctx, { updateId: original.id, reason: 'x' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('never rewrites a row: the tables are immutable', async () => {
    const w = await world();
    for (const table of [goalsUpdate, goalsReading, goalsUpdateEvidence, goalsHandoverNote]) await expectImmutable(w.t, table);
  });
});

describe('the cadence', () => {
  it('sends one reminder per slot while an update is owed, and none once it is posted', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const g = await activeGoal(w, w.ana);
    // Biweekly slots from the Monday of the cycle's first week: 9 to 22 November, then 23 November to 6 December.
    clock.set(Instant.parse('2026-11-22T11:00:00Z'));
    await runDue(w.t.ctx);
    expect(await notificationsOf(w.ana)).toHaveLength(0);
    clock.set(Instant.parse('2026-11-22T13:00:00Z'));
    await runDue(w.t.ctx);
    expect(await notificationsOf(w.ana)).toMatchObject([{ type: 'goals.updates_due', params: { count: 1 }, link: '/huvela/me/goals' }]);
    expect(await goalsCards(w.ana)).toEqual({ 'goals.mine': { updatesDue: 1, stale: 0 } });
    await runDue(w.t.ctx);
    expect(await notificationsOf(w.ana)).toHaveLength(1);
    clock.set(Instant.parse('2026-12-01T13:00:00Z'));
    await postUpdate(w.ana.user.ctx, { goalId: g.id, asOf: day('2026-12-01'), status: 'on_track' }, { idempotencyKey: key() });
    // Nothing to act on: the card is hidden.
    expect(await goalsCards(w.ana)).toEqual({});
    clock.set(Instant.parse('2026-12-06T13:00:00Z'));
    await runDue(w.t.ctx);
    expect(await notificationsOf(w.ana)).toHaveLength(1);
  });

  it('marks a goal Stale after its last expected slot and the grace period, and leave pauses it', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const g = await activeGoal(w, w.ana);
    await postUpdate(w.ana.user.ctx, { goalId: g.id, asOf: day('2026-11-14'), status: 'on_track' }, { idempotencyKey: key() });
    clock.set(Instant.parse('2026-12-09T15:00:00Z'));
    // The slot of 23 November to 6 December ended, but the three days of grace have not passed.
    expect((await goal(w.ana.user.ctx, { goalId: g.id })).stale).toBe(false);
    clock.set(Instant.parse('2026-12-10T15:00:00Z'));
    expect((await goal(w.ana.user.ctx, { goalId: g.id })).stale).toBe(true);
    expect(await attention(w.ana.user.ctx, {})).toMatchObject([{ kind: 'stale', goalId: g.id, title: 'Reduzir o refugo' }]);

    // Away for every day of that slot: it is not expected, and the goal is not Stale.
    cleanups.push(registerAbsenceOverlay({
      id: 'test.away',
      away: async (_ctx, input) => new Map(input.relationshipIds
        .filter(id => id === w.ana.relationshipId && !LocalDate.isBefore(input.date, day('2026-11-20')) && !LocalDate.isAfter(input.date, day('2026-12-08')))
        .map(id => [id, { id: id as Id, from: day('2026-11-20'), to: day('2026-12-08'), toIsEstimate: false, coverage: 'full_day' as const, label: null }])),
    }));
    expect((await goal(w.ana.user.ctx, { goalId: g.id })).stale).toBe(false);
  });
});

describe('My team', () => {
  it('lists one row per report ordered by what needs action, never by progress', async () => {
    const w = await world();
    const dan = await w.person('Dan Turno', { managerId: w.mara.relationshipId });
    const eva = await w.person('Eva Linha', { managerId: w.mara.relationshipId });
    const ahead = await activeGoal(w, w.ana, 'Meta adiantada');
    await postUpdate(w.ana.user.ctx, { goalId: ahead.id, asOf: day('2026-11-13'), status: 'on_track', readings: [{ keyResultId: ahead.lineId, value: '4' }] }, { idempotencyKey: key() });
    const behind = await activeGoal(w, dan, 'Meta atrasada');
    await postUpdate(dan.user.ctx, { goalId: behind.id, asOf: day('2026-11-13'), status: 'at_risk', readings: [{ keyResultId: behind.lineId, value: '8' }] }, { idempotencyKey: key() });
    const team = await teamGoals(w.mara.user.ctx, {});
    w.mara.user.session.grant('huvela.team.use');
    expect(team.rows.map(row => row.name)).toEqual(['Dan Turno', 'Eva Linha', 'Ana Operadora']);
    expect(team.rows.map(row => row.flags)).toEqual([['at_risk'], ['no_plan'], []]);
    expect(team.rows[0]!.counts).toEqual({ active: 1, drafts: 0, stale: 0, atRisk: 1, notReported: 0 });
    expect(team.rows[2]!.goals.map(card => card.progress?.value)).toEqual([1]);
    expect((await goalsCards(w.mara))['goals.team']).toEqual({ stale: 0, atRisk: 1, toReview: 0 });
    // Someone with no reports has no rows and no card.
    expect((await teamGoals(w.ana.user.ctx, {})).rows).toEqual([]);
    expect((await goalsCards(w.ana))['goals.team']).toBeUndefined();
    expect(eva.relationshipId).toBeDefined();
  });
});

describe('a hand-over note', () => {
  it('is left once by the previous manager within 30 days, and the person and the new manager see it in their Inbox', async () => {
    const w = await world();
    const olga = await w.person('Olga Anterior');
    const g = await activeGoal(w, w.ana);
    const before = LocalDate.addDays(day('2026-11-14'), -30);
    const reports = w.t.people.reports.bind(w.t.people);
    const managerOf = w.t.people.managerOf.bind(w.t.people);
    vi.spyOn(w.t.people, 'reports').mockImplementation(async (ctx, input) =>
      (input.managerRelationshipId === olga.relationshipId && input.on === before ? [w.ana.relationshipId] : reports(ctx, input)));
    vi.spyOn(w.t.people, 'managerOf').mockImplementation(async (ctx, input) =>
      (input.relationshipId === w.ana.relationshipId && input.on === before ? { relationshipId: olga.relationshipId, source: 'explicit', substantiveRelationshipId: olga.relationshipId } : managerOf(ctx, input)));

    // The previous manager reads the goal's title through the Involvement Rule, to write about the work.
    expect(await attention(olga.user.ctx, {})).toMatchObject([{ kind: 'handover_note', goalId: g.id, title: 'Reduzir o refugo', ownerLabel: 'Ana Operadora' }]);
    await expect(recordHandoverNote(w.mara.user.ctx, { goalId: g.id, text: 'Nota' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_previous_manager' } });
    await expect(recordHandoverNote(w.caio.user.ctx, { goalId: g.id, text: 'Nota' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(recordHandoverNote(olga.user.ctx, { goalId: g.id, text: ' ' })).rejects.toMatchObject({ details: { rule: 'handover_text' } });
    await expectAuditEvent(w.t, { action: 'goals.handover_note.recorded', subject: { kind: 'goal', id: g.id } }, () =>
      recordHandoverNote(olga.user.ctx, { goalId: g.id, text: 'A troca do bico dosador está combinada com a manutenção para dezembro.' }));
    await expect(recordHandoverNote(olga.user.ctx, { goalId: g.id, text: 'Outra' })).rejects.toMatchObject({ details: { rule: 'handover_note_exists' } });
    expect(await attention(olga.user.ctx, {})).toEqual([]);

    expect((await goalUpdates(w.mara.user.ctx, { goalId: g.id })).handoverNotes).toMatchObject([{ author: { personId: olga.personId, name: 'Olga Anterior' }, text: 'A troca do bico dosador está combinada com a manutenção para dezembro.' }]);
    for (const person of [w.ana, w.mara]) {
      const items = (await inbox(person.user.ctx, { limit: 50 })).items;
      expect(items.filter(item => item.source === 'inbox.acknowledgements').map(item => item.link)).toEqual([`/huvela/goals/${g.id}`]);
    }
    // The change of manager puts the goals on the new manager's list, first.
    expect((await teamGoals(w.mara.user.ctx, {})).rows[0]).toMatchObject({ name: 'Ana Operadora', flags: ['manager_changed', 'not_reported'] });
    expect((await attention(w.mara.user.ctx, {})).filter(row => row.kind === 'review_after_change').map(row => row.goalId)).toEqual([g.id]);
  });
});
