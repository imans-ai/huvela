/**
 * Bulk operations of recruiting through the area's entry point: they apply the single-item guards
 * to each Candidacy and report each outcome, with a preflight that writes nothing; "on hold" and
 * "waiting for the candidate" are flags that pause the stage clock; the stage clock counts business
 * days against the stage's expected days; the daily digest of the lead recruiter counts what waits
 * past its clock; typed errors, audit events and version conflicts; the access cases of the board
 * and the list.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  addCandidacy, authoriseRequisitionDirectly, board, bulk, candidacy, candidacyList, changeTeam, closeCandidacy, draftRequisition, holdCandidacy, moveCandidacy,
  openOpening, releaseHold, saveMessageTemplate, savePipelineTemplate, saveSettings, scheduleInterview, setWaitingForCandidate, talentProfile,
} from '../../../server/areas/recruiting';
import { privacy as recruitingPrivacy } from '../../../server/areas/recruiting/privacy';
import { recruitingBulkOperation, recruitingCandidacyPause, recruitingCandidacyTransition } from '../../../server/areas/recruiting/schema';
import { orgChoices, saveJob, saveUnit } from '../../../server/areas/org';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import boardRoute from '../../../server/api/huvela/ui/recruiting/board.get';
import listRoute from '../../../server/api/huvela/ui/recruiting/candidacies.get';
import { type TestContext, auditEventsOf, describeAccessCases, expectAuditEvent, testLegalEntities } from '../../support';
import { type RecruitingWorld, START, operatorsTerms, recruitingWorld } from './world';

registerProcessingDeclarations(recruitingPrivacy.map(declaration => ({ module: 'recruiting', declaration })));

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  }
  catch (error) {
    if (error instanceof HuvelaError) return { code: error.code, rule: (error.details as { rule?: string } | undefined)?.rule };
    throw error;
  }
  throw new Error('expected a refusal');
};

/** The screening stage expects one business day: the clock tests count against it. */
const STAGES = [
  { kind: 'application' as const, name: 'Inscrição' },
  { kind: 'screening' as const, name: 'Triagem', expectedDays: 1 },
  { kind: 'interview' as const, name: 'Entrevista', expectedDays: 5 },
  { kind: 'decision' as const, name: 'Decisão' },
  { kind: 'offer' as const, name: 'Proposta' },
];

/** An open Opening on the line, opened by Rui (its lead recruiter), with Marta as hiring manager. */
async function opened(world: RecruitingWorld) {
  await saveSettings(world.t.ctx, { requisitionApproval: 'not_required' }, { expectedVersion: 0 }).catch(() => null);
  const template = await savePipelineTemplate(world.t.ctx, { name: `Operacional ${Math.random()}`, stages: STAGES });
  const draft = await draftRequisition(world.recruiter.ctx, operatorsTerms(world, { hiringManagerPersonId: world.marta.personId }));
  await authoriseRequisitionDirectly(world.recruiter.ctx, { id: draft.id });
  const result = await openOpening(world.recruiter.ctx, { requisitionId: draft.id, templateId: template.id, members: [{ personId: world.joao.personId, role: 'interviewer', lead: false }] });
  const detail = await board(world.t.ctx, { openingId: result.id });
  const stage = (kind: string) => detail.stages.find(item => item.kind === kind)!.id;
  return { id: result.id, stage };
}

let people = 0;

async function candidate(world: RecruitingWorld, openingId: Id) {
  people += 1;
  const legalName = `Candidata Lote ${people}`;
  const added = await addCandidacy(world.recruiter.ctx, { openingId, person: { legalName, email: `lote.${people}@pessoal.example` }, origin: 'applied' });
  world.t.people.addPerson({ personId: added.personId, name: legalName });
  return added;
}

async function reasonId(world: RecruitingWorld, openingId: Id, code: string): Promise<Id> {
  return (await board(world.recruiter.ctx, { openingId })).closeReasons.find(item => item.code === code)!.id;
}

describe('bulk operations', () => {
  it('applies the move\'s guards to each Candidacy, reports each outcome, and its preflight writes nothing', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    const b = await candidate(world, opening.id);
    const c = await candidate(world, opening.id);
    await moveCandidacy(world.recruiter.ctx, { id: b.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
    await closeCandidacy(world.recruiter.ctx, { id: c.id, reasonId: await reasonId(world, opening.id, 'requirements_not_met') }, { expectedVersion: 1 });
    const items = [{ id: a.id, version: 1 }, { id: b.id, version: 1 }, { id: c.id }];
    const input = { action: 'move' as const, stageId: opening.stage('interview'), items };

    const before = (await auditEventsOf(world.t)).length;
    const preview = await bulk(world.recruiter.ctx, { ...input, preview: true });
    expect(preview).toMatchObject({ id: null, preview: true, counts: { applied: 1, refused: 2 } });
    expect(preview.items).toEqual([
      { candidacyId: a.id, outcome: 'would_apply', code: null, rule: null, warning: 'skip' },
      { candidacyId: b.id, outcome: 'refused', code: 'version_conflict', rule: null, warning: null },
      { candidacyId: c.id, outcome: 'refused', code: 'domain_rule_violated', rule: 'candidacy_closed', warning: null },
    ]);
    expect((await candidacy(world.recruiter.ctx, { id: a.id })).stage.id).toBe(opening.stage('application'));
    expect((await auditEventsOf(world.t)).length).toBe(before);
    expect(await world.t.db.select().from(recruitingBulkOperation).where(eq(recruitingBulkOperation.organizationId, world.t.organization.id))).toEqual([]);

    const applied = await bulk(world.recruiter.ctx, input);
    expect(applied).toMatchObject({ preview: false, counts: { applied: 1, refused: 2 } });
    expect(applied.items.map(item => [item.outcome, item.rule ?? item.code])).toEqual([['applied', null], ['refused', 'version_conflict'], ['refused', 'candidacy_closed']]);
    expect((await candidacy(world.recruiter.ctx, { id: a.id })).stage.id).toBe(opening.stage('interview'));
    expect((await candidacy(world.recruiter.ctx, { id: b.id })).stage.id).toBe(opening.stage('screening'));
    const [operation] = await world.t.db.select().from(recruitingBulkOperation).where(eq(recruitingBulkOperation.id, applied.id!));
    expect(operation).toMatchObject({ action: 'move', itemCount: 3, applied: 1, refused: 2, actor: 'rui' });
    expect(operation!.report.map(item => item.candidacyId)).toEqual([a.id, b.id, c.id]);
    const moved = await world.t.db.select().from(recruitingCandidacyTransition)
      .where(and(eq(recruitingCandidacyTransition.candidacyId, a.id), eq(recruitingCandidacyTransition.event, 'moved')));
    expect(moved.map(item => item.bulkOperationId)).toEqual([applied.id]);
    const actions = (await auditEventsOf(world.t)).slice(before).map(event => event.action).sort();
    expect(actions).toEqual(['recruiting.bulk_operation.completed', 'recruiting.bulk_operation.started', 'recruiting.candidacy.moved']);
  });

  it('refuses entering the offer stage without a Decision for each item, and closes many with one reason', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    const b = await candidate(world, opening.id);
    const offer = await bulk(world.recruiter.ctx, { action: 'move', stageId: opening.stage('offer'), items: [{ id: a.id }, { id: b.id }] });
    expect(offer.items.map(item => item.rule)).toEqual(['offer_needs_decision', 'offer_needs_decision']);
    const closed = await bulk(world.recruiter.ctx, { action: 'close', reasonId: await reasonId(world, opening.id, 'requirements_not_met'), items: [{ id: a.id }, { id: b.id }] });
    expect(closed.counts).toEqual({ applied: 2, refused: 0 });
    const list = await candidacyList(world.recruiter.ctx, { openingId: opening.id, state: 'closed' });
    expect(list.map(line => [line.id, line.closeReason?.code, line.notInformed])).toEqual([[a.id, 'requirements_not_met', true], [b.id, 'requirements_not_met', true]]);
  });

  it('holds, releases, marks waiting, tags and prepares Messages in bulk', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    const b = await candidate(world, opening.id);
    const items = [{ id: a.id }, { id: b.id }];
    expect((await bulk(world.recruiter.ctx, { action: 'hold', reason: 'Aguardando a abertura do segundo turno', items })).counts).toEqual({ applied: 2, refused: 0 });
    const again = await bulk(world.recruiter.ctx, { action: 'hold', reason: 'De novo', items: [{ id: a.id }] });
    expect(again.items[0]).toMatchObject({ outcome: 'refused', rule: 'already_on_hold' });
    expect((await bulk(world.recruiter.ctx, { action: 'release', items })).counts.applied).toBe(2);
    expect((await bulk(world.recruiter.ctx, { action: 'wait', items })).counts.applied).toBe(2);
    expect((await candidacy(world.recruiter.ctx, { id: b.id })).flags).toMatchObject({ onHold: false, waiting: true });
    expect((await bulk(world.recruiter.ctx, { action: 'add_tag', tag: 'forklift', items })).counts.applied).toBe(2);
    expect((await talentProfile(world.recruiter.ctx, { personId: a.personId })).tags).toEqual(['forklift']);
    expect((await bulk(world.recruiter.ctx, { action: 'remove_tag', tag: 'forklift', items: [{ id: a.id }] })).counts.applied).toBe(1);
    expect((await talentProfile(world.recruiter.ctx, { personId: a.personId })).tags).toEqual([]);
    const template = await saveMessageTemplate(world.recruiter.ctx, { kind: 'next_step', name: 'Próxima etapa', locale: 'pt-br', subject: 'Seu processo', body: 'Olá, {{person_name}}. Seguimos com a sua candidatura.' });
    const messages = await bulk(world.recruiter.ctx, { action: 'message', templateId: template.id, channel: 'email_external', items });
    expect(messages.counts.applied).toBe(2);
    expect((await candidacy(world.recruiter.ctx, { id: a.id })).messages).toEqual([expect.objectContaining({ kind: 'next_step', state: 'draft' })]);
  });

  it('refuses a call without the action\'s parameters, an empty, repeated or oversized list, and anyone who does not run selections', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    expect(await failure(bulk(world.recruiter.ctx, { action: 'close', items: [{ id: a.id }] }))).toEqual({ code: 'invalid_input', rule: 'bulk_close_reason_required' });
    expect(await failure(bulk(world.recruiter.ctx, { action: 'move', items: [{ id: a.id }] }))).toEqual({ code: 'invalid_input', rule: 'bulk_stageId_required' });
    expect(await failure(bulk(world.recruiter.ctx, { action: 'hold', reason: ' ', items: [{ id: a.id }] }))).toEqual({ code: 'invalid_input', rule: 'bulk_hold_reason_required' });
    expect(await failure(bulk(world.recruiter.ctx, { action: 'release', items: [] }))).toEqual({ code: 'invalid_input', rule: 'bulk_empty' });
    expect(await failure(bulk(world.recruiter.ctx, { action: 'release', items: [{ id: a.id }, { id: a.id }] }))).toEqual({ code: 'invalid_input', rule: 'bulk_duplicate' });
    const many = Array.from({ length: 501 }, () => ({ id: a.id }));
    expect(await failure(bulk(world.recruiter.ctx, { action: 'release', items: many }))).toEqual({ code: 'invalid_input', rule: 'bulk_too_large' });
    expect(await failure(bulk(world.recruiter.ctx, { action: 'release', items: [{ id: a.id }] }, { expectedVersion: 1 }))).toEqual({ code: 'invalid_input', rule: 'bulk_versions_per_item' });
    expect(await failure(bulk(world.manager.ctx, { action: 'release', items: [{ id: a.id }] }))).toMatchObject({ code: 'no_permission' });
  });
});

describe('the flags', () => {
  it('puts a Candidacy on hold and releases it, with typed errors, audit events and the expected version', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    expect(await failure(holdCandidacy(world.recruiter.ctx, { id: a.id, reason: ' ' }, { expectedVersion: 1 }))).toEqual({ code: 'invalid_input', rule: 'hold_reason_required' });
    expect(await failure(holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'x', reviewOn: '2020-01-01' as LocalDate }, { expectedVersion: 1 }))).toEqual({ code: 'invalid_input', rule: 'review_date_past' });
    expect(await failure(releaseHold(world.recruiter.ctx, { id: a.id }, { expectedVersion: 1 }))).toEqual({ code: 'domain_rule_violated', rule: 'not_on_hold' });
    const held = await expectAuditEvent(world.t, { action: 'recruiting.candidacy.held', subject: { kind: 'recruiting_candidacy', id: a.id } }, () =>
      holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'Aguardando a reabertura do turno da noite', reviewOn: '2026-12-01' as LocalDate }, { expectedVersion: 1 }));
    expect(held).toMatchObject({ onHold: true, holdReviewOn: '2026-12-01', waiting: false, version: 2 });
    expect(await failure(holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'x' }, { expectedVersion: 1 }))).toMatchObject({ code: 'version_conflict' });
    expect(await failure(holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'x' }, { expectedVersion: 2 }))).toEqual({ code: 'domain_rule_violated', rule: 'already_on_hold' });
    expect(await failure(holdCandidacy(world.manager.ctx, { id: a.id, reason: 'x' }))).toMatchObject({ code: 'no_permission' });

    const recruiterView = await candidacy(world.recruiter.ctx, { id: a.id });
    expect(recruiterView.flags).toMatchObject({ onHold: true, holdReason: 'Aguardando a reabertura do turno da noite', holdReviewOn: '2026-12-01' });
    expect(recruiterView.actions).toEqual(expect.arrayContaining(['release', 'wait']));
    const managerView = await candidacy(world.manager.ctx, { id: a.id });
    expect(managerView.flags).toMatchObject({ onHold: true, holdReason: null });
    expect(managerView.actions).not.toContain('release');

    await expectAuditEvent(world.t, { action: 'recruiting.candidacy.hold_released' }, () => releaseHold(world.recruiter.ctx, { id: a.id }, { expectedVersion: 2 }));
    await expectAuditEvent(world.t, { action: 'recruiting.candidacy.waiting_started' }, () => setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: true }, { expectedVersion: 3 }));
    expect(await failure(setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: true }, { expectedVersion: 4 }))).toEqual({ code: 'domain_rule_violated', rule: 'already_waiting' });
    await expectAuditEvent(world.t, { action: 'recruiting.candidacy.waiting_ended' }, () => setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: false }, { expectedVersion: 4 }));
    expect(await failure(setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: false }, { expectedVersion: 5 }))).toEqual({ code: 'domain_rule_violated', rule: 'not_waiting' });
    const spans = await world.t.db.select().from(recruitingCandidacyPause).where(eq(recruitingCandidacyPause.candidacyId, a.id));
    expect(spans.map(span => [span.kind, span.toAt !== null])).toEqual(expect.arrayContaining([['hold', true], ['waiting', true]]));
  });

  it('lowers both flags when the Candidacy closes, and refuses them on a closed one', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    await holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'Aguardando o exame' }, { expectedVersion: 1 });
    await setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: true }, { expectedVersion: 2 });
    await closeCandidacy(world.recruiter.ctx, { id: a.id, reasonId: await reasonId(world, opening.id, 'requirements_not_met') }, { expectedVersion: 3 });
    const closed = await candidacy(world.recruiter.ctx, { id: a.id });
    expect(closed.flags).toMatchObject({ onHold: false, waiting: false });
    expect(closed.clock).toBeNull();
    const spans = await world.t.db.select().from(recruitingCandidacyPause).where(eq(recruitingCandidacyPause.candidacyId, a.id));
    expect(spans.every(span => span.toAt !== null)).toBe(true);
    expect(await failure(holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'x' }, { expectedVersion: 4 }))).toEqual({ code: 'domain_rule_violated', rule: 'candidacy_closed' });
    expect(await failure(setWaitingForCandidate(world.recruiter.ctx, { id: a.id, waiting: true }, { expectedVersion: 4 }))).toEqual({ code: 'domain_rule_violated', rule: 'candidacy_closed' });
  });
});

/** Monday 16 November 2026, noon in Lisbon: the week has no public holiday in Portugal. */
const MONDAY = Instant.parse('2026-11-16T12:00:00.000Z');
const day = Duration.hours(24);

async function digests(world: RecruitingWorld) {
  const rows = await world.t.db.select().from(notification)
    .where(and(eq(notification.organizationId, world.t.organization.id), eq(notification.type, 'recruiting.daily_digest')));
  return rows.map(row => [row.recipientPersonId, row.params]);
}

async function screeningCandidacy(world: RecruitingWorld, opening: Awaited<ReturnType<typeof opened>>) {
  const added = await candidate(world, opening.id);
  await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
  return added;
}

function teamLedBy(world: RecruitingWorld, personId: Id) {
  return [
    { personId: world.rui.personId, role: 'recruiter' as const, lead: personId === world.rui.personId },
    { personId: world.lia.personId, role: 'recruiter' as const, lead: personId === world.lia.personId },
    { personId: world.marta.personId, role: 'hiring_manager' as const, lead: false },
  ];
}

describe('the stage clock and the daily digest', () => {
  it('counts business days in the stage, paused while a flag is up, on the board, the list and the record', async () => {
    const clock = manualClock(MONDAY);
    const world = await recruitingWorld({ clock });
    const opening = await opened(world);
    const a = await candidate(world, opening.id);
    await moveCandidacy(world.recruiter.ctx, { id: a.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
    expect((await candidacy(world.recruiter.ctx, { id: a.id })).clock).toEqual({ status: 'running', elapsed: 0, expected: 1, overdue: false });
    clock.advance(day);
    // Tuesday: one business day; on hold from today.
    await holdCandidacy(world.recruiter.ctx, { id: a.id, reason: 'Aguardando a liberação do supervisor' }, { expectedVersion: 2 });
    clock.advance(day);
    clock.advance(day);
    // Thursday: Wednesday and Thursday were paused.
    const held = (await board(world.recruiter.ctx, { openingId: opening.id })).cards.find(card => card.id === a.id)!;
    expect(held.clock).toEqual({ status: 'paused', elapsed: 1, expected: 1, overdue: false });
    expect(held.flags).toMatchObject({ onHold: true, waiting: false });
    await releaseHold(world.recruiter.ctx, { id: a.id }, { expectedVersion: 3 });
    clock.advance(day);
    // Friday counts again: two business days against one expected.
    expect((await candidacy(world.recruiter.ctx, { id: a.id })).clock).toEqual({ status: 'running', elapsed: 2, expected: 1, overdue: true });
    expect((await candidacyList(world.recruiter.ctx, { openingId: opening.id, overdue: true })).map(line => line.id)).toEqual([a.id]);
    // A stage without expected days has a clock with no target.
    const b = await candidate(world, opening.id);
    expect((await candidacy(world.recruiter.ctx, { id: b.id })).clock).toMatchObject({ status: 'running', expected: null, overdue: false });
    expect((await candidacyList(world.recruiter.ctx, { openingId: opening.id, overdue: true })).map(line => line.id)).toEqual([a.id]);
  });

  it('sends the lead recruiter one digest a day counting what waits past its running clock, and none to anyone else', async () => {
    const clock = manualClock(MONDAY);
    const world = await recruitingWorld({ clock });
    const opening = await opened(world);
    const late = await candidate(world, opening.id);
    const waiting = await candidate(world, opening.id);
    const fresh = await candidate(world, opening.id);
    await moveCandidacy(world.recruiter.ctx, { id: late.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
    await moveCandidacy(world.recruiter.ctx, { id: waiting.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
    clock.advance(day);
    clock.advance(day);
    await setWaitingForCandidate(world.recruiter.ctx, { id: waiting.id, waiting: true }, { expectedVersion: 2 });
    await moveCandidacy(world.recruiter.ctx, { id: fresh.id, stageId: opening.stage('interview') }, { expectedVersion: 1 });
    clock.advance(day);
    // Thursday: `late` counts three days against one; `waiting` is paused; `fresh` is within five.
    // A new arrival must not push already-due work to tomorrow.
    await candidate(world, opening.id);
    await runDue(world.t.ctx);
    expect(await digests(world)).toEqual([[world.rui.personId, { overdue: 1, openings: 1, digestOn: '2026-11-19' }]]);
    await runDue(world.t.ctx);
    expect(await digests(world)).toHaveLength(1);
    clock.advance(day);
    await runDue(world.t.ctx);
    expect(await digests(world)).toContainEqual([world.rui.personId, { overdue: 1, openings: 1, digestOn: '2026-11-20' }]);
    expect(await digests(world)).toHaveLength(2);
  });

  it('starts one digest for a new lead across reassigned Openings, with no new Candidacies', async () => {
    const clock = manualClock(MONDAY);
    const world = await recruitingWorld({ clock });
    const first = await opened(world);
    const second = await opened(world);
    await screeningCandidacy(world, first);
    await screeningCandidacy(world, second);
    clock.advance(Duration.hours(48));

    for (const { id } of [first, second]) {
      await changeTeam(world.recruiter.ctx, { id, members: teamLedBy(world, world.lia.personId) });
    }
    // One outstanding run for Rui (now a no-op), and one for Lia, not one per Opening.
    expect(await runDue(world.t.ctx)).toEqual({ ran: 2, willRetry: 0, gaveUp: 0 });
    expect(await digests(world)).toEqual([[world.lia.personId, { overdue: 2, openings: 2, digestOn: '2026-11-18' }]]);
    await runDue(world.t.ctx);
    expect(await digests(world)).toHaveLength(1);
  });

  it('keeps notifying the outgoing lead until the effective date and skips a superseded assignment', async () => {
    const clock = manualClock(MONDAY);
    const world = await recruitingWorld({ clock });
    const opening = await opened(world);
    const { id } = opening;
    const added = await screeningCandidacy(world, opening);
    const members = teamLedBy(world, world.lia.personId);
    await changeTeam(world.recruiter.ctx, { id, members, effectiveOn: LocalDate.parse('2026-11-19') });
    // Supersede Thursday's assignment and set the new lead to start on Friday instead.
    await changeTeam(world.recruiter.ctx, { id, members: teamLedBy(world, world.rui.personId), effectiveOn: LocalDate.parse('2026-11-19') });
    await changeTeam(world.recruiter.ctx, { id, members, effectiveOn: LocalDate.parse('2026-11-20') });
    // A team addition for an interview cannot erase either pending lead change.
    await scheduleInterview(world.recruiter.ctx, {
      candidacyId: added.id, startsAt: Instant.plus(MONDAY, day), timeZone: 'UTC', durationMinutes: 30, mode: 'phone', interviewerPersonIds: [world.bia.personId],
    });

    clock.advance(Duration.hours(48));
    await runDue(world.t.ctx);
    clock.advance(day);
    await runDue(world.t.ctx);
    expect(await digests(world)).toEqual(expect.arrayContaining([
      [world.rui.personId, { overdue: 1, openings: 1, digestOn: '2026-11-18' }],
      [world.rui.personId, { overdue: 1, openings: 1, digestOn: '2026-11-19' }],
    ]));
    expect(await digests(world)).toHaveLength(2);

    clock.advance(day);
    await runDue(world.t.ctx);
    expect(await digests(world)).toContainEqual([world.lia.personId, { overdue: 1, openings: 1, digestOn: '2026-11-20' }]);
    expect(await digests(world)).toHaveLength(3);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/board',
  route: boardRoute,
  arrange: async t => ({ query: { openingId: (await arrangedCandidacy(t)).openingId } }),
  population: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, subject.personId);
      return { request: { query: { openingId: created.openingId } }, markers: [created.id] };
    },
  },
  involvement: {
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, undefined, subject.member);
      return { request: { query: { openingId: created.openingId } }, markers: [created.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/candidacies',
  route: listRoute,
  arrange: async t => ({ query: { openingId: (await arrangedCandidacy(t)).openingId } }),
  population: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, subject.personId);
      return { request: { query: { openingId: created.openingId } }, markers: [created.id] };
    },
  },
  involvement: {
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, undefined, subject.member);
      return { request: { query: { openingId: created.openingId } }, markers: [created.id] };
    },
  },
});

let arranged = 0;

/** A Candidacy on an Opening arranged by the matrix's broad user, optionally with a team member over a dated interval. */
async function arrangedCandidacy(t: TestContext, legalEntityId?: Id, personId?: Id, member?: { personId: Id; from: LocalDate; until: LocalDate | null }) {
  arranged += 1;
  await ensureDefaults(t.ctx);
  const entity = legalEntityId ?? (await testLegalEntities(t, 1))[0]!;
  const root = (await orgChoices(t.ctx, {})).units.find(item => item.parentId === null)
    ?? await saveUnit(t.ctx, { name: 'Raiz do teste', parentId: null, typeCode: 'company', validFrom: START });
  const unit = await saveUnit(t.ctx, { name: `Unidade do lote ${arranged}`, parentId: root.id, typeCode: 'department', validFrom: START });
  const job = await saveJob(t.ctx, { code: `JOB-LOTE-${arranged}`, title: 'Cargo do teste', validFrom: START });
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' }).catch(() => null);
  const hiring = t.people.addRelationship({ name: `Gestor do lote ${arranged}`, legalEntityId: entity, start: START });
  const draft = await draftRequisition(t.ctx, { title: 'Vaga do teste', legalEntityId: entity, unitId: unit.id, jobId: job.id, kind: 'new', slots: 1, hiringManagerPersonId: hiring.personId });
  await authoriseRequisitionDirectly(t.ctx, { id: draft.id });
  const template = await savePipelineTemplate(t.ctx, { name: `Modelo do lote ${arranged}`, stages: STAGES });
  const recruiter = t.people.addRelationship({ name: `Recrutadora do lote ${arranged}`, legalEntityId: entity, start: START });
  const opening = await openOpening(t.ctx, { requisitionId: draft.id, templateId: template.id, members: [{ personId: recruiter.personId, role: 'recruiter', lead: true }] });
  if (member) {
    const { recruitingOpeningMember } = await import('../../../server/areas/recruiting/schema');
    await t.db.insert(recruitingOpeningMember).values({
      organizationId: t.organization.id,
      openingId: opening.id,
      personId: member.personId,
      role: 'interviewer',
      lead: false,
      validFrom: member.from,
      validTo: member.until,
      addedBy: 'test',
    });
  }
  const subject = personId ?? t.people.addRelationship({ name: `Candidato do lote ${arranged}`, legalEntityId: entity, start: START }).personId;
  return addCandidacy(t.ctx, { openingId: opening.id, personId: subject });
}
