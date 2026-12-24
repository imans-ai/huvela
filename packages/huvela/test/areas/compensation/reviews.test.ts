/**
 * Compensation Reviews (ADR 0061, ADR 0062, ADR 0175) through the area's entry point, on the
 * in-memory database with the real people area: a review is set up, launched (its planners get area
 * Grants bound to it), planned on worksheets, calibrated, decided as Decision Packages whose
 * approval authorises each row's Movement, released row by row, and closed. The access cases at the
 * end are data.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import {
  calibrate, cancelReview, closeReview, convertReviewRequest, exportWorksheet, fileReviewRequest, getReview, launchReview, mapJobToGrade, markCommunicated, myWorksheets, previewPopulation,
  propose, proposeOffCycleChange, publishStructureVersion, reassign, rebudget, reconcileReview, registerGoalResults, registerPerformanceSignal, release, resolveStaleRow,
  replaceStaleOutcome, returnSheet, reviewLetters, reviewOutcome, reviewProposalSheet, reviewRequests, reviewRows, saveGrade, saveReview, saveStructure, saveStructureDraft, seedReviewAdjustments, startCalibration, submitOffCycleChange,
  splitBudget, submitPackage, submitSheet, worksheet,
} from '../../../server/areas/compensation';
import type { SaveReviewInput } from '../../../server/areas/compensation';
import { defaults as compensationDefaults } from '../../../server/areas/compensation/defaults';
import { DEFAULT_ELIGIBILITY } from '../../../server/areas/compensation/reviews/domain/eligibility';
import { EMPTY_MATRIX } from '../../../server/areas/compensation/reviews/domain/guidance';
import {
  compensationReview, compensationReviewBudgetUnit, compensationReviewPackageManifest, compensationReviewParticipant, compensationReviewRevision,
} from '../../../server/areas/compensation/reviews/schema';
import { saveJob } from '../../../server/areas/org';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter, withdrawAuthorized } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { accessGrant } from '../../../server/kernel/access/schema';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { type Id, newId } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, fixedClock } from '../../../server/kernel/time';
import { defineQuery, withClock } from '../../../server/kernel/http';
import rowsRoute from '../../../server/api/huvela/ui/compensation/reviews/[id]/rows.get';
import reviewRoute from '../../../server/api/huvela/ui/compensation/reviews/[id].get';
import requestsRoute from '../../../server/api/huvela/ui/compensation/pay-review-requests.get';
import { type TestContext, accessAdministrator, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from '../people/placement';
import type { StructureContent } from '../../../server/areas/compensation/structures/schema';

registerDefaults('access', accessDefaults);
registerDefaults('people', peopleDefaults);
registerDefaults('compensation', compensationDefaults);

const day = (text: string) => LocalDate.parse(text);
const PERIOD = { periodFrom: day('2026-01-01'), periodTo: day('2026-10-31') };
const EFFECTIVE = day('2026-12-01');
const RELEASE_ON = day('2026-11-20');
let names = 0;

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly entity: Id;
  readonly other: Id;
  readonly unitId: Id;
  readonly analyst: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, {
    capabilities: [
      'huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.compensation.view', 'huvela.pay_reviews.manage', 'huvela.pay_reviews.launch',
      'huvela.pay_reviews.release', 'huvela.movements.request',
    ],
  });
  const [entity, other] = await testLegalEntities(t, 2);
  const { unitId } = await placementStructure(t);
  await ensureDefaults(t.ctx);
  const analyst = (await saveJob(t.ctx, { code: 'ANA-REV', title: 'Analista de Revisão', validFrom: OPENED })).id;
  const g1 = (await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10, activeFrom: OPENED })).id;
  await mapJobToGrade(t.ctx, { jobId: analyst, gradeId: g1, validFrom: OPENED });
  const content: StructureContent = { ranges: [{ gradeId: g1, min: '1000.00', midpoint: '1200.00', max: '1400.00', steps: [] }] };
  const structure = await saveStructure(t.ctx, {
    code: 'PT-REV',
    name: 'Revisão',
    currency: 'EUR',
    basis: 'monthly',
    referenceWeeklyHours: '40',
    scope: { legalEntityIds: [entity!], establishmentIds: [], workLocationIds: [], kinds: [] },
  });
  const draft = await saveStructureDraft(t.ctx, { structureId: structure.id, name: 'Tabela', validFrom: day('2025-01-01'), content });
  await publishStructureVersion(t.ctx, { id: draft.id }, { expectedVersion: draft.version });
  return { t, entity: entity!, other: other!, unitId, analyst };
}

async function hire(w: World, input: { amount: string; legalEntityId?: Id; start?: LocalDate }): Promise<Hired> {
  names += 1;
  const { t } = w;
  const legalEntityId = input.legalEntityId ?? w.entity;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Lia Torres ${names}`, givenNames: 'Lia', familyNames: `Torres ${names}`, birthDate: day('1990-03-04') } })).id;
  const facts = await placementFacts(t, legalEntityId, {
    work_setting: { establishmentId: await testEstablishment(t, legalEntityId), arrangement: 'on_site' },
    assignment: { unitId: w.unitId, jobId: w.analyst },
    base_pay: { amount: input.amount, payUnit: 'monthly' },
  });
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: 'employee', start: input.start ?? day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

/** A user linked to a Person, with the Host Permissions a planner holds. */
async function userOf(w: World, key: string, personId: Id, permissions: readonly string[] = ['huvela.pay_reviews.plan']): Promise<TestContext> {
  // The class Permissions every viewer holds (ADR 0061: a class Permission alone exposes nobody).
  const user = await w.t.asUser({ id: key }, { permissions: [...permissions, 'huvela.compensation.read', 'huvela.compensation_planning.read'] as never });
  await linkFor(w.t, user, personId);
  await seen(user);
  return user;
}

/** Gives a user a Grant of a reference profile over the review's Legal Entity. */
async function grantProfile(w: World, user: TestContext, profileKey: string): Promise<void> {
  const admin = await accessAdministrator(w.t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === profileKey)!;
  expect(profile, profileKey).toBeDefined();
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: [w.entity], reason: 'Test' });
}

/** A user linked to a new hire of the other Legal Entity, with a Grant of a reference profile over the review's. */
async function profileHolder(w: World, key: string, profileKey: string): Promise<TestContext> {
  const person = (await hire(w, { amount: '1200.00', legalEntityId: w.other })).personId;
  const user = await w.t.asUser({ id: key }, { permissions: ['huvela.approvals.decide', 'huvela.compensation.view', 'huvela.pay_reviews.manage', 'huvela.pay_reviews.plan', 'huvela.compensation.read', 'huvela.compensation_planning.read'] });
  await linkFor(w.t, user, person);
  await grantProfile(w, user, profileKey);
  return user;
}

async function decide(user: TestContext, w: World, caseId: Id, outcome: 'approved' | 'rejected' | 'returned' = 'approved') {
  const state = await caseState(w.t.ctx, { caseId });
  return decideCase(user.ctx, { caseId, outcome, ...(outcome === 'approved' ? {} : { comment: 'Rever os valores' }) }, { expectedVersion: state!.version });
}

interface Cast {
  readonly director: Hired;
  readonly manager: Hired;
  readonly ana: Hired;
  readonly bruno: Hired;
  readonly carla: Hired;
  readonly rootId: Id;
  readonly childId: Id;
}

async function cast(w: World): Promise<Cast> {
  return {
    director: await hire(w, { amount: '1350.00' }),
    manager: await hire(w, { amount: '1300.00' }),
    ana: await hire(w, { amount: '1000.00' }),
    bruno: await hire(w, { amount: '1100.00' }),
    carla: await hire(w, { amount: '1200.00' }),
    rootId: newId(),
    childId: newId(),
  };
}

function reviewInput(w: World, c: Cast, extra: Partial<SaveReviewInput> = {}): SaveReviewInput {
  return {
    name: 'Mérito 2026',
    ...PERIOD,
    effectiveDate: EFFECTIVE,
    releaseDate: RELEASE_ON,
    legalEntityIds: [w.entity],
    components: ['merit', 'adjustment'],
    eligibility: { ...DEFAULT_ELIGIBILITY, excludes: [{ relationshipId: c.director.id, reason: 'Diretoria revisada pelo conselho' }] },
    matrix: { mode: 'justify', bands: [], positionBreaks: [], cells: [{ band: '*', column: 0, min: '2', target: '3', max: '5' }] },
    signalSource: 'none',
    funding: { method: 'percent_of_eligible_pay', percent: '3', amounts: [] },
    settings: { overBudget: 'require_exception_stage' },
    budgetUnits: [
      { id: c.rootId, parentId: null, name: 'Grupo', unitId: null, plannerPersonId: c.director.personId },
      { id: c.childId, parentId: c.rootId, name: 'Equipe de análise', unitId: w.unitId, plannerPersonId: c.manager.personId },
    ],
    ...extra,
  };
}

interface Launched {
  readonly reviewId: Id;
  readonly managerUser: TestContext;
  readonly directorUser: TestContext;
  readonly rows: Map<Id, { id: Id; version: number }>;
}

async function launched(w: World, c: Cast, extra: Partial<SaveReviewInput> = {}): Promise<Launched> {
  const managerUser = await userOf(w, `manager-${names}`, c.manager.personId);
  const directorUser = await userOf(w, `director-${names}`, c.director.personId, ['huvela.pay_reviews.plan', 'huvela.approvals.decide', 'huvela.compensation.export']);
  const draft = await saveReview(w.t.ctx, reviewInput(w, c, extra));
  await launchReview(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version });
  const rows = new Map((await reviewRows(w.t.ctx, { id: draft.id })).map(row => [row.relationshipId, { id: row.id, version: row.version }]));
  return { reviewId: draft.id, managerUser, directorUser, rows };
}

const rowOf = async (w: World, reviewId: Id, relationshipId: Id) => (await reviewRows(w.t.ctx, { id: reviewId })).find(row => row.relationshipId === relationshipId)!;

describe('setting up and launching a review', () => {
  it('funds from targets and lets the owner re-split one currency with a holdback', async () => {
    const w = await world();
    const c = await cast(w);
    const { reviewId, directorUser, managerUser } = await launched(w, c, { funding: { method: 'sum_of_guideline_targets', percent: null, amounts: [] } });
    const detail = await getReview(w.t.ctx, { id: reviewId });
    const root = detail.budgetUnits.find(unit => unit.id === c.rootId)!.pools[0]!;
    const child = detail.budgetUnits.find(unit => unit.id === c.childId)!.pools[0]!;
    expect(root.meter.authorised).toBe('468.00');
    expect(child.meter.authorised).toBe('1188.00');
    const input = { poolId: root.id, holdback: '100', children: [{ budgetUnitId: c.childId, authorised: '1300', expectedVersion: child.version }], reason: 'Reserve for calibration' };
    await expect(splitBudget(managerUser.ctx, input, { expectedVersion: root.version })).rejects.toMatchObject({ code: 'not_found' });
    await expectAuditEvent(w.t, { action: 'compensation.review.budget_split' }, () => splitBudget(directorUser.ctx, input, { expectedVersion: root.version }));
    const updated = await getReview(w.t.ctx, { id: reviewId });
    expect(updated.budgetUnits.find(unit => unit.id === c.rootId)!.pools[0]).toMatchObject({ holdback: '100.00', meter: { authorised: '256.00' } });
    expect(updated.budgetUnits.find(unit => unit.id === c.childId)!.pools[0]!.meter.authorised).toBe('1300.00');
    await expect(splitBudget(directorUser.ctx, input, { expectedVersion: root.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(exportWorksheet(managerUser.ctx, { reviewId })).rejects.toMatchObject({ code: 'no_permission' });
  });
  it('previews who is in and why, freezes the population, funds one pool per unit and currency and issues bound planner Grants', async () => {
    const w = await world();
    const c = await cast(w);
    await userOf(w, 'manager-setup', c.manager.personId);
    await userOf(w, 'director-setup', c.director.personId);
    const draft = await expectAuditEvent(w.t, { action: 'compensation.review.created', subject: { kind: 'compensation_review' } }, () => saveReview(w.t.ctx, reviewInput(w, c)));
    const preview = await previewPopulation(w.t.ctx, { id: draft.id });
    const byId = new Map(preview.rows.map(row => [row.relationshipId, row]));
    expect(byId.get(c.director.id)).toMatchObject({ eligible: false, reasons: ['excluded'], note: 'Diretoria revisada pelo conselho' });
    expect(byId.get(c.ana.id)).toMatchObject({ eligible: true, budgetUnitId: c.childId, routedUpward: false });
    expect(byId.get(c.manager.id)).toMatchObject({ eligible: true, budgetUnitId: c.rootId, routedUpward: true, plannedByCompensation: false });

    await expect(saveReview(w.t.ctx, { ...reviewInput(w, c), id: draft.id, matrix: { mode: 'reference', bands: [{ code: 'meets', label: 'Atende' }], positionBreaks: [], cells: [] } }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.compensation.reviews.errors.unrated_required' });
    await expect(launchReview(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const launchedReview = await expectAuditEvent(w.t, { action: 'compensation.review.launched' }, () => launchReview(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version }));
    expect(launchedReview.state).toBe('planning');
    await expect(saveReview(w.t.ctx, { ...reviewInput(w, c), id: draft.id }, { expectedVersion: launchedReview.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.review_state' });

    const detail = await getReview(w.t.ctx, { id: draft.id });
    expect(detail.participants).toBe(4);
    const child = detail.budgetUnits.find(unit => unit.id === c.childId)!;
    // 3% of (1000 + 1100 + 1200) × 12.
    expect(child.pools).toEqual([expect.objectContaining({ currency: 'EUR', meter: expect.objectContaining({ authorised: '1188.00', proposed: '0.00' }) })]);
    expect(detail.budgetUnits.find(unit => unit.id === c.rootId)!.rollUp).toEqual([expect.objectContaining({ currency: 'EUR', meter: expect.objectContaining({ authorised: '1656.00' }) })]);

    const grants = await w.t.db.select().from(accessGrant).where(and(eq(accessGrant.organizationId, w.t.organization.id), eq(accessGrant.resourceId, draft.id)));
    expect(grants).toHaveLength(2);
    expect(grants.every(grant => grant.kind === 'temporary' && grant.populationKind === 'compensation.review_assignment' && grant.resourceKind === 'compensation_review')).toBe(true);
  });

  it('refuses a launcher who plans in the review and a planner without a Host User', async () => {
    const w = await world();
    const c = await cast(w);
    const draft = await saveReview(w.t.ctx, reviewInput(w, c));
    await expect(launchReview(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.planner_not_linked' });
    await userOf(w, 'manager-launcher', c.manager.personId);
    const director = await userOf(w, 'director-launcher', c.director.personId, ['huvela.pay_reviews.launch', 'huvela.pay_reviews.manage']);
    await grantFor(w.t, director, { capabilities: ['huvela.pay_reviews.launch', 'huvela.pay_reviews.manage'] });
    await expect(launchReview(director.ctx, { id: draft.id }, { expectedVersion: draft.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.launcher_is_planner' });
  });
});

describe('planning on the worksheet', () => {
  it('exports only the worksheet population and imports exact pay under the proposal version', async () => {
    const w = await world();
    const c = await cast(w);
    const { reviewId, directorUser, managerUser, rows } = await launched(w, c, { eligibility: DEFAULT_ELIGIBILITY });
    await grantFor(w.t, directorUser, { capabilities: ['huvela.compensation.export'], dataClasses: ['compensation', 'compensation_planning'] });
    const ana = rows.get(c.ana.id)!;
    const own = rows.get(c.director.id)!;
    const file = await exportWorksheet(directorUser.ctx, { reviewId });
    expect(file.csv).toContain(`${ana.id},${ana.version},`);
    expect(file.csv).not.toContain(own.id);
    const plan = defineQuery('compensation.testPlan', (ctx, values: Record<string, string | number>) => reviewProposalSheet.plan(ctx, [{ line: 2, fileName: file.fileName, values }], {
      runId: reviewId, mode: 'changes', cutoverDate: PERIOD.periodTo, origin: { importRunId: reviewId }, fromRun: () => null,
    }));
    const [hidden] = await plan(directorUser.ctx, { proposal_id: own.id, expected_version: own.version, absolute_amount: '1399.93' });
    expect(hidden).toMatchObject({ issues: [{ code: 'huvela.compensation.reviews.errors.proposal_unavailable' }] });
    const edit = { proposal_id: ana.id, expected_version: ana.version, absolute_amount: '1033.21' };
    const [update] = await plan(managerUser.ctx, edit);
    if (!update || !('step' in update)) throw new Error('Expected an import update');
    await update.step.command(managerUser.ctx, update.step.input as never, update.step.options);
    expect(await rowOf(w, reviewId, c.ana.id)).toMatchObject({ newAmount: '1033.21', consumption: '398.52' });
    expect(await plan(managerUser.ctx, edit)).toMatchObject([{ issues: [{ code: 'huvela.compensation.reviews.errors.proposal_version' }] }]);
  });
  it('lets a planner propose their rows only, guided by the matrix, never their own; the planner above revises and submits upward', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const sheet = await worksheet(l.managerUser.ctx, { reviewId: l.reviewId });
    expect(sheet.rows.map(row => row.relationshipId).sort()).toEqual([c.ana.id, c.bruno.id, c.carla.id].sort());
    expect(sheet.goals).toEqual({ status: 'supported', byRelationship: Object.fromEntries(sheet.rows.map(({ relationshipId }) => [relationshipId, []])) });
    expect((await myWorksheets(l.managerUser.ctx, {})).map(item => item.id)).toEqual([l.reviewId]);

    const ana = l.rows.get(c.ana.id)!;
    const proposed = await expectAuditEvent(w.t, { action: 'compensation.review.proposed', subject: { kind: 'compensation_review_participant' } }, () =>
      propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '3' } }, { expectedVersion: ana.version }));
    expect(proposed).toMatchObject({ newAmount: '1030.00', revision: 1, flags: [], consumption: '360.00', guidance: { row: '*', column: 0, cell: { target: '3' }, proratedTarget: '3.00' } });
    await expect(propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '3.5' } }, { expectedVersion: ana.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '8' } }, { expectedVersion: proposed.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.compensation.reviews.errors.justification_outside_guideline' });
    await expect(propose(l.managerUser.ctx, { participantId: ana.id, components: { promotion: '8' } }, { expectedVersion: proposed.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.component_not_in_review' });
    const outside = await propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '8' }, justification: 'Assumiu a coordenação do turno da noite.' }, { expectedVersion: proposed.version });
    expect(outside).toMatchObject({ newAmount: '1080.00', revision: 2, flags: ['outside_guideline'] });
    const revisions = await w.t.db.select().from(compensationReviewRevision).where(eq(compensationReviewRevision.participantId, ana.id));
    expect(revisions.map(item => [item.number, item.role, item.newAmount])).toEqual([[1, 'planner', '1030.00'], [2, 'planner', '1080.00']]);
    await expectImmutable(w.t, compensationReviewRevision);

    // Nobody plans their own row: the manager's is the director's.
    const own = l.rows.get(c.manager.id)!;
    await expect(propose(l.managerUser.ctx, { participantId: own.id, components: { merit: '3' } }, { expectedVersion: own.version })).rejects.toMatchObject({ code: 'no_access' });
    const byDirector = await propose(l.directorUser.ctx, { participantId: own.id, components: { merit: '3' } }, { expectedVersion: own.version });
    expect(byDirector.newAmount).toBe('1339.00');

    const childSheet = sheet.budgetUnits.find(unit => unit.id === c.childId)!.sheet!;
    const submitted = await submitSheet(l.managerUser.ctx, { sheetId: childSheet.id }, { expectedVersion: childSheet.version });
    expect(submitted.state).toBe('submitted');
    await expect(propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '4' }, justification: 'x' }, { expectedVersion: outside.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.sheet_not_open' });
    const returned = await returnSheet(l.directorUser.ctx, { sheetId: childSheet.id, note: 'Rever a proposta da Ana.' }, { expectedVersion: submitted.version });
    expect(returned.state).toBe('returned');
    const again = await submitSheet(l.managerUser.ctx, { sheetId: childSheet.id }, { expectedVersion: returned.version });
    const directorSheet = (await worksheet(l.directorUser.ctx, { reviewId: l.reviewId })).budgetUnits.find(unit => unit.id === c.rootId)!.sheet!;
    await submitSheet(l.directorUser.ctx, { sheetId: directorSheet.id }, { expectedVersion: directorSheet.version });
    const after = await getReview(w.t.ctx, { id: l.reviewId });
    expect(after.budgetUnits.find(unit => unit.id === c.childId)!.sheet).toMatchObject({ state: 'accepted', version: again.version + 1 });
    expect(after.budgetUnits.find(unit => unit.id === c.childId)!.pools[0]!.meter).toMatchObject({ proposed: '960.00', over: false });
  });

  it('serves a planner\'s Grant only on its own review, and never the subject\'s own proposal', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const ana = l.rows.get(c.ana.id)!;
    await propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '3' } }, { expectedVersion: ana.version });
    // A second review in which Ana is the director's and the manager plans a unit of nobody: the Grant of the first never reaches her row there.
    const second = await saveReview(w.t.ctx, {
      ...reviewInput(w, c, { name: 'Promoções 2026', components: ['promotion'] }),
      eligibility: { ...DEFAULT_ELIGIBILITY, excludes: [{ relationshipId: c.director.id, reason: 'Diretoria' }, { relationshipId: c.bruno.id, reason: 'Fora do ajuste' }, { relationshipId: c.carla.id, reason: 'Fora do ajuste' }] },
      budgetUnits: [
        { id: newId(), parentId: null, name: 'Grupo', unitId: null, plannerPersonId: c.director.personId },
        { id: newId(), parentId: null, name: 'Projeto especial', unitId: null, plannerPersonId: c.manager.personId },
      ],
    });
    await expect(launchReview(w.t.ctx, { id: second.id }, { expectedVersion: second.version })).resolves.toMatchObject({ state: 'planning' });
    // A relationship is in one open review per component.
    const overlapping = await saveReview(w.t.ctx, { ...reviewInput(w, c, { name: 'Mérito extra', components: ['merit'] }), budgetUnits: [{ id: newId(), parentId: null, name: 'Grupo', unitId: null, plannerPersonId: c.director.personId }] });
    await expect(launchReview(w.t.ctx, { id: overlapping.id }, { expectedVersion: overlapping.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.in_another_review' });
    expect((await worksheet(l.managerUser.ctx, { reviewId: second.id })).rows).toEqual([]);
    expect((await worksheet(l.directorUser.ctx, { reviewId: second.id })).rows.map(row => row.relationshipId).sort()).toEqual([c.ana.id, c.manager.id].sort());
    expect((await worksheet(l.managerUser.ctx, { reviewId: l.reviewId })).rows.length).toBe(3);

    // Without a Grant, the self rule reads nothing of a review; with a Grant over everyone, her own proposal stays hidden from her.
    const anaUser = await userOf(w, 'ana-self', c.ana.personId, ['huvela.pay_reviews.manage']);
    await expect(reviewRows(anaUser.ctx, { id: l.reviewId })).rejects.toMatchObject({ code: 'not_found' });
    await grantFor(w.t, anaUser, { capabilities: ['huvela.pay_reviews.manage'] });
    const seenByAna = (await reviewRows(anaUser.ctx, { id: l.reviewId })).find(row => row.relationshipId === c.ana.id)!;
    expect(seenByAna).not.toHaveProperty('newAmount');
    expect(seenByAna).not.toHaveProperty('components');
    expect(seenByAna.hidden).toEqual(expect.arrayContaining(['newAmount', 'components', 'justification']));
    const seenOfBruno = (await reviewRows(anaUser.ctx, { id: l.reviewId })).find(row => row.relationshipId === c.bruno.id)!;
    expect(seenOfBruno).toHaveProperty('baseline');
  });

  it('reads released performance results and goal results through their ports, recording each Result Use', async () => {
    const w = await world();
    const c = await cast(w);
    const used: Id[] = [];
    const resultVersionId = newId();
    const undoSignal = registerPerformanceSignal({
      releasedResults: async (_ctx, input) => new Map(input.relationshipIds.map(id => [id, id === c.ana.id ? { band: { code: 'exceeds', rank: 1, label: 'Supera' }, scaleVersion: 'v1', resultVersionId, releasedAt: '2026-11-01T12:00:00Z', contested: true } : null])),
      recordUse: async (_ctx, input) => {
        used.push(input.resultVersionId);
      },
    });
    const undoGoals = registerGoalResults({
      goalResults: async (_ctx, input) => new Map(input.relationshipIds.map(id => [id, [{ ref: `goal:${id}`, attainment: id === c.ana.id ? 0.9 : null, final: id === c.ana.id }]])),
    });
    try {
      const matrix = {
        mode: 'reference' as const,
        bands: [{ code: 'exceeds', label: 'Supera' }, { code: 'unrated', label: 'Sem avaliação' }],
        positionBreaks: [],
        cells: [{ band: 'exceeds', column: 0, min: '4', target: '6', max: '8' }, { band: 'unrated', column: 0, min: '0', target: '2', max: '3' }],
      };
      const l = await launched(w, c, { signalSource: 'performance', matrix });
      const ana = l.rows.get(c.ana.id)!;
      const bruno = l.rows.get(c.bruno.id)!;
      const withSignal = await propose(l.managerUser.ctx, { participantId: ana.id, components: { merit: '6' } }, { expectedVersion: ana.version });
      expect(withSignal.guidance).toMatchObject({ row: 'exceeds', cell: { target: '6' }, signal: { band: 'exceeds', source: 'performance', contested: true } });
      expect(withSignal.flags).toEqual(['signal_contested']);
      expect(used).toEqual([resultVersionId]);
      const unrated = await propose(l.managerUser.ctx, { participantId: bruno.id, components: { merit: '2' } }, { expectedVersion: bruno.version });
      expect(unrated.guidance).toMatchObject({ row: 'unrated', signal: { band: null } });
      const sheet = await worksheet(l.managerUser.ctx, { reviewId: l.reviewId });
      expect(sheet.goals).toMatchObject({ status: 'supported', byRelationship: { [c.ana.id]: [{ attainment: 0.9, final: true }], [c.bruno.id]: [{ attainment: null, final: false }] } });
    }
    finally {
      undoSignal();
      undoGoals();
    }
  });
});

/** Plans Ana, Bruno and Carla, submits both sheets and starts calibration. */
async function planned(w: World, c: Cast, l: Launched) {
  for (const [relationshipId, merit] of [[c.ana.id, '3'], [c.bruno.id, '4'], [c.carla.id, '2']] as const) {
    const row = l.rows.get(relationshipId)!;
    await propose(l.managerUser.ctx, { participantId: row.id, components: { merit } }, { expectedVersion: row.version });
  }
  const sheet = await worksheet(l.directorUser.ctx, { reviewId: l.reviewId });
  const child = sheet.budgetUnits.find(unit => unit.id === c.childId)!.sheet!;
  await submitSheet(l.managerUser.ctx, { sheetId: child.id }, { expectedVersion: child.version });
  const root = sheet.budgetUnits.find(unit => unit.id === c.rootId)!.sheet!;
  await submitSheet(l.directorUser.ctx, { sheetId: root.id }, { expectedVersion: root.version });
  const review = await getReview(w.t.ctx, { id: l.reviewId });
  await startCalibration(w.t.ctx, { id: l.reviewId }, { expectedVersion: review.version });
}

describe('calibration, Decision Packages and landing', () => {
  it('seeds a protected-blind adjustment through the ordinary calibration revision', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c, { components: ['merit', 'adjustment'] });
    await planned(w, c, l);
    const row = await rowOf(w, l.reviewId, c.carla.id);
    const input = { reviewId: l.reviewId, adjustments: [{ participantId: row.id, relationshipId: c.carla.id, version: row.version, percent: '1' }] };
    const saved = await expectAuditEvent(w.t, { action: 'compensation.review.calibrated' }, () => seedReviewAdjustments(w.t.ctx, input));
    expect(saved[0]).toMatchObject({ participantId: row.id, flags: expect.arrayContaining(['review_requested']) });
    await expect(seedReviewAdjustments(w.t.ctx, input)).rejects.toMatchObject({ code: 'version_conflict' });
  });
  it('approves a package into Authorized Movements, lands each once at release, flags a stale row and keeps it, and closes', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const specialist = await profileHolder(w, 'specialist', 'compensation.compensation_specialist');
    await planned(w, c, l);
    await expect(propose(l.managerUser.ctx, { participantId: l.rows.get(c.ana.id)!.id, components: { merit: '5' } })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.review_state' });
    const carla = await rowOf(w, l.reviewId, c.carla.id);
    const calibrated = await expectAuditEvent(w.t, { action: 'compensation.review.calibrated' }, () =>
      calibrate(w.t.ctx, { participantId: carla.id, components: { merit: '2' }, reviewRequested: true }, { expectedVersion: carla.version }));
    expect(calibrated).toMatchObject({ newAmount: '1224.00', flags: ['review_requested'] });

    const submitted = await expectAuditEvent(w.t, { action: 'compensation.review.package_submitted', subject: { kind: 'compensation_review_package' } }, () =>
      submitPackage(w.t.ctx, { reviewId: l.reviewId, legalEntityId: w.entity }));
    expect(submitted.packages).toHaveLength(1);
    expect(submitted.packages[0]).toMatchObject({ part: 1, revision: 1, rows: 3 });
    expect((await getReview(w.t.ctx, { id: l.reviewId })).packages[0]!.facts).toMatchObject({ budget_exceeded: false, exception_count: 0, max_increase_percent: 4, promotion_count: 0, exception: false });
    const [manifest] = await w.t.db.select().from(compensationReviewPackageManifest).where(eq(compensationReviewPackageManifest.packageId, submitted.packages[0]!.packageId));
    expect(manifest!.rows).toHaveLength(3);
    await expectImmutable(w.t, compensationReviewPackageManifest);
    await decide(specialist, w, submitted.packages[0]!.approvalCaseId!);

    const rows = await reviewRows(w.t.ctx, { id: l.reviewId });
    const ready = rows.filter(row => row.landing === 'ready');
    expect(ready.map(row => row.relationshipId).sort()).toEqual([c.ana.id, c.bruno.id, c.carla.id].sort());
    expect(rows.find(row => row.relationshipId === c.manager.id)).toMatchObject({ landing: 'unchanged' });
    const movements = await w.t.db.select().from(peopleMovement).where(eq(peopleMovement.organizationId, w.t.organization.id));
    expect(movements.filter(item => item.state === 'authorized').map(item => item.relationshipId).sort()).toEqual([c.ana.id, c.bruno.id, c.carla.id].sort());
    expect((await getReview(w.t.ctx, { id: l.reviewId })).state).toBe('approved');
    expect((await reviewLetters(w.t.ctx, { id: l.reviewId })).map(letter => letter.deliveredAt)).toEqual([null, null, null]);
    expect(await reviewOutcome(w.t.ctx, { relationshipId: c.ana.id, reviewId: l.reviewId })).toEqual({ status: 'not_released', landing: 'ready' });

    // Bruno's pay changes off the cycle before the release: his row goes stale and is kept.
    const change = await proposeOffCycleChange(w.t.ctx, { relationshipId: c.bruno.id, effectiveDate: day('2026-11-16'), basePay: { amount: '1120.00', payUnit: 'monthly' }, justification: 'Ajuste de mercado antes do ciclo.' });
    const sent = await submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: change.version });
    await decide(specialist, w, sent.approvalCaseId!);

    const ana = ready.find(row => row.relationshipId === c.ana.id)!;
    const bruno = ready.find(row => row.relationshipId === c.bruno.id)!;
    await expect(release(w.t.ctx, { rowIds: [ana.id] })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.release_not_due' });
    const atRelease = withClock(w.t.ctx, fixedClock(Instant.parse('2026-11-20T12:00:00Z')));
    const released = await expectAuditEvent(w.t, { action: 'compensation.review.released' }, () => release(atRelease, { rowIds: [ana.id, bruno.id] }));
    expect(released).toEqual([{ participantId: ana.id, landing: 'landed' }, { participantId: bruno.id, landing: 'stale' }]);
    expect(await release(w.t.ctx, { rowIds: [ana.id] })).toEqual([{ participantId: ana.id, landing: 'landed' }]);
    const anaMovements = (await w.t.db.select().from(peopleMovement).where(eq(peopleMovement.relationshipId, c.ana.id))).filter(item => item.state === 'applied' && item.type === 'pay_change');
    expect(anaMovements).toHaveLength(1);
    expect(await reviewOutcome(w.t.ctx, { relationshipId: c.ana.id, reviewId: l.reviewId })).toMatchObject({ status: 'landed', newAmount: '1030.00', effectiveDate: EFFECTIVE });

    const stale = await rowOf(w, l.reviewId, c.bruno.id);
    const kept = await expectAuditEvent(w.t, { action: 'compensation.review.stale_kept' }, () =>
      resolveStaleRow(w.t.ctx, { participantId: bruno.id, resolution: 'keep', reason: 'Mantém o valor aprovado.' }, { expectedVersion: stale.version }));
    expect(kept).toEqual({ participantId: bruno.id, landing: 'landed' });
    expect(await reviewOutcome(w.t.ctx, { relationshipId: c.bruno.id, reviewId: l.reviewId })).toMatchObject({ status: 'landed', newAmount: '1144.00' });

    const review = await getReview(w.t.ctx, { id: l.reviewId });
    await expect(closeReview(w.t.ctx, { id: l.reviewId }, { expectedVersion: review.version })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.rows_not_settled' });
    const carlaRow = await rowOf(w, l.reviewId, c.carla.id);
    expect(await markCommunicated(l.managerUser.ctx, { participantIds: [carlaRow.id] })).toEqual([{ participantId: carlaRow.id, landing: 'landed' }]);
    const letters = await reviewLetters(w.t.ctx, { id: l.reviewId });
    expect(letters.every(letter => letter.deliveredAt !== null && letter.documentId !== null)).toBe(true);
    expect(letters[0]!.html).toContain('Carta de remuneração');

    const closed = await expectAuditEvent(w.t, { action: 'compensation.review.closed' }, () => closeReview(atRelease, { id: l.reviewId }, { expectedVersion: review.version }));
    expect(closed.state).toBe('closed');
    const grants = await w.t.db.select().from(accessGrant).where(and(eq(accessGrant.organizationId, w.t.organization.id), eq(accessGrant.resourceId, l.reviewId)));
    expect(grants.every(grant => grant.endedAt !== null)).toBe(true);
    await expect(worksheet(withClock(l.managerUser.ctx, fixedClock(Instant.parse('2026-11-20T12:00:00Z'))), { reviewId: l.reviewId }).then(view => view.rows)).resolves.toEqual([]);
  });

  it('requires a separate one-row approval before releasing a changed stale outcome', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const specialist = await profileHolder(w, 'specialist-replacement', 'compensation.compensation_specialist');
    await planned(w, c, l);
    const first = await submitPackage(w.t.ctx, { reviewId: l.reviewId, legalEntityId: w.entity });
    await decide(specialist, w, first.packages[0]!.approvalCaseId!);
    const change = await proposeOffCycleChange(w.t.ctx, { relationshipId: c.bruno.id, effectiveDate: day('2026-11-16'), basePay: { amount: '1120.00', payUnit: 'monthly' }, justification: 'Ajuste antes do ciclo.' });
    const sent = await submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: change.version });
    await decide(specialist, w, sent.approvalCaseId!);
    const before = await rowOf(w, l.reviewId, c.bruno.id);
    await markCommunicated(l.managerUser.ctx, { participantIds: [before.id] });
    const stale = await rowOf(w, l.reviewId, c.bruno.id);
    expect(stale.landing).toBe('stale');
    const replacement = await replaceStaleOutcome(w.t.ctx, { participantId: stale.id, components: {}, absoluteAmount: '1160.25', reason: 'Revisão do reajuste.' }, { expectedVersion: stale.version });
    expect(replacement.packages).toMatchObject([{ part: 3, rows: 1 }]);
    expect(await reviewOutcome(w.t.ctx, { relationshipId: c.bruno.id, reviewId: l.reviewId })).toEqual({ status: 'not_released', landing: 'pending' });
    await decide(specialist, w, replacement.packages[0]!.approvalCaseId!);
    expect(await markCommunicated(l.managerUser.ctx, { participantIds: [stale.id] })).toEqual([{ participantId: stale.id, landing: 'landed' }]);
    expect(await reviewOutcome(w.t.ctx, { relationshipId: c.bruno.id, reviewId: l.reviewId })).toMatchObject({ status: 'landed', newAmount: '1160.25' });
  });

  it('splits the rows of a decider into a package of their own, and a withdrawn row leaves the others', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c, { eligibility: { ...DEFAULT_ELIGIBILITY } });
    // The director holds the specialist profile: their row may not be in the package they decide.
    await grantProfile(w, l.directorUser, 'compensation.compensation_specialist');
    const specialist = await profileHolder(w, 'specialist-2', 'compensation.compensation_specialist');
    await planned(w, c, l);
    const directorRow = await rowOf(w, l.reviewId, c.director.id);
    await calibrate(w.t.ctx, { participantId: directorRow.id, components: { merit: '3' } }, { expectedVersion: directorRow.version });
    const submitted = await submitPackage(w.t.ctx, { reviewId: l.reviewId, legalEntityId: w.entity });
    expect(submitted.packages.map(item => [item.part, item.rows])).toEqual([[1, 3], [2, 1]]);
    for (const item of submitted.packages) await decide(specialist, w, item.approvalCaseId!);
    const rows = await reviewRows(w.t.ctx, { id: l.reviewId });
    expect(rows.filter(row => row.landing === 'ready')).toHaveLength(4);
    const carla = rows.find(row => row.relationshipId === c.carla.id)!;
    const [movement] = await w.t.db.select().from(peopleMovement).where(eq(peopleMovement.id, carla.movementId!));
    await withdrawAuthorized(w.t.ctx, { movementId: carla.movementId!, reason: 'Desligamento em andamento' }, { expectedVersion: movement!.version });
    const others = rows.filter(row => row.relationshipId !== c.carla.id && row.landing === 'ready').map(row => row.id);
    const released = await release(withClock(w.t.ctx, fixedClock(Instant.parse('2026-11-20T12:00:00Z'))), { rowIds: others });
    expect(released.every(item => item.landing === 'landed')).toBe(true);
  });

  it('a rejected package sends the review back to calibration, and a cancelled review ends its Grants', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const specialist = await profileHolder(w, 'specialist-3', 'compensation.compensation_specialist');
    await planned(w, c, l);
    const submitted = await submitPackage(w.t.ctx, { reviewId: l.reviewId, legalEntityId: w.entity });
    await decide(specialist, w, submitted.packages[0]!.approvalCaseId!, 'rejected');
    const review = await getReview(w.t.ctx, { id: l.reviewId });
    expect(review.state).toBe('calibration');
    expect(review.packages[0]).toMatchObject({ state: 'rejected' });
    const pool = review.budgetUnits.find(unit => unit.id === c.childId)!.pools[0]!;
    await expectAuditEvent(w.t, { action: 'compensation.review.rebudgeted' }, () => rebudget(w.t.ctx, { poolId: pool.id, authorised: '2000.00', reason: 'Verba adicional aprovada.' }, { expectedVersion: pool.version }));
    const cancelled = await cancelReview(w.t.ctx, { id: l.reviewId, reason: 'Ciclo adiado.' }, { expectedVersion: review.version });
    expect(cancelled.state).toBe('cancelled');
    const grants = await w.t.db.select().from(accessGrant).where(and(eq(accessGrant.organizationId, w.t.organization.id), eq(accessGrant.resourceId, l.reviewId)));
    expect(grants.every(grant => grant.endedAt !== null)).toBe(true);
  });

  it('reassigns a budget unit to another planner and reconciles a hire after launch', async () => {
    const w = await world();
    const c = await cast(w);
    const l = await launched(w, c);
    const newcomer = await hire(w, { amount: '1050.00', start: day('2026-11-02') });
    const review = await getReview(w.t.ctx, { id: l.reviewId });
    const reassigned = await expectAuditEvent(w.t, { action: 'compensation.review.planner_reassigned' }, () =>
      reassign(w.t.ctx, { reviewId: l.reviewId, budgetUnitId: c.childId, plannerPersonId: c.director.personId, reason: 'A gestora saiu de licença.' }, { expectedVersion: review.version }));
    const sheet = await worksheet(l.directorUser.ctx, { reviewId: l.reviewId });
    expect(sheet.ownUnitIds.sort()).toEqual([c.childId, c.rootId].sort());
    await expect(worksheet(l.managerUser.ctx, { reviewId: l.reviewId })).rejects.toMatchObject({ code: 'not_found' });
    const added = await reconcileReview(w.t.ctx, { id: l.reviewId });
    expect(added.added).toBe(1);
    const items = (await getReview(w.t.ctx, { id: l.reviewId })).items;
    expect(items).toEqual([expect.objectContaining({ relationshipId: newcomer.id, kind: 'new_hire', state: 'open' })]);
    expect(reassigned.state).toBe('planning');
  });
});

describe('Pay-review Requests', () => {
  it('lets a manager ask for a review with no amount, and a compensation holder converts it into an off-cycle draft', async () => {
    const w = await world();
    const c = await cast(w);
    const filed = await expectAuditEvent(w.t, { action: 'compensation.pay_review_request.filed' }, () =>
      fileReviewRequest(w.t.ctx, { relationshipId: c.ana.id, reasonCode: 'retention', justification: 'Recebeu proposta de outra empresa.', desiredDate: day('2026-12-01') }));
    const [listed] = await reviewRequests(w.t.ctx, { states: ['requested'] });
    expect(listed).toMatchObject({ id: filed.id, state: 'requested', reasonCode: 'retention' });
    const converted = await convertReviewRequest(w.t.ctx, { requestId: filed.id, decision: 'convert', effectiveDate: day('2026-12-01'), basePay: { amount: '1100.00', payUnit: 'monthly' }, justification: 'Retenção.' }, { expectedVersion: listed!.version });
    expect(converted).toMatchObject({ state: 'converted', offCycleChangeId: expect.any(String) });
    await expect(convertReviewRequest(w.t.ctx, { requestId: filed.id, decision: 'decline', note: 'x' }, { expectedVersion: listed!.version + 1 })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.reviews.errors.request_decided' });
  });
});

/** A planning review with one row about the subject, written as fixtures (the rows' read is what the cases test). */
async function fixtureReview(t: TestContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }): Promise<Id> {
  const reviewId = newId();
  const unitId = newId();
  const organizationId = t.organization.id;
  await t.db.insert(compensationReview).values({
    id: reviewId,
    organizationId,
    name: 'Mérito 2026',
    ...PERIOD,
    effectiveDate: EFFECTIVE,
    releaseDate: RELEASE_ON,
    legalEntityIds: [subject.legalEntityId],
    components: ['merit'],
    eligibility: DEFAULT_ELIGIBILITY,
    matrix: EMPTY_MATRIX,
    funding: { method: 'percent_of_eligible_pay', percent: '3', amounts: [] },
    settings: { overBudget: 'warn', noChangeMessage: false },
    state: 'planning',
  });
  await t.db.insert(compensationReviewBudgetUnit).values({ id: unitId, organizationId, reviewId, name: 'Grupo', plannerPersonId: newId() });
  await t.db.insert(compensationReviewParticipant).values({
    organizationId,
    reviewId,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    budgetUnitId: unitId,
    currency: 'EUR',
    baseline: { amount: '1000.00', currency: 'EUR', payUnit: 'monthly', referencePay: '1000.00', rangePosition: null, gradeCode: null, jobId: null, unitId: null, unavailable: null },
    proration: '1.0000',
    components: { merit: '3' },
    newAmount: '1030.00',
    justification: 'Bom desempenho no ano.',
    flags: [],
    consumption: '360.00',
  });
  return reviewId;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/reviews/[id]/rows',
  route: rowsRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Participante', legalEntityId: entity!, start: day('2024-01-02') });
    return { params: { id: await fixtureReview(t, { personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId: entity! }) } };
  },
  population: {
    capability: 'huvela.pay_reviews.manage',
    arrange: async (t, subject) => ({ request: { params: { id: await fixtureReview(t, subject) } } }),
  },
  dataClasses: {
    capability: 'huvela.pay_reviews.manage',
    classes: ['compensation_planning'],
    fields: ['components', 'newAmount', 'justification', 'flags', 'consumption'],
    arrange: async (t, subject) => ({ request: { params: { id: await fixtureReview(t, subject) } } }),
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/reviews/[id]',
  route: reviewRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Participante', legalEntityId: entity!, start: day('2024-01-02') });
    return { params: { id: await fixtureReview(t, { personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId: entity! }) } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/pay-review-requests',
  route: requestsRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});
