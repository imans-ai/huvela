/**
 * Operation group `offboarding` of the `journeys` area through the area's entry point (ADR 0082,
 * ADR 0083), on the real people area: a worker's and a manager's request and HR's opening; the plan
 * (a Notice Record revision and the termination draft in one command) and its revision; the
 * Dismissal Assessment with `unknown` sources attested; the decision through the termination's own
 * Approval Case (`people.movement_case`); the Need-to-know List (an undisclosed case is invisible,
 * notifications included, to HR outside it); the Communication that applies the termination and
 * publishes the event once; withdrawal; Holdings from registered sources; the Work Hand-over; the
 * Exit Conversation; Rehire Notes; closing; `noticeFacts`; the termination guard; typed errors and
 * audit events; the Processing Registry; access cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addToNeedToKnow, assess, attest, closeOffboarding, confirmRehireNote, noticeFacts, offboardingCase, offboardingCases, offerExitConversation, openOffboarding, planOffboarding,
  readRehireAdvice, recordCommunication, recordExitConversation, rehireAdvice, requestOffboarding, reviseOffboardingPlan, saveHandover, setRehireNote, submitForDecision, withdrawOffboarding,
} from '../../../server/areas/journeys';
import { defaults as journeysDefaults } from '../../../server/areas/journeys/defaults';
import { registerHoldingsSource, registerProtectionSource } from '../../../server/areas/journeys/ports';
import { journeysJourney } from '../../../server/areas/journeys/schema';
import { installStarterElements } from '../../../server/areas/pay';
import { individualRunSource, requestIndividualRun } from '../../../server/areas/payroll';
import { reconcile } from '../../../server/areas/time-off';
import {
  addIdentifier, chainOf, confirmRelationship, createPerson, draftRelationship, endingStates, facts, peoplePortAdapter, requestTermination,
} from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { privacyDeclarations } from '../../../server/composition';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { evaluateBoard } from '../../../server/kernel/analytics';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import caseRoute from '../../../server/api/huvela/ui/journeys/offboarding/[caseId].get';
import casesRoute from '../../../server/api/huvela/ui/journeys/offboarding/index.get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { placementFacts } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const HR = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage', 'huvela.journeys.view',
  'huvela.journeys.manage', 'huvela.offboarding.view', 'huvela.offboarding.manage', 'huvela.offboarding.undisclosed', 'huvela.exit_interviews.read', 'huvela.rehire_notes.read',
  'huvela.rehire_notes.manage',
];

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
if (journeysDefaults) registerDefaults('journeys', journeysDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) cleanups.pop()!();
});

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

let names = 0;

async function hire(t: TestContext, legalEntityId: Id, name: string, managerId?: Id, brazilian = false): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Saldanha ${names}`, givenNames: name, familyNames: `Saldanha ${names}`, birthDate: day('1990-05-06') } })).id;
  if (brazilian) await addIdentifier(t.ctx, { personId, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`journeys-pack:${names}`) });
  const placed = await placementFacts(t, legalEntityId, managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: managerId } } : {});
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: placed });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly le: Id;
  readonly manager: Hired;
  readonly leaver: Hired;
  readonly colleague: Hired;
  readonly managerUser: TestContext;
  readonly leaverUser: TestContext;
  readonly colleagueUser: TestContext;
  /** HR with every Grant and Host Permission, never added to a list. */
  readonly otherHr: TestContext;
  readonly approver: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id, permissions: readonly `${string}.${string}.${string}`[]): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  await linkFor(t, user, personId);
  return user;
}

async function world(brazilian = false): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [le] = await testLegalEntities(t, 1);
  const manager = await hire(t, le!, 'Marta');
  const entityId = brazilian
    ? (await createLegalEntity(t.ctx, {
        country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('journeys-payroll:entity'), 1), legalName: 'Empresa Teste Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
      })).id
    : le!;
  const leaver = await hire(t, entityId, 'Caio', brazilian ? undefined : manager.id, brazilian);
  const colleague = await hire(t, le!, 'Lia', manager.id);
  const hrPerson = await hire(t, le!, 'Helena');
  const managerUser = await userFor(t, 'manager', manager.personId, ['huvela.offboarding.request', 'huvela.team.use', 'huvela.self.use']);
  const leaverUser = await userFor(t, 'leaver', leaver.personId, ['huvela.offboarding.request', 'huvela.self.use']);
  const colleagueUser = await userFor(t, 'colleague', colleague.personId, ['huvela.offboarding.request', 'huvela.self.use', 'huvela.team.use']);
  const otherHr = await t.asUser({ id: 'hr-other', name: 'Outra RH' }, { permissions: 'all' });
  await grantFor(t, otherHr, { capabilities: HR });
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena RH' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, hrPerson.personId);
  await seen(approver);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, clock, le: entityId, manager, leaver, colleague, managerUser, leaverUser, colleagueUser, otherHr, approver };
}

async function refusal(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const ruleOf = (error: HuvelaError) => (error.toJSON().details as { rule?: string } | undefined)?.rule;
const auditActions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);
const eventsOf = (t: TestContext, type: string) => t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
const view = (w: World, caseId: Id, user?: TestContext) => offboardingCase((user ?? w.t).ctx, { caseId });
const version = async (w: World, caseId: Id) => (await view(w, caseId)).version;
const movementOf = async (w: World, caseId: Id) => {
  const movementId = (await view(w, caseId)).movementId!;
  return (await endingStates(w.t.ctx, { movementIds: [movementId] })).get(movementId)!;
};
const statusOn = async (w: World, relationshipId: Id, date: string) => {
  const reading = (await facts(w.t.ctx, { relationshipId, date: day(date) })).groups.status;
  return reading?.state === 'known' ? (reading.value as { status: string }).status : null;
};

it('stores the Brazilian pack’s notice and reuses its termination date for the Movement', async () => {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('journeys-pack:entity'), 1), legalName: 'Empresa Teste Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const leaver = await hire(t, entity.id, 'Caio', undefined, true);
  const opened = await openOffboarding(t.ctx, { relationshipId: leaver.id, modality: 'dismissal', regime: 'in_lieu' });
  const planned = await planOffboarding(t.ctx, { caseId: opened.caseId }, { expectedVersion: opened.version });
  expect(planned).toMatchObject({
    baseDays: 30, terminationDate: '2026-11-14', projectedEnd: '2026-12-20',
    deadlines: expect.arrayContaining([{ code: 'termination_settlement', owner: 'payroll', due: '2026-11-24', reference: 'termination_date', waivable: false }]),
  });
  const saved = await offboardingCase(t.ctx, { caseId: opened.caseId });
  expect(saved.notices.at(-1)).toMatchObject({ pack: 'br', proportionalDays: 6, source: 'law' });
  const endings = await endingStates(t.ctx, { movementIds: [planned.movementId!] });
  expect(endings.get(planned.movementId!)?.effectiveDate).toBe('2026-11-15');
});

/** HR opens a dismissal of its own: undisclosed, HR the first member of its list. */
async function openDismissal(w: World, regime: 'worked' | 'in_lieu' = 'in_lieu'): Promise<Id> {
  const opened = await openOffboarding(w.t.ctx, { relationshipId: w.leaver.id, modality: 'dismissal', regime, proposedLastDay: day('2026-11-20') });
  return opened.caseId;
}

/** Planned on today, assessed and every `unknown` attested. */
async function plannedAndAssessed(w: World, caseId: Id): Promise<void> {
  await planOffboarding(w.t.ctx, { caseId, givenAt: TEST_NOW }, { expectedVersion: await version(w, caseId) });
  let assessed = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
  for (const finding of assessed.findings.filter(item => item.outcome === 'unknown')) {
    assessed = await attest(w.t.ctx, { caseId, source: finding.source, code: finding.code, statement: 'Sem mandato na CIPA nem cargo sindical; conferido fora do Huvela.' }, { expectedVersion: assessed.version });
  }
}

/** Planned, assessed, submitted and approved by HR: `decided`, the termination `authorized`. */
async function decided(w: World): Promise<Id> {
  const caseId = await openDismissal(w);
  await plannedAndAssessed(w, caseId);
  await submitForDecision(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
  const movement = await movementOf(w, caseId);
  const state = await caseState(w.t.ctx, { caseId: movement.approvalCaseId! });
  await decideCase(w.approver.ctx, { caseId: movement.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version });
  await drainOutbox(w.t.ctx);
  return caseId;
}

async function communicated(w: World): Promise<Id> {
  const caseId = await decided(w);
  await recordCommunication(w.t.ctx, { caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'acceptance' }, { expectedVersion: await version(w, caseId) });
  await drainOutbox(w.t.ctx);
  return caseId;
}

it('pins the Time Off vacation settlement on the termination Individual Run from the communicated notice', async () => {
  const w = await world(true);
  await grantFor(w.t, w.t, { capabilities: ['huvela.payroll.prepare', 'huvela.payroll.view', 'huvela.time_off.view', 'huvela.time_off.manage'], dataClasses: ['payroll_financial', 'time'] });
  await installStarterElements(w.t.ctx, { legalEntityId: w.le });
  await reconcile(w.t.ctx, { relationshipId: w.leaver.id });
  const triggeringFact = await communicated(w);
  const input = { kind: 'termination' as const, relationshipId: w.leaver.id, triggeringFact };
  const run = await requestIndividualRun(w.t.ctx, input);
  expect(await requestIndividualRun(w.t.ctx, input)).toMatchObject({ id: run.id });
  const collect = defineQuery('test.terminationFacts', (ctx, { id, ...scope }: typeof run) => individualRunSource.collect(ctx, { ...scope, runId: id }, []));
  const { facts: inputFacts } = await collect(w.t.ctx, run);
  expect(inputFacts).toContainEqual(expect.objectContaining({
    factType: 'individual.termination',
    detail: expect.objectContaining({
      vacationSettlement: expect.objectContaining({
        status: 'settled', legalEnd: day('2026-12-26'), reasonClass: 'without_cause',
        pins: expect.arrayContaining([expect.objectContaining({ key: 'time-off.clt-vacation' })]),
      }),
    }),
  }));
});

describe('requesting and opening a case', () => {
  it('takes a manager\'s request as undisclosed, shown to HR as a neutral row until HR opens it', async () => {
    const w = await world();
    const requested = await requestOffboarding(w.managerUser.ctx, {
      relationshipId: w.leaver.id, modality: 'dismissal', proposedLastDay: day('2026-12-15'), justification: 'Reestruturação da equipe de expedição.',
    });
    expect(requested.state).toBe('requested');
    const neutral = (await offboardingCases(w.t.ctx, {})).find(item => item.id === requested.caseId);
    expect(neutral).toMatchObject({ named: false, personId: null, personName: null, modality: null, state: 'requested', disclosed: false });
    const hidden = await refusal(view(w, requested.caseId));
    expect(hidden.code).toBe('not_found');

    const opened = await openOffboarding(w.t.ctx, { caseId: requested.caseId }, { expectedVersion: requested.version });
    expect(opened.state).toBe('planning');
    expect(await view(w, requested.caseId)).toMatchObject({ named: true, personId: w.leaver.personId, modality: 'dismissal', initiator: 'line_manager', state: 'planning' });
    expect((await view(w, requested.caseId)).members.map(item => item.name)).toEqual(expect.arrayContaining([expect.stringContaining('Marta')]));
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.offboarding.requested', 'journeys.offboarding.need_to_know_added', 'journeys.offboarding.opened']));
  });

  it('takes a worker\'s resignation as disclosed, and refuses the wrong requester, Modality or a second case', async () => {
    const w = await world();
    const resignation = await requestOffboarding(w.leaverUser.ctx, { relationshipId: w.leaver.id, modality: 'resignation', proposedLastDay: day('2026-12-14') });
    expect((await view(w, resignation.caseId))).toMatchObject({ disclosed: true, initiator: 'worker', state: 'requested', members: [] });
    const twice = await refusal(requestOffboarding(w.leaverUser.ctx, { relationshipId: w.leaver.id, modality: 'resignation' }));
    expect([twice.code, ruleOf(twice)]).toEqual(['domain_rule_violated', 'case_open']);
    const managerResigns = await refusal(requestOffboarding(w.managerUser.ctx, { relationshipId: w.colleague.id, modality: 'resignation', justification: 'x' }));
    expect(ruleOf(managerResigns)).toBe('manager_modality');
    const workerDismisses = await refusal(requestOffboarding(w.colleagueUser.ctx, { relationshipId: w.colleague.id, modality: 'dismissal' }));
    expect(ruleOf(workerDismisses)).toBe('worker_modality');
    const colleague = await refusal(requestOffboarding(w.colleagueUser.ctx, { relationshipId: w.manager.id, modality: 'dismissal', justification: 'x' }));
    expect([colleague.code, ruleOf(colleague)]).toEqual(['no_access', 'not_yours']);
    const noReason = await refusal(requestOffboarding(w.managerUser.ctx, { relationshipId: w.colleague.id, modality: 'dismissal' }));
    expect([noReason.code, ruleOf(noReason)]).toEqual(['invalid_input', 'justification_required']);
  });
});

describe('the plan', () => {
  it('writes a Notice Record revision and the termination draft in one command, and a revision replaces the draft', async () => {
    const w = await world();
    const caseId = await openDismissal(w, 'worked');
    const planned = await planOffboarding(w.t.ctx, { caseId, givenAt: TEST_NOW, requestedLastDay: null }, { expectedVersion: await version(w, caseId) });
    expect(planned).toMatchObject({ revision: 1, lastDayWorked: '2026-11-20', terminationDate: '2026-11-20', baseDays: 30, warnings: [{ code: 'worked_notice_short' }] });
    const draft = await movementOf(w, caseId);
    expect(draft).toMatchObject({ state: 'draft', effectiveDate: '2026-11-21' });
    const shown = await view(w, caseId);
    expect(shown.notices).toHaveLength(1);
    expect(shown.journeyId).not.toBeNull();
    const [journey] = await w.t.db.select().from(journeysJourney).where(eq(journeysJourney.id, shown.journeyId!));
    expect(journey).toMatchObject({ state: 'proposed', kind: 'offboarding' });

    const revised = await reviseOffboardingPlan(w.t.ctx, { caseId, requestedLastDay: day('2026-12-14') }, { expectedVersion: shown.version });
    expect(revised).toMatchObject({ revision: 2, lastDayWorked: '2026-12-14', warnings: [] });
    expect((await endingStates(w.t.ctx, { movementIds: [draft.movementId] })).get(draft.movementId)!.state).toBe('withdrawn');
    expect(await movementOf(w, caseId)).toMatchObject({ state: 'draft', effectiveDate: '2026-12-15' });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.offboarding.notice_recorded', 'journeys.offboarding.planned', 'people.movement.drafted']));
    const stale = await refusal(planOffboarding(w.t.ctx, { caseId }, { expectedVersion: 1 }));
    expect(stale.code).toBe('version_conflict');
  });
});

describe('the Dismissal Assessment', () => {
  it('attests each unknown finding separately and carries statements only across the same window', async () => {
    const w = await world();
    cleanups.push(registerProtectionSource({
      key: 'test.multiple',
      owner: 'test',
      async assess() {
        return [
          { source: 'test.multiple', code: 'first', outcome: 'unknown' },
          { source: 'test.multiple', code: 'second', outcome: 'unknown' },
        ];
      },
    }));
    const caseId = await openDismissal(w, 'worked');
    await planOffboarding(w.t.ctx, { caseId, givenAt: TEST_NOW }, { expectedVersion: await version(w, caseId) });
    let assessment = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    for (const finding of assessment.findings.filter(item => item.outcome === 'unknown')) {
      assessment = await attest(w.t.ctx, { caseId, source: finding.source, code: finding.code, statement: `Checked ${finding.code}` }, { expectedVersion: assessment.version });
    }
    expect(assessment.current).toBe(true);
    expect(assessment.findings.filter(item => item.source === 'test.multiple').map(item => item.attestation)).toEqual(['Checked first', 'Checked second']);
    const same = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    expect(same.current).toBe(true);
    await reviseOffboardingPlan(w.t.ctx, { caseId, requestedLastDay: day('2026-12-14') }, { expectedVersion: await version(w, caseId) });
    const changed = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    expect(changed.windowUntil).not.toBe(same.windowUntil);
    expect(changed.current).toBe(false);
    expect(changed.findings.filter(item => item.outcome === 'unknown').every(item => item.attestation === null)).toBe(true);
  });

  it('asks the registered sources, makes every missing one unknown for HR to attest, and stays open until each is', async () => {
    const w = await world();
    cleanups.push(registerProtectionSource({
      key: 'test.committee',
      owner: 'test',
      async assess() {
        return [{ source: 'test.committee', outcome: 'review', code: 'committee_member' }];
      },
    }));
    const caseId = await openDismissal(w);
    const early = await refusal(assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) }));
    expect(ruleOf(early)).toBe('plan_required');
    await planOffboarding(w.t.ctx, { caseId, givenAt: TEST_NOW }, { expectedVersion: await version(w, caseId) });
    const assessed = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    expect(assessed.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'test.committee', outcome: 'review' }),
      expect.objectContaining({ source: 'occupational-health.unfit_at_termination', outcome: 'clear', attestation: null }),
      expect.objectContaining({ source: 'rules.protection_clauses', outcome: 'clear' }),
      expect.objectContaining({ source: 'journeys.representation', outcome: 'unknown' }),
    ]));
    expect(assessed).toMatchObject({ outcome: 'unknown', current: false, windowFrom: '2026-11-14', windowUntil: '2026-12-20' });
    const notYet = await refusal(submitForDecision(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) }));
    expect(ruleOf(notYet)).toBe('assessment_not_current');

    let current = await attest(w.t.ctx, { caseId, source: 'journeys.representation', code: 'source_unavailable', statement: 'Sem mandato na CIPA nem cargo sindical.' }, { expectedVersion: assessed.version });
    expect(current.findings.find(item => item.source === 'journeys.representation')).toMatchObject({ attestation: 'Sem mandato na CIPA nem cargo sindical.', attestedBy: 'Test User' });
    const answered = await refusal(attest(w.t.ctx, { caseId, source: 'test.committee', code: 'committee_member', statement: 'x' }, { expectedVersion: current.version }));
    expect(ruleOf(answered)).toBe('source_not_unknown');
    for (const finding of current.findings.filter(item => item.outcome === 'unknown' && item.attestation === null)) {
      current = await attest(w.t.ctx, { caseId, source: finding.source, code: finding.code, statement: 'Nada consta fora do Huvela.' }, { expectedVersion: current.version });
    }
    expect(current).toMatchObject({ outcome: 'review', current: true });

    // A changed window requires HR to attest the unknown findings again.
    await reviseOffboardingPlan(w.t.ctx, { caseId, requestedLastDay: day('2026-11-30') }, { expectedVersion: await version(w, caseId) });
    expect((await view(w, caseId)).assessment).toMatchObject({ current: false });
    let again = await assess(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    expect(again).toMatchObject({ revision: 2, current: false, outcome: 'unknown' });
    for (const finding of again.findings.filter(item => item.outcome === 'unknown')) {
      again = await attest(w.t.ctx, { caseId, source: finding.source, code: finding.code, statement: 'Nada consta fora do Huvela.' }, { expectedVersion: again.version });
    }
    expect(again).toMatchObject({ current: true, outcome: 'review' });
    await submitForDecision(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    const movement = await movementOf(w, caseId);
    const facts = await caseState(w.t.ctx, { caseId: movement.approvalCaseId! });
    expect(facts).toBeTruthy();
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.offboarding.assessed', 'journeys.offboarding.attested', 'journeys.offboarding.submitted']));
  });
});

describe('the decision and the Communication', () => {
  it('requires a new decision if protection changes before the Communication', async () => {
    const w = await world();
    const caseId = await decided(w);
    cleanups.push(registerProtectionSource({
      key: 'test.new_protection',
      owner: 'test',
      async assess() {
        return [{ source: 'test.new_protection', code: 'new_protection', outcome: 'review' }];
      },
    }));

    const error = await refusal(recordCommunication(w.t.ctx, {
      caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'acceptance',
    }, { expectedVersion: await version(w, caseId) }));

    expect(ruleOf(error)).toBe('protection_changed');
    expect(await movementOf(w, caseId)).toMatchObject({ state: 'authorized' });
    expect(await view(w, caseId)).toMatchObject({ disclosed: false, communication: null });
    expect(await eventsOf(w.t, 'journeys.offboarding.communicated.v1')).toEqual([]);
  });

  it('authorises the dismissal at approval, tells nobody, and applies it only when the Communication is recorded', async () => {
    const w = await world();
    const caseId = await decided(w);
    expect((await view(w, caseId))).toMatchObject({ state: 'decided', movementState: 'authorized', disclosed: false });
    expect(await statusOn(w, w.leaver.id, '2026-11-25')).toBe('active');
    const movementId = (await view(w, caseId)).movementId!;
    const applied = async () => (await eventsOf(w.t, 'people.movement.applied.v1')).filter(row => row.subjectId === movementId);
    expect(await applied()).toEqual([]);
    expect(await eventsOf(w.t, 'journeys.offboarding.communicated.v1')).toEqual([]);
    expect(await noticeFacts(w.t.ctx, { relationshipId: w.leaver.id })).toBeNull();

    const future = await refusal(recordCommunication(w.t.ctx, { caseId, communicatedAt: Instant.parse('2026-11-15T12:00:00.000Z'), mode: 'in_person', acknowledgement: 'acceptance' }));
    expect(ruleOf(future)).toBe('communicated_in_future');
    const noWitness = await refusal(recordCommunication(w.t.ctx, { caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'refused_with_witnesses' }));
    expect(ruleOf(noWitness)).toBe('witnesses_required');

    const told = await recordCommunication(w.t.ctx, {
      caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'refused_with_witnesses', witnesses: ['Renata Alves'],
    }, { expectedVersion: await version(w, caseId) });
    expect(told.state).toBe('communicated');
    await drainOutbox(w.t.ctx);
    const shown = await view(w, caseId);
    expect(shown).toMatchObject({ state: 'communicated', disclosed: true, movementState: 'applied', terminationDate: '2026-11-20', communication: { mode: 'in_person', witnesses: ['Renata Alves'] } });
    expect(shown.notices.at(-1)).toMatchObject({ revision: 2, communicated: true, projectedEnd: '2026-12-20' });
    expect(await statusOn(w, w.leaver.id, '2026-11-21')).toBe('ended');
    expect(await applied()).toHaveLength(1);
    const events = await eventsOf(w.t, 'journeys.offboarding.communicated.v1');
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toMatchObject({ caseId, relationshipId: w.leaver.id, modality: 'dismissal', lastDayWorked: '2026-11-20', terminationDate: '2026-11-20' });
    const [journey] = await w.t.db.select().from(journeysJourney).where(eq(journeysJourney.id, shown.journeyId!));
    expect(journey!.state).toBe('open');
    expect(await noticeFacts(w.t.ctx, { relationshipId: w.leaver.id })).toMatchObject({ caseId, regime: 'in_lieu', baseDays: 30, lastDayWorked: '2026-11-20', projectedEnd: '2026-12-20', communicated: true });

    const twice = await refusal(recordCommunication(w.t.ctx, { caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'acceptance' }, { expectedVersion: told.version }));
    expect(ruleOf(twice)).toBe('already_communicated');
    expect(await eventsOf(w.t, 'journeys.offboarding.communicated.v1')).toHaveLength(1);
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.offboarding.decided', 'journeys.offboarding.communicated', 'people.movement.authority_used']));
  });

  it('withdraws the authorisation when the case is withdrawn before the Communication', async () => {
    const w = await world();
    const caseId = await decided(w);
    const before = await movementOf(w, caseId);
    await withdrawOffboarding(w.t.ctx, { caseId, reason: 'A gestão decidiu manter a posição.' }, { expectedVersion: await version(w, caseId) });
    await drainOutbox(w.t.ctx);
    expect((await endingStates(w.t.ctx, { movementIds: [before.movementId] })).get(before.movementId)!.state).toBe('withdrawn');
    const shown = await view(w, caseId);
    expect(shown.state).toBe('withdrawn');
    const [journey] = await w.t.db.select().from(journeysJourney).where(eq(journeysJourney.id, shown.journeyId!));
    expect(journey!.state).toBe('cancelled');
    expect(await statusOn(w, w.leaver.id, '2026-12-31')).toBe('active');
    expect(await eventsOf(w.t, 'journeys.offboarding.communicated.v1')).toEqual([]);
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['people.movement.authority_withdrawn', 'journeys.offboarding.withdrawn']));
    const late = await refusal(recordCommunication(w.t.ctx, { caseId, communicatedAt: TEST_NOW, mode: 'remote', acknowledgement: 'acceptance' }));
    expect(ruleOf(late)).toBe('case_not_decided');
  });

  it('applies a resignation at approval; its Communication records how it was told', async () => {
    const w = await world();
    const requested = await requestOffboarding(w.leaverUser.ctx, { relationshipId: w.leaver.id, modality: 'resignation', proposedLastDay: day('2026-12-14') });
    await openOffboarding(w.t.ctx, { caseId: requested.caseId }, { expectedVersion: requested.version });
    await plannedAndAssessed(w, requested.caseId);
    await submitForDecision(w.t.ctx, { caseId: requested.caseId }, { expectedVersion: await version(w, requested.caseId) });
    const movement = await movementOf(w, requested.caseId);
    const state = await caseState(w.t.ctx, { caseId: movement.approvalCaseId! });
    await decideCase(w.approver.ctx, { caseId: movement.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version });
    await drainOutbox(w.t.ctx);
    expect(await view(w, requested.caseId)).toMatchObject({ state: 'decided', movementState: 'applied', appliedAtCommunication: false });
    expect(await noticeFacts(w.t.ctx, { relationshipId: w.leaver.id })).toMatchObject({ notifyingParty: 'worker', lastDayWorked: '2026-12-14', communicated: false });
    await recordCommunication(w.t.ctx, { caseId: requested.caseId, communicatedAt: TEST_NOW, mode: 'remote', acknowledgement: 'acceptance' }, { expectedVersion: await version(w, requested.caseId) });
    expect(await view(w, requested.caseId)).toMatchObject({ state: 'communicated', lastDayWorked: '2026-12-14' });
    expect(await eventsOf(w.t, 'journeys.offboarding.communicated.v1')).toHaveLength(1);
  });
});

describe('the Need-to-know List', () => {
  it('hides an undisclosed case from HR outside the list, in the list, the case and notifications', async () => {
    const w = await world();
    const caseId = await openDismissal(w);
    expect((await offboardingCases(w.otherHr.ctx, {})).map(item => item.id)).not.toContain(caseId);
    expect((await refusal(view(w, caseId, w.otherHr))).code).toBe('not_found');
    expect((await refusal(planOffboarding(w.otherHr.ctx, { caseId }))).code).toBe('not_found');
    expect((await refusal(addToNeedToKnow(w.otherHr.ctx, { caseId, personId: w.manager.personId }))).code).toBe('not_found');

    await addToNeedToKnow(w.t.ctx, { caseId, personId: w.manager.personId }, { expectedVersion: await version(w, caseId) });
    await plannedAndAssessed(w, caseId);
    const told = await w.t.db.select().from(notification).where(eq(notification.organizationId, w.t.organization.id));
    const about = told.filter(row => row.subjectId === caseId);
    expect(about.map(row => [row.type, row.recipientPersonId])).toEqual([['journeys.offboarding_need_to_know', w.manager.personId]]);
    expect(told.filter(row => row.recipientUserId === 'hr-other' && row.type.startsWith('journeys.'))).toEqual([]);
    expect(JSON.stringify(about[0]!.params)).not.toContain(w.leaver.personId);
    const again = await refusal(addToNeedToKnow(w.t.ctx, { caseId, personId: w.manager.personId }, { expectedVersion: await version(w, caseId) }));
    expect(ruleOf(again)).toBe('already_member');
    const subject = await refusal(addToNeedToKnow(w.t.ctx, { caseId, personId: w.leaver.personId }, { expectedVersion: await version(w, caseId) }));
    expect(ruleOf(subject)).toBe('member_is_subject');
  });

  it('needs huvela.offboarding.undisclosed to open an employer\'s ending', async () => {
    const w = await world();
    const without = await w.t.asUser({ id: 'hr-without' }, { permissions: ['huvela.offboarding.view', 'huvela.offboarding.manage'] });
    await grantFor(w.t, without, { capabilities: HR });
    const refused = await refusal(openOffboarding(without.ctx, { relationshipId: w.leaver.id, modality: 'dismissal' }));
    expect(refused.code).toBe('no_permission');
  });
});

describe('after the Communication', () => {
  it('lists the Holdings of every registered source, and a source that fails as unanswered', async () => {
    const w = await world();
    cleanups.push(registerHoldingsSource({
      kind: 'test.notebook',
      owner: 'test',
      dataClass: 'employment',
      async find(_ctx, input) {
        return [{ kind: 'test.notebook', label: 'Notebook NB-0001', ref: input.relationshipId, command: 'test.recordReturn', proposedAction: 'return', due: input.date }];
      },
    }));
    cleanups.push(registerHoldingsSource({ kind: 'test.broken', owner: 'test', dataClass: 'employment', async find() {
      throw new Error('down');
    } }));
    const caseId = await openDismissal(w);
    const shown = await view(w, caseId);
    expect(shown.holdings).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'test.notebook', label: 'Notebook NB-0001', proposedAction: 'return', due: '2026-11-14' })]));
    expect(shown.holdingsUnanswered).toContain('test.broken');
  });

  it('takes the Work Hand-over from the leaver and the manager once disclosed, from HR alone before', async () => {
    const w = await world();
    const caseId = await decided(w);
    const before = await refusal(saveHandover(w.leaverUser.ctx, { caseId, items: [{ topic: 'Rotas de entrega', state: 'open' }] }));
    expect(before.code).toBe('not_found');
    await recordCommunication(w.t.ctx, { caseId, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'acceptance' }, { expectedVersion: await version(w, caseId) });
    await saveHandover(w.leaverUser.ctx, { caseId, items: [{ topic: 'Rotas de entrega', state: 'open' }, { topic: 'Contatos dos transportadores', state: 'agreed', successorPersonId: w.colleague.personId }] }, { expectedVersion: await version(w, caseId) });
    const held = (await view(w, caseId)).handover;
    expect(held.map(item => [item.topic, item.state, item.successorName])).toEqual([['Rotas de entrega', 'open', null], ['Contatos dos transportadores', 'agreed', expect.stringContaining('Lia')]]);
    await saveHandover(w.managerUser.ctx, { caseId, items: [{ id: held[0]!.id, topic: 'Rotas de entrega', state: 'done' }] }, { expectedVersion: await version(w, caseId) });
    expect((await view(w, caseId)).handover.map(item => [item.topic, item.state])).toEqual([['Rotas de entrega', 'done']]);
    const outsider = await refusal(saveHandover(w.colleagueUser.ctx, { caseId, items: [] }));
    expect(outsider.code).toBe('not_found');
    const topic = await refusal(saveHandover(w.t.ctx, { caseId, items: [{ topic: ' ', state: 'open' }] }));
    expect(ruleOf(topic)).toBe('handover_topic');
    expect(await auditActions(w.t)).toContain('journeys.offboarding.handover_saved');
  });

  it('offers the Exit Conversation after the Communication, and keeps its notes to readers of exit material', async () => {
    const w = await world();
    const early = await decided(w);
    expect(ruleOf(await refusal(offerExitConversation(w.t.ctx, { caseId: early })))).toBe('exit_before_communication');
    await recordCommunication(w.t.ctx, { caseId: early, communicatedAt: TEST_NOW, mode: 'in_person', acknowledgement: 'acceptance' }, { expectedVersion: await version(w, early) });
    const offered = await offerExitConversation(w.t.ctx, { caseId: early, scheduledOn: day('2026-11-18') });
    expect(offered.state).toBe('scheduled');
    expect(ruleOf(await refusal(offerExitConversation(w.t.ctx, { caseId: early })))).toBe('exit_offered');
    const factor = await refusal(recordExitConversation(w.t.ctx, { caseId: early, outcome: 'held', departureFactors: ['salary_too_low'] }, { expectedVersion: offered.version }));
    expect(ruleOf(factor)).toBe('departure_factor');
    await recordExitConversation(w.t.ctx, { caseId: early, outcome: 'held', notes: 'Gostaria de crescer na área comercial.', departureFactors: ['career_growth'] }, { expectedVersion: offered.version });
    expect((await view(w, early)).exitConversation).toMatchObject({ state: 'held', heldOn: '2026-11-14', notes: 'Gostaria de crescer na área comercial.', departureFactors: ['career_growth'], hidden: false });
    w.clock.set(Instant.parse('2026-12-02T12:00:00Z'));
    const unregister = registerProcessingDeclarations(privacyDeclarations.filter(({ module }) => module === 'journeys'));
    try {
      const readRelease = async (on: LocalDate) => (await evaluateBoard(w.t.ctx, { code: 'journeys.insights', on })).tiles.find(tile => tile.key === 'departure_factors');
      const release = await readRelease(day('2026-12-01'));
      expect(release).toMatchObject({ kind: 'released', cells: { cells: expect.arrayContaining([
        { key: 'career_growth', coordinates: { factor: 'career_growth' }, state: 'suppressed', value: null, reason: 'below_minimum' },
      ]) } });
      expect(await readRelease(day('2026-12-02'))).toEqual(release);
      expect(JSON.stringify(release)).not.toContain('Gostaria de crescer');
    }
    finally {
      unregister();
      w.clock.set(TEST_NOW);
    }
    const reader = await w.t.asUser({ id: 'hr-no-exit' }, { permissions: ['huvela.offboarding.view', 'huvela.offboarding.manage'] });
    await grantFor(w.t, reader, { capabilities: ['huvela.offboarding.view', 'huvela.offboarding.manage'] });
    expect((await view(w, early, reader)).exitConversation).toMatchObject({ state: 'held', notes: null, departureFactors: [], hidden: true });
    expect((await refusal(recordExitConversation(reader.ctx, { caseId: early, outcome: 'declined' }))).code).toBe('no_permission');
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.exit_conversation.offered', 'journeys.exit_conversation.held']));
  });

  it('sets a Rehire Note that another holder confirms, and closes the case with its Operational Items left to their owners', async () => {
    const w = await world();
    const caseId = await communicated(w);
    const set = await setRehireNote(w.t.ctx, { caseId, category: 'open_legal_matter', note: 'Reclamação trabalhista em andamento.' });
    expect(set.state).toBe('set');
    const self = await refusal(confirmRehireNote(w.t.ctx, { noteId: set.id }, { expectedVersion: set.version }));
    expect([self.code, ruleOf(self)]).toEqual(['no_access', 'confirmer_is_setter']);
    const confirmed = await confirmRehireNote(w.otherHr.ctx, { noteId: set.id }, { expectedVersion: set.version });
    expect(confirmed.state).toBe('confirmed');
    expect((await view(w, caseId)).rehireNote).toMatchObject({ category: 'open_legal_matter', state: 'confirmed', expiresOn: '2028-11-14' });
    const noRehire = await w.t.asUser({ id: 'hr-no-rehire' }, { permissions: ['huvela.offboarding.view'] });
    await grantFor(w.t, noRehire, { capabilities: ['huvela.offboarding.view'] });
    expect((await view(w, caseId, noRehire)).rehireNote).toBeNull();

    const closed = await closeOffboarding(w.t.ctx, { caseId }, { expectedVersion: await version(w, caseId) });
    expect(closed.state).toBe('closed');
    expect(await eventsOf(w.t, 'journeys.offboarding.closed.v1')).toHaveLength(1);
    expect(ruleOf(await refusal(closeOffboarding(w.t.ctx, { caseId }, { expectedVersion: closed.version })))).toBe('case_not_communicated');
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.rehire_note.set', 'journeys.rehire_note.confirmed', 'journeys.offboarding.closed']));
    expect(await rehireAdvice(w.t.ctx, { personId: w.leaver.personId })).toBe('review_advised');
    expect(await readRehireAdvice(w.t.ctx, { personId: w.leaver.personId })).toEqual({ warning: 'review_advised', expiresOn: '2028-11-14' });
    expect(await readRehireAdvice(noRehire.ctx, { personId: w.leaver.personId })).toBeNull();
    expect(await rehireAdvice(noRehire.ctx, { personId: w.leaver.personId })).toBe('none');
    w.clock.set(Instant.parse('2028-11-14T12:00:00.000Z'));
    expect(await rehireAdvice(w.t.ctx, { personId: w.leaver.personId })).toBe('none');
    await runDue(w.t.ctx);
    expect(await auditActions(w.t)).toContain('journeys.rehire_note.expired');
  });
});

describe('the termination guard', () => {
  it('refuses a termination requested outside an Offboarding Case', async () => {
    const w = await world();
    const chapter = (await chainOf(w.t.ctx, { personId: w.colleague.personId })).chapters.find(item => item.relationshipId === w.colleague.id)!;
    const refused = await refusal(requestTermination(w.t.ctx, { relationshipId: w.colleague.id, lastDay: day('2026-12-31'), reasonCode: 'resignation' }, { expectedVersion: chapter.version }));
    expect([refused.code, ruleOf(refused)]).toEqual(['domain_rule_violated', 'movement_has_findings']);
    const other = await refusal(requestTermination(w.t.ctx, {
      relationshipId: w.colleague.id, lastDay: day('2026-12-31'), reasonCode: 'resignation', origin: { area: 'journeys', ref: 'not-a-case' },
    }, { expectedVersion: chapter.version }));
    expect(ruleOf(other)).toBe('movement_has_findings');
  });
});

describe('Processing Registry', () => {
  it('declares the cases, the Work Hand-over, the Exit Conversations and the Rehire Notes', () => {
    const of = (activity: string) => privacyDeclarations.find(item => item.declaration.activity === activity);
    expect(of('journeys.offboarding_cases')).toMatchObject({ module: 'journeys', declaration: { dataClasses: ['employment'], legalBasis: 'legal_obligation', retention: 'labour.records' } });
    expect(of('journeys.offboarding_cases')!.declaration).not.toHaveProperty('erase');
    expect(of('journeys.work_handover')).toMatchObject({ declaration: { dataClasses: ['employment'], legalBasis: 'legitimate_interest' } });
    expect(of('journeys.exit_conversations')).toMatchObject({ declaration: { dataClasses: ['employment'] } });
    expect(of('journeys.rehire_notes')).toMatchObject({ declaration: { dataClasses: ['disciplinary'] } });
  });
});

/** A resignation case about the matrix's subject (on the fake people port), opened by HR. */
async function arrangeCase(t: TestContext, subject?: { relationshipId: Id }): Promise<Id> {
  await ensureDefaults(t.ctx);
  const relationshipId = subject?.relationshipId ?? (await (async () => {
    const [le] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: day('2024-01-02') }).relationshipId;
  })());
  return (await openOffboarding(t.ctx, { relationshipId, modality: 'resignation', proposedLastDay: day('2026-12-31') })).caseId;
}

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/offboarding/[caseId]',
    route: caseRoute,
    arrange: async t => ({ params: { caseId: await arrangeCase(t) } }),
    population: { capability: 'huvela.offboarding.view', arrange: async (t, subject) => ({ request: { params: { caseId: await arrangeCase(t, subject) } } }) },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/offboarding',
    route: casesRoute,
    arrange: async (t) => {
      await arrangeCase(t);
      return {};
    },
    anotherOrganization: response => expect(response.body).toEqual([]),
    population: {
      capability: 'huvela.offboarding.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeCase(t, subject);
        return { request: {}, markers: [subject.relationshipId] };
      },
    },
  });
});
