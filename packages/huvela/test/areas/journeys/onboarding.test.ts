/**
 * Operation group `onboarding` of the `journeys` area through the area's entry point: the shipped
 * onboarding template, the First-day Brief saved and released, the Buddy bound after opening,
 * Check-ins held and skipped (notes are `performance` data: the newcomer, the manager and HR read
 * them, the buddy never does), the Trial Review opened before each trial term ends, following an
 * extension, recommended by the manager and decided by HR through the approvals effect, escalated
 * and lapsed by its due work; typed errors, audit events, events; the Processing Registry; access
 * cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { equipmentJourneyActions, workAccessJourneyActions } from '../../../server/areas/assets';
import {
  chooseBuddy, holdCheckIn, journey, myOnboardings, onboarding, openJourney, recommendTrialOutcome, releaseBrief, saveBrief, skipCheckIn, trialReviews,
} from '../../../server/areas/journeys';
import { defaults as journeysDefaults } from '../../../server/areas/journeys/defaults';
import { type TrialMovementInput, type TrialTerm, serveTrialMovements, serveTrialTerms } from '../../../server/areas/journeys/ports';
import { movementApplied } from '../../../server/areas/people';
import { privacyDeclarations } from '../../../server/composition';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import onboardingRoute from '../../../server/api/huvela/ui/journeys/onboarding/index.get';
import mineRoute from '../../../server/api/huvela/ui/journeys/onboarding/mine.get';
import trialReviewsRoute from '../../../server/api/huvela/ui/journeys/onboarding/trial-reviews/index.get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
  testSubjectKind,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const START = day('2020-01-02');
/** The newcomer started twelve days before the test's today (2026-11-14). */
const FIRST_DAY = day('2026-11-02');
/** The first trial term ends six days after today: its review opened on 2026-11-10. */
const TERM_END = day('2026-11-20');
const HR = ['huvela.journeys.view', 'huvela.journeys.manage', 'huvela.tasks.use'] as const;
const PARTICIPANT = ['huvela.tasks.use', 'huvela.self.use'] as const;

registerDefaults('access', accessDefaults);
if (journeysDefaults) registerDefaults('journeys', journeysDefaults);

const perTest: (() => void)[] = [];
beforeEach(() => {
  // The People fixture serves the port, not the Assets tables' relationship foreign keys.
  // Keep the shipped action keys and test the onboarding contract with a fake provisioner.
  const equipment = equipmentJourneyActions.find(action => action.key === 'assets.provide_equipment')!;
  const access = workAccessJourneyActions.find(action => action.key === 'assets.provide_work_access')!;
  const a = vi.spyOn(equipment, 'start').mockImplementation(async (_ctx, input) => `${input.journeyId}:${input.itemKey}`);
  const b = vi.spyOn(access, 'start').mockImplementation(async (_ctx, input) => `${input.journeyId}:${input.itemKey}`);
  perTest.push(() => a.mockRestore(), () => b.mockRestore());
});
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/** The contract terms and the Movements the people area would answer, as fakes. */
function fakeTrialPorts(): { readonly terms: Map<Id, TrialTerm>; readonly drafts: TrialMovementInput[] } {
  const terms = new Map<Id, TrialTerm>();
  const drafts: TrialMovementInput[] = [];
  perTest.push(serveTrialTerms({ async trialOn(_ctx, input) {
    return terms.get(input.relationshipId) ?? null;
  } }));
  perTest.push(serveTrialMovements({ async draft(_ctx, input) {
    drafts.push(input);
    return newId();
  } }));
  return { terms, drafts };
}

interface Person {
  readonly relationshipId: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly le: Id;
  readonly manager: Person;
  readonly newcomer: Person;
  readonly buddy: Person;
  readonly managerUser: TestContext;
  readonly newcomerUser: TestContext;
  readonly buddyUser: TestContext;
  readonly outsiderUser: TestContext;
  /** HR whose Grant carries every class but `performance`. */
  readonly hrWithoutPerformance: TestContext;
  readonly ports: ReturnType<typeof fakeTrialPorts>;
  readonly journeyId: Id;
}

async function userFor(t: TestContext, id: string, personId: Id, permissions: readonly `${string}.${string}.${string}`[]): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  await linkFor(t, user, personId);
  return user;
}

let triggers = 0;

/**
 * HR (a Grant over everyone and the HR generalist profile, so it approves Trial Reviews), a
 * manager, a newcomer on a trial contract who started twelve days ago, a colleague to be the buddy
 * and an outsider; the newcomer's onboarding opened from the shipped template.
 */
async function world(): Promise<World> {
  const ports = fakeTrialPorts();
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [...HR] });
  const admin = await accessAdministrator(t);
  const hrProfile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: t.session.user.id, profileId: hrProfile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  const [le] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Marta Gestora', legalEntityId: le!, start: START });
  const newcomer = t.people.addRelationship({ name: 'Nilo Novato', legalEntityId: le!, start: FIRST_DAY, managerId: manager.relationshipId });
  const buddy = t.people.addRelationship({ name: 'Beto Padrinho', legalEntityId: le!, start: START, managerId: manager.relationshipId });
  const outsider = t.people.addRelationship({ name: 'Otto Alheio', legalEntityId: le!, start: START });
  const managerUser = await userFor(t, 'manager', manager.personId, [...PARTICIPANT, 'huvela.team.use']);
  const newcomerUser = await userFor(t, 'newcomer', newcomer.personId, [...PARTICIPANT]);
  const buddyUser = await userFor(t, 'buddy', buddy.personId, [...PARTICIPANT]);
  const outsiderUser = await userFor(t, 'outsider', outsider.personId, [...PARTICIPANT, 'huvela.team.use']);
  const hrWithoutPerformance = await t.asUser({ id: 'hr-no-performance', name: 'HR without performance' }, { permissions: [...HR] });
  await grantFor(t, hrWithoutPerformance, { capabilities: [...HR], dataClasses: ['directory', 'employment'] });
  ports.terms.set(newcomer.relationshipId, { end: TERM_END, sequence: 1 });
  triggers += 1;
  const opened = await openJourney(t.ctx, {
    kind: 'onboarding', relationshipId: newcomer.relationshipId, trigger: { kind: 'manual', ref: `onboarding-${triggers}` }, referenceDates: { start_date: FIRST_DAY },
  });
  await drainOutbox(t.ctx);
  return { t, clock, le: le!, manager, newcomer, buddy, managerUser, newcomerUser, buddyUser, outsiderUser, hrWithoutPerformance, ports, journeyId: opened.journeyId };
}

async function refusal(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const ruleOf = (error: HuvelaError) => (error.toJSON().details as { rule?: string } | undefined)?.rule;
const auditActions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);
const eventsOf = async (t: TestContext, type: string) => t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
const view = (w: World, user?: TestContext) => onboarding((user ?? w.t).ctx, { journeyId: w.journeyId });
const checkInAt = async (w: World, milestone: number, user?: TestContext) => (await view(w, user)).checkIns!.find(item => item.milestone === milestone)!;
const itemOf = async (w: World, key: string) => (await journey(w.t.ctx, { id: w.journeyId })).items.find(item => item.key === key)!;

const BRIEF = {
  arrivalTime: '08:30',
  timeZone: 'America/Sao_Paulo',
  place: 'Recepção do prédio administrativo',
  contactNote: 'Pergunte pela Marta na recepção.',
  whatToBring: 'Documento com foto.',
  agenda: '08:30 boas-vindas\n10:00 visita à área',
  support: 'Suporte de TI: ramal 4400.',
};

describe('the shipped onboarding template', () => {
  it('opens with the nine template items, the four Check-ins scheduled and 30 and 90 days required', async () => {
    const w = await world();
    const opened = await journey(w.t.ctx, { id: w.journeyId });
    expect(opened.items.map(item => item.key)).toEqual([
      'verify_start', 'choose_buddy', 'first_day_brief', 'equipment', 'work_access', 'welcome_conversation', 'accept_policies', 'complete_profile',
      'check_in_7', 'check_in_30', 'check_in_60', 'check_in_90',
    ]);
    const checkIns = (await view(w)).checkIns!;
    expect(checkIns.map(item => [item.milestone, item.required, item.dueOn, item.state])).toEqual([
      [7, false, '2026-11-09', 'scheduled'],
      [30, true, '2026-12-02', 'scheduled'],
      [60, false, '2027-01-01', 'scheduled'],
      [90, true, '2027-01-31', 'scheduled'],
    ]);
    expect(checkIns[0]!.overdue).toBe(true);
  });

  it('publishes the milestone day once, from the due work, without a note', async () => {
    const w = await world();
    await runDue(w.t.ctx);
    await runDue(w.t.ctx);
    const events = await eventsOf(w.t, 'journeys.onboarding.milestoneReached.v1');
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toMatchObject({ journeyId: w.journeyId, milestone: 7, on: '2026-11-09' });
  });
});

describe('the First-day Brief', () => {
  it('is saved by the manager as a draft, released to the newcomer, and completes the manager\'s item', async () => {
    const w = await world();
    const saved = await saveBrief(w.managerUser.ctx, { journeyId: w.journeyId, place: BRIEF.place });
    expect((await view(w, w.newcomerUser)).brief, 'a draft is not the newcomer\'s yet').toBeNull();
    const early = await refusal(releaseBrief(w.managerUser.ctx, { journeyId: w.journeyId }, { expectedVersion: saved.version }));
    expect([early.code, ruleOf(early)]).toEqual(['invalid_input', 'brief_time_required']);
    const complete = await saveBrief(w.managerUser.ctx, { journeyId: w.journeyId, ...BRIEF, contactPersonId: w.manager.personId }, { expectedVersion: saved.version });
    const released = await releaseBrief(w.managerUser.ctx, { journeyId: w.journeyId }, { expectedVersion: complete.version });
    expect(released.released).toBe(true);
    await drainOutbox(w.t.ctx);
    expect((await view(w, w.newcomerUser)).brief).toMatchObject({ arrivalTime: '08:30', place: BRIEF.place, contactName: 'Marta Gestora', releasedAt: expect.any(String) });
    expect(await itemOf(w, 'first_day_brief')).toMatchObject({ taskState: 'done' });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.brief.created', 'journeys.brief.saved', 'journeys.brief.released']));
    const again = await refusal(releaseBrief(w.managerUser.ctx, { journeyId: w.journeyId }, { expectedVersion: released.version }));
    expect([again.code, ruleOf(again)]).toEqual(['domain_rule_violated', 'brief_released']);
  });

  it('refuses a malformed field and a writer who is not the manager or HR', async () => {
    const w = await world();
    const link = await refusal(saveBrief(w.managerUser.ctx, { journeyId: w.journeyId, link: 'http://insecure.example' }));
    expect([link.code, ruleOf(link)]).toEqual(['invalid_input', 'brief_link']);
    const zone = await refusal(saveBrief(w.managerUser.ctx, { journeyId: w.journeyId, timeZone: 'Mars/Olympus' }));
    expect(ruleOf(zone)).toBe('brief_time_zone');
    const newcomer = await refusal(saveBrief(w.newcomerUser.ctx, { journeyId: w.journeyId, place: 'Casa' }));
    expect([newcomer.code, ruleOf(newcomer)]).toEqual(['no_access', 'not_the_manager']);
    const outsider = await refusal(saveBrief(w.outsiderUser.ctx, { journeyId: w.journeyId, place: 'Casa' }));
    expect(outsider.code).toBe('no_permission');
  });
});

describe('the Buddy', () => {
  it('is bound by the manager after the Journey opens and sees the brief and no Check-in', async () => {
    const w = await world();
    const opened = await journey(w.t.ctx, { id: w.journeyId });
    await chooseBuddy(w.managerUser.ctx, { journeyId: w.journeyId, personId: w.buddy.personId }, { expectedVersion: opened.version });
    await drainOutbox(w.t.ctx);
    expect((await view(w)).buddy).toEqual({ personId: w.buddy.personId, name: 'Beto Padrinho' });
    expect(await itemOf(w, 'choose_buddy')).toMatchObject({ taskState: 'done' });
    const seen = await view(w, w.buddyUser);
    expect(seen).toMatchObject({ as: 'buddy', checkIns: null, trialReviews: null });
    expect(await myOnboardings(w.buddyUser.ctx, {})).toEqual([{ journeyId: w.journeyId, as: 'buddy', personName: 'Nilo Novato', startDate: FIRST_DAY }]);
    expect(await myOnboardings(w.managerUser.ctx, {})).toMatchObject([{ journeyId: w.journeyId, as: 'manager' }]);
    expect(await auditActions(w.t)).toContain('journeys.journey.role_bound');
  });

  it('is never the manager themself or the newcomer', async () => {
    const w = await world();
    const self = await refusal(chooseBuddy(w.managerUser.ctx, { journeyId: w.journeyId, personId: w.manager.personId }));
    expect(ruleOf(self)).toBe('buddy_is_manager');
    const subject = await refusal(chooseBuddy(w.managerUser.ctx, { journeyId: w.journeyId, personId: w.newcomer.personId }));
    expect(ruleOf(subject)).toBe('role_holder_subject');
    const buddy = await refusal(chooseBuddy(w.buddyUser.ctx, { journeyId: w.journeyId, personId: w.buddy.personId }));
    expect(buddy.code).toBe('no_permission');
  });
});

describe('Check-ins', () => {
  it('is held by the manager with notes and an attention point; the newcomer writes their own notes', async () => {
    const w = await world();
    const seven = await checkInAt(w, 7);
    const own = await holdCheckIn(w.newcomerUser.ctx, { checkInId: seven.id, notes: 'Estou me adaptando bem.' }, { expectedVersion: seven.version });
    expect(own.state).toBe('scheduled');
    const held = await holdCheckIn(w.managerUser.ctx, {
      checkInId: seven.id,
      notes: 'Boa primeira semana.',
      attentionPoints: [{ topic: 'tools_and_access', note: 'O acesso ao sistema de chamados ainda não chegou.', followUpOn: day('2026-11-21') }],
    }, { expectedVersion: own.version });
    expect(held.state).toBe('held');
    await drainOutbox(w.t.ctx);
    const shown = await checkInAt(w, 7, w.managerUser);
    expect(shown).toMatchObject({
      state: 'held', heldOn: '2026-11-14', managerNotes: 'Boa primeira semana.', newcomerNotes: 'Estou me adaptando bem.', notesHidden: false,
      attentionPoints: [{ topic: 'tools_and_access', note: 'O acesso ao sistema de chamados ainda não chegou.', followUpOn: '2026-11-21', state: 'open' }],
    });
    expect(await itemOf(w, 'check_in_7')).toMatchObject({ taskState: 'done' });
    expect((await eventsOf(w.t, 'journeys.checkIn.held.v1'))[0]!.data).toEqual({ journeyId: w.journeyId, checkInId: seven.id, relationshipId: w.newcomer.relationshipId, milestone: 7, heldOn: '2026-11-14' });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.check_in.scheduled', 'journeys.check_in.notes_written', 'journeys.check_in.held']));
    const again = await refusal(holdCheckIn(w.managerUser.ctx, { checkInId: seven.id, notes: null }, { expectedVersion: held.version }));
    expect([again.code, ruleOf(again)]).toEqual(['domain_rule_violated', 'check_in_held']);
  });

  it('refuses an unknown topic, points from the newcomer, a future day and a stale version', async () => {
    const w = await world();
    const seven = await checkInAt(w, 7);
    const topic = await refusal(holdCheckIn(w.managerUser.ctx, { checkInId: seven.id, notes: null, attentionPoints: [{ topic: 'salary', note: 'x' }] }));
    expect([topic.code, ruleOf(topic)]).toEqual(['invalid_input', 'attention_topic']);
    expect((topic.toJSON().details as { issues: { path: string[] }[] }).issues[0]!.path).toEqual(['attentionPoints', '0', 'topic']);
    const points = await refusal(holdCheckIn(w.newcomerUser.ctx, { checkInId: seven.id, notes: null, attentionPoints: [{ topic: 'workload', note: 'Muito trabalho' }] }));
    expect([points.code, ruleOf(points)]).toEqual(['no_access', 'attention_by_manager']);
    const future = await refusal(holdCheckIn(w.managerUser.ctx, { checkInId: seven.id, notes: null, heldOn: day('2026-11-20') }));
    expect(ruleOf(future)).toBe('held_on');
    const stale = await refusal(holdCheckIn(w.managerUser.ctx, { checkInId: seven.id, notes: null }, { expectedVersion: seven.version + 5 }));
    expect(stale.code).toBe('version_conflict');
  });

  it('is skipped by the manager with a reason, never by the newcomer, and the item is done', async () => {
    const w = await world();
    const seven = await checkInAt(w, 7);
    const refused = await refusal(skipCheckIn(w.newcomerUser.ctx, { checkInId: seven.id, reason: 'absent' }));
    expect([refused.code, ruleOf(refused)]).toEqual(['no_access', 'skip_by_manager']);
    const skipped = await skipCheckIn(w.managerUser.ctx, { checkInId: seven.id, reason: 'absent', note: 'Atestado na semana.' }, { expectedVersion: seven.version });
    expect(skipped.state).toBe('skipped');
    await drainOutbox(w.t.ctx);
    expect(await checkInAt(w, 7, w.managerUser)).toMatchObject({ state: 'skipped', skipReason: 'absent', skipNote: 'Atestado na semana.', overdue: false });
    expect(await itemOf(w, 'check_in_7')).toMatchObject({ taskState: 'done' });
    expect(await auditActions(w.t)).toContain('journeys.check_in.skipped');
  });
});

describe('who reads Check-in notes (performance data)', () => {
  it('shows them to the newcomer, the manager and HR with performance; hides them from HR without it and from the buddy', async () => {
    const w = await world();
    const opened = await journey(w.t.ctx, { id: w.journeyId });
    await chooseBuddy(w.managerUser.ctx, { journeyId: w.journeyId, personId: w.buddy.personId }, { expectedVersion: opened.version });
    const seven = await checkInAt(w, 7);
    await holdCheckIn(w.managerUser.ctx, { checkInId: seven.id, notes: 'Conversa tranquila.', attentionPoints: [{ topic: 'workload', note: 'Ritmo puxado na linha.' }] }, { expectedVersion: seven.version });
    expect((await checkInAt(w, 7, w.newcomerUser)).managerNotes).toBe('Conversa tranquila.');
    expect((await checkInAt(w, 7)).managerNotes, 'HR with performance').toBe('Conversa tranquila.');
    const hidden = await checkInAt(w, 7, w.hrWithoutPerformance);
    expect(hidden).toMatchObject({ state: 'held', notesHidden: true, managerNotes: null, newcomerNotes: null, attentionPoints: [] });
    expect((await view(w, w.buddyUser)).checkIns).toBeNull();
    const refused = await refusal(holdCheckIn(w.buddyUser.ctx, { checkInId: seven.id, notes: 'Oi' }));
    expect([refused.code, ruleOf(refused)]).toEqual(['no_access', 'check_in_not_yours']);
    const outsider = await refusal(view(w, w.outsiderUser));
    expect(outsider.code).toBe('not_found');
  });
});

const applyMovement = defineCommand('test.journeysApplyContractChange', async (ctx, input: Person & { legalEntityId: Id; effectiveDate: LocalDate }) => {
  await publish(ctx, movementApplied, {
    subject: { kind: testSubjectKind, id: input.relationshipId },
    legalEntityId: input.legalEntityId,
    data: {
      movementId: newId(), relationshipId: input.relationshipId, personId: input.personId, legalEntityId: input.legalEntityId, type: 'contract_change', reasonClass: null,
      effectiveDate: input.effectiveDate, factGroups: ['contract_terms'], correctsMovementId: null, batchId: null,
    },
  });
  await recordTestAuditEvent(ctx);
});

async function decide(w: World, caseId: Id, outcome: 'approved' | 'rejected') {
  const state = await caseState(w.t.ctx, { caseId });
  return decideCase(w.t.ctx, { caseId, outcome, ...(outcome === 'rejected' ? { comment: 'Vamos conversar antes.' } : {}) }, { expectedVersion: state!.version });
}

describe('the Trial Review', () => {
  it('opens before the trial term ends from the contract terms, and the manager is the one to recommend', async () => {
    const w = await world();
    const [review] = await trialReviews(w.t.ctx, {});
    expect(review).toMatchObject({ relationshipId: w.newcomer.relationshipId, termEnd: TERM_END, sequence: 1, state: 'open', decideBy: '2026-11-17', journeyId: w.journeyId });
    expect((await view(w, w.managerUser)).trialReviews).toHaveLength(1);
    expect((await view(w, w.newcomerUser)).trialReviews, 'the newcomer does not see it').toBeNull();
    expect(await eventsOf(w.t, 'journeys.trialReview.opened.v1')).toHaveLength(1);
    const newcomer = await refusal(recommendTrialOutcome(w.newcomerUser.ctx, { trialReviewId: review!.id, outcome: 'keep' }));
    expect(newcomer.code).toBe('not_found');
    const outsider = await refusal(recommendTrialOutcome(w.outsiderUser.ctx, { trialReviewId: review!.id, outcome: 'keep' }));
    expect(outsider.code).toBe('no_permission');
    const missing = await refusal(recommendTrialOutcome(w.managerUser.ctx, { trialReviewId: review!.id, outcome: 'extend' }));
    expect([missing.code, ruleOf(missing)]).toEqual(['invalid_input', 'extend_to_required']);
  });

  it('schedules the review of a term that ends later and opens it on its day', async () => {
    const w = await world();
    const later = w.t.people.addRelationship({ name: 'Lia Depois', legalEntityId: w.le, start: day('2026-11-10'), managerId: w.manager.relationshipId });
    w.ports.terms.set(later.relationshipId, { end: day('2026-12-31'), sequence: 1 });
    await openJourney(w.t.ctx, { kind: 'onboarding', relationshipId: later.relationshipId, trigger: { kind: 'manual', ref: `later-${newId()}` }, referenceDates: { start_date: day('2026-11-10') } });
    await drainOutbox(w.t.ctx);
    expect((await trialReviews(w.t.ctx, {})).map(item => item.relationshipId)).toEqual([w.newcomer.relationshipId]);
    w.clock.set(Instant.parse('2026-12-21T12:00:00.000Z'));
    await runDue(w.t.ctx);
    expect((await trialReviews(w.t.ctx, {})).find(item => item.relationshipId === later.relationshipId)).toMatchObject({ termEnd: '2026-12-31', state: 'open' });
  });

  it('HR decides an extension through the approvals effect, which drafts the Movement; the next term gets its own review', async () => {
    const w = await world();
    const [review] = await trialReviews(w.t.ctx, {});
    const recommended = await recommendTrialOutcome(w.managerUser.ctx, {
      trialReviewId: review!.id, outcome: 'extend', extendTo: day('2026-12-20'), note: 'Precisa de mais tempo na operação da prensa.',
    }, { expectedVersion: review!.version });
    expect(recommended).toMatchObject({ state: 'recommended', approvalCaseId: expect.any(String) });
    await decide(w, recommended.approvalCaseId!, 'approved');
    const [decided] = await trialReviews(w.t.ctx, { state: 'decided' });
    expect(decided).toMatchObject({ outcome: 'extend', state: 'decided', movementId: expect.any(String) });
    expect(w.ports.drafts).toEqual([{ relationshipId: w.newcomer.relationshipId, outcome: 'extend', termEnd: TERM_END, extendTo: '2026-12-20' }]);
    expect((await eventsOf(w.t, 'journeys.trialReview.decided.v1'))[0]!.data).toMatchObject({ trialReviewId: review!.id, outcome: 'extend' });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.trial_review.opened', 'journeys.trial_review.recommended', 'journeys.trial_review.decided']));

    // The people area applies the extension: the second term gets a review of its own.
    w.ports.terms.set(w.newcomer.relationshipId, { end: day('2026-12-20'), sequence: 2 });
    await applyMovement(w.t.ctx, { ...w.newcomer, legalEntityId: w.le, effectiveDate: day('2026-11-21') });
    await drainOutbox(w.t.ctx);
    w.clock.set(Instant.parse('2026-12-10T12:00:00.000Z'));
    await runDue(w.t.ctx);
    expect((await trialReviews(w.t.ctx, {})).find(item => item.termEnd === '2026-12-20')).toMatchObject({ sequence: 2, state: 'open' });
  });

  it('decides `end` without a Movement, and a rejection sends the review back for a new recommendation', async () => {
    const w = await world();
    const [review] = await trialReviews(w.t.ctx, {});
    const first = await recommendTrialOutcome(w.managerUser.ctx, { trialReviewId: review!.id, outcome: 'end' }, { expectedVersion: review!.version });
    await decide(w, first.approvalCaseId!, 'rejected');
    const [back] = await trialReviews(w.t.ctx, {});
    expect(back).toMatchObject({ state: 'open', approvalCaseId: null, outcome: null });
    const second = await recommendTrialOutcome(w.managerUser.ctx, { trialReviewId: review!.id, outcome: 'end' }, { expectedVersion: back!.version });
    await decide(w, second.approvalCaseId!, 'approved');
    expect((await trialReviews(w.t.ctx, { state: 'decided' }))[0]).toMatchObject({ outcome: 'end', movementId: null });
    expect(w.ports.drafts).toEqual([]);
  });

  it('escalates HR three days before the end and lapses after it, deciding nothing', async () => {
    const w = await world();
    w.clock.set(Instant.parse('2026-11-17T12:00:00.000Z'));
    await runDue(w.t.ctx);
    expect((await trialReviews(w.t.ctx, {}))[0]).toMatchObject({ state: 'open', escalated: true });
    w.clock.set(Instant.parse('2026-11-21T12:00:00.000Z'));
    await runDue(w.t.ctx);
    const [lapsed] = await trialReviews(w.t.ctx, { state: 'lapsed' });
    expect(lapsed).toMatchObject({ outcome: null, movementId: null });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.trial_review.escalated', 'journeys.trial_review.lapsed']));
    const late = await refusal(recommendTrialOutcome(w.managerUser.ctx, { trialReviewId: lapsed!.id, outcome: 'keep' }));
    expect([late.code, ruleOf(late)]).toEqual(['domain_rule_violated', 'review_lapsed']);
    expect(w.ports.drafts).toEqual([]);
  });
});

describe('Processing Registry', () => {
  it('declares briefs, Check-ins with their notes as performance data, and Trial Reviews; no Onboarding Survey', () => {
    const of = (activity: string) => privacyDeclarations.find(item => item.declaration.activity === activity);
    expect(of('journeys.briefs')).toMatchObject({ module: 'journeys', declaration: { dataClasses: ['directory'], legalBasis: 'contract' } });
    expect(of('journeys.check_ins')).toMatchObject({ declaration: { dataClasses: ['employment', 'performance'], legalBasis: 'legitimate_interest' } });
    expect(of('journeys.trial_reviews')).toMatchObject({ declaration: { dataClasses: ['employment'], legalBasis: 'contract' } });
    expect(privacyDeclarations.some(item => item.module === 'journeys' && item.declaration.activity.includes('survey'))).toBe(false);
  });
});

/** An onboarding about the matrix's subject, its 7-day Check-in held with an attention point. */
async function arrangeOnboarding(t: TestContext, subject?: { relationshipId: Id }): Promise<Id> {
  fakeTrialPorts();
  await ensureDefaults(t.ctx);
  const relationshipId = subject?.relationshipId ?? (await (async () => {
    const [le] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START }).relationshipId;
  })());
  const opened = await openJourney(t.ctx, { kind: 'onboarding', relationshipId, trigger: { kind: 'manual', ref: `matrix-${newId()}` }, referenceDates: { start_date: FIRST_DAY } });
  const seven = (await onboarding(t.ctx, { journeyId: opened.journeyId })).checkIns!.find(item => item.milestone === 7)!;
  await holdCheckIn(t.ctx, { checkInId: seven.id, notes: 'Notas da conversa.', attentionPoints: [{ topic: 'workload', note: 'Ritmo de trabalho.' }] });
  return opened.journeyId;
}

/** A Trial Review about the matrix's subject. */
async function arrangeTrialReview(t: TestContext, subject: { relationshipId: Id }): Promise<void> {
  const ports = fakeTrialPorts();
  ports.terms.set(subject.relationshipId, { end: TERM_END, sequence: 1 });
  await ensureDefaults(t.ctx);
  await openJourney(t.ctx, { kind: 'onboarding', relationshipId: subject.relationshipId, trigger: { kind: 'manual', ref: `matrix-${newId()}` }, referenceDates: { start_date: FIRST_DAY } });
  await drainOutbox(t.ctx);
}

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/onboarding',
    route: onboardingRoute,
    arrange: async t => ({ query: { journeyId: await arrangeOnboarding(t) } }),
    population: { capability: 'huvela.journeys.view', arrange: async (t, subject) => ({ request: { query: { journeyId: await arrangeOnboarding(t, subject) } } }) },
    dataClasses: {
      capability: 'huvela.journeys.view',
      classes: ['performance'],
      fields: ['topic'],
      arrange: async (t, subject) => ({ request: { query: { journeyId: await arrangeOnboarding(t, subject) } } }),
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/onboarding/trial-reviews',
    route: trialReviewsRoute,
    arrange: async (t) => {
      const [le] = await testLegalEntities(t, 1);
      await arrangeTrialReview(t, t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START }));
      return {};
    },
    anotherOrganization: response => expect(response.body).toEqual([]),
    population: {
      capability: 'huvela.journeys.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeTrialReview(t, subject);
        return { request: {}, markers: [subject.relationshipId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/onboarding/mine',
    route: mineRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toEqual([]),
  });
});
