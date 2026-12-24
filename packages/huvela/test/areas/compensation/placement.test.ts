/**
 * Pay placement and pay review in the `compensation` area's `structures` group, through its entry
 * point: the fact group `pay_placement` carried by a Movement, the review of every pay proposal
 * against the range (warnings only, on Movements and on the rows of a Collective Adjustment), the
 * Off-cycle Pay Change and its own route applied as an Authorized Movement, the worklists, and the
 * access cases of the routes.
 */
import { describe, expect, it, vi } from 'vitest';
import { checkMetricFixtures, evaluate } from '../../../server/kernel/analytics';
import {
  belowMinimum, mapJobToGrade, offCycleChange, offCycleChanges, outsideRange, positionInRange, proposeOffCycleChange, publishStructureVersion, rangeFor,
  reviewPayProposal, saveGrade, saveStructure, saveStructureDraft, submitOffCycleChange, withdrawOffCycleChange,
  type StructureContent,
} from '../../../server/areas/compensation';
import { defaults as compensationDefaults } from '../../../server/areas/compensation/defaults';
import { saveJob } from '../../../server/areas/org';
import { adjustmentRowReviewers, basePay } from '../../../server/areas/pay';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter, proposeMovement } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import type { Id } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import payReviewRoute from '../../../server/api/huvela/ui/compensation/pay-review.post';
import changesRoute from '../../../server/api/huvela/ui/compensation/pay-changes.get';
import changeRoute from '../../../server/api/huvela/ui/compensation/pay-changes/[id].get';
import belowMinimumRoute from '../../../server/api/huvela/ui/compensation/worklists/below-minimum.get';
import outsideRangeRoute from '../../../server/api/huvela/ui/compensation/worklists/outside-range.get';
import { type TestContext, accessAdministrator, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from '../people/placement';

registerDefaults('access', accessDefaults);
registerDefaults('people', peopleDefaults);
registerDefaults('compensation', compensationDefaults);

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const NEXT_MONTH = day('2026-12-01');
let names = 0;

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface World {
  readonly t: TestContext;
  readonly entity: Id;
  readonly other: Id;
  /** A Job mapped to G1 (an envelope range) and one mapped to G2 (a Step table, exact). */
  readonly analyst: Id;
  readonly operator: Id;
  readonly g1: Id;
  readonly g2: Id;
}

const G1 = { min: '1000.00', midpoint: '1200.00', max: '1400.00' };
const G2_STEPS = ['2000.00', '2200.00', '2400.00'];

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.compensation.view', 'huvela.pay_reviews.manage', 'huvela.insights.view'] });
  const [entity, other] = await testLegalEntities(t, 2);
  await placementStructure(t);
  const analyst = (await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', validFrom: OPENED })).id;
  const operator = (await saveJob(t.ctx, { code: 'OPE-PRO', title: 'Operador de Produção', validFrom: OPENED })).id;
  const g1 = (await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10, activeFrom: OPENED })).id;
  const g2 = (await saveGrade(t.ctx, { code: 'G2', name: 'Grau 2', sort: 20, activeFrom: OPENED })).id;
  await mapJobToGrade(t.ctx, { jobId: analyst, gradeId: g1, validFrom: OPENED });
  await mapJobToGrade(t.ctx, { jobId: operator, gradeId: g2, validFrom: OPENED });
  const content: StructureContent = {
    ranges: [
      { gradeId: g1, ...G1, steps: [] },
      { gradeId: g2, min: G2_STEPS[0]!, midpoint: G2_STEPS[1]!, max: G2_STEPS[2]!, steps: G2_STEPS.map((value, index) => ({ code: `S${index + 1}`, value })) },
    ],
  };
  const structure = await saveStructure(t.ctx, {
    code: 'PT-GERAL',
    name: 'Geral',
    currency: 'EUR',
    basis: 'monthly',
    referenceWeeklyHours: '40',
    stepEnforcement: 'exact',
    scope: { legalEntityIds: [entity!], establishmentIds: [], workLocationIds: [], kinds: [] },
  });
  const draft = await saveStructureDraft(t.ctx, { structureId: structure.id, name: 'Tabela', validFrom: day('2025-01-01'), content });
  await publishStructureVersion(t.ctx, { id: draft.id }, { expectedVersion: draft.version });
  return { t, entity: entity!, other: other!, analyst, operator, g1, g2 };
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

/** A full-time (40 hours) employee on a monthly base pay. */
async function hire(w: World, input: { jobId: Id; amount: string; legalEntityId?: Id }): Promise<Hired> {
  names += 1;
  const { t } = w;
  const legalEntityId = input.legalEntityId ?? w.entity;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Rui Paiva ${names}`, givenNames: 'Rui', familyNames: `Paiva ${names}`, birthDate: day('1988-05-06') } })).id;
  const unitId = (await placementStructure(t)).unitId;
  const facts = await placementFacts(t, legalEntityId, {
    work_setting: { establishmentId: await testEstablishment(t, legalEntityId), arrangement: 'on_site' },
    assignment: { unitId, jobId: input.jobId },
    base_pay: { amount: input.amount, payUnit: 'monthly' },
  });
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

/** A user linked to a Person of the Organization, with a Grant of a reference profile over one Legal Entity. */
async function approver(w: World, key: string, profileKey: string): Promise<TestContext> {
  const own = await hire(w, { jobId: w.analyst, amount: '1200.00', legalEntityId: w.other });
  const user = await w.t.asUser({ id: `approver-${key}` }, { permissions: ['huvela.approvals.decide', 'huvela.compensation.view', 'huvela.pay_reviews.manage'] });
  await linkFor(w.t, user, own.personId);
  const admin = await accessAdministrator(w.t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === profileKey)!;
  expect(profile, profileKey).toBeDefined();
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: [w.entity], reason: 'Test' });
  return user;
}

async function decide(user: TestContext, w: World, caseId: Id, outcome: 'approved' | 'rejected' | 'returned' = 'approved') {
  const state = await caseState(w.t.ctx, { caseId });
  return decideCase(user.ctx, { caseId, outcome, ...(outcome === 'approved' ? {} : { comment: 'Rever a proposta' }) }, { expectedVersion: state!.version });
}

const warningKeys = (findings: readonly { severity: string; labelKey: string }[]) => findings.filter(item => item.severity === 'warning').map(item => item.labelKey.split('.').at(-1));
const errors = (findings: readonly { severity: string }[]) => findings.filter(item => item.severity === 'error');

describe('the fact group pay_placement', () => {
  it('is carried by a pay change: a Step of the range validates, an unknown one is refused, and rangeFor reads the Step once applied', async () => {
    const w = await world();
    const operator = await hire(w, { jobId: w.operator, amount: '2000.00' });
    const placed = await proposeMovement(w.t.ctx, {
      relationshipId: operator.id, type: 'pay_change', effectiveDate: NEXT_MONTH, changes: { base_pay: { amount: '2200.00', payUnit: 'monthly' }, pay_placement: { stepCode: 'S2' } },
    });
    expect(errors(placed.findings), JSON.stringify(placed.findings)).toEqual([]);
    expect(warningKeys(placed.findings)).toEqual([]);
    expect(placed.groups).toEqual(['base_pay', 'pay_placement']);

    const unknown = await proposeMovement(w.t.ctx, {
      relationshipId: operator.id, type: 'pay_change', effectiveDate: NEXT_MONTH, changes: { base_pay: { amount: '2200.00', payUnit: 'monthly' }, pay_placement: { stepCode: 'S9' } },
    });
    expect(errors(unknown.findings)).toEqual([expect.objectContaining({ group: 'pay_placement', labelKey: 'huvela.compensation.structures.errors.step_unknown', params: { step: 'S9', grade: 'G2' } })]);
    const override = await proposeMovement(w.t.ctx, {
      relationshipId: operator.id, type: 'pay_change', effectiveDate: NEXT_MONTH, changes: { base_pay: { amount: '2200.00', payUnit: 'monthly' }, pay_placement: { gradeOverride: { gradeId: w.g1, reason: '' } } },
    });
    expect(errors(override.findings)).toEqual([expect.objectContaining({ labelKey: 'huvela.compensation.structures.errors.override_reason_required' })]);
  });

  it('applies through an approved off-cycle change, and an exceptional grade moves the range', async () => {
    const w = await world();
    const operator = await hire(w, { jobId: w.operator, amount: '2000.00' });
    const specialist = await approver(w, 'specialist', 'compensation.compensation_specialist');
    const change = await proposeOffCycleChange(w.t.ctx, {
      relationshipId: operator.id, effectiveDate: NEXT_MONTH, basePay: { amount: '2400.00', payUnit: 'monthly' }, payPlacement: { stepCode: 'S3' }, justification: 'Domínio de todas as linhas da fábrica.',
    });
    const submitted = await submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: change.version });
    await decide(specialist, w, submitted.approvalCaseId!);
    expect(await rangeFor(w.t.ctx, { subject: { relationshipId: operator.id }, date: NEXT_MONTH })).toMatchObject({ status: 'found', grade: { code: 'G2' }, step: 'S3' });
    expect(await rangeFor(w.t.ctx, { subject: { relationshipId: operator.id }, date: TODAY })).toMatchObject({ step: null });

    const analyst = await hire(w, { jobId: w.analyst, amount: '1300.00' });
    const overridden = await reviewPayProposal(w.t.ctx, {
      subject: { relationshipId: analyst.id }, type: 'pay_change', effectiveDate: NEXT_MONTH,
      changes: { base_pay: { amount: '2200.00', currency: 'EUR', payUnit: 'monthly' }, pay_placement: { gradeOverride: { gradeId: w.g2, reason: 'Retenção de especialista' } } },
    });
    expect(overridden).toMatchObject({ status: 'reviewed', range: { grade: { code: 'G2' }, gradeOverridden: true }, warnings: [] });
  });
});

describe('reviewPayProposal', () => {
  it('warns below the minimum and above the maximum on a Movement and never blocks it', async () => {
    const w = await world();
    const analyst = await hire(w, { jobId: w.analyst, amount: '1200.00' });
    const low = await proposeMovement(w.t.ctx, { relationshipId: analyst.id, type: 'pay_change', effectiveDate: NEXT_MONTH, reasonCode: 'adjustment', changes: { base_pay: { amount: '900.00', payUnit: 'monthly' } } });
    expect(errors(low.findings)).toEqual([]);
    expect(low.findings).toContainEqual(expect.objectContaining({
      severity: 'warning', group: 'base_pay', labelKey: 'huvela.compensation.structures.review.warnings.below_minimum', params: expect.objectContaining({ pay: '900.00', min: '1000.00', currency: 'EUR' }),
    }));
    const high = await proposeMovement(w.t.ctx, { relationshipId: analyst.id, type: 'pay_change', effectiveDate: NEXT_MONTH, changes: { base_pay: { amount: '1500.00', payUnit: 'monthly' } } });
    expect(errors(high.findings)).toEqual([]);
    expect(warningKeys(high.findings)).toEqual(['above_maximum']);

    const review = await reviewPayProposal(w.t.ctx, { subject: { relationshipId: analyst.id }, type: 'pay_change', effectiveDate: NEXT_MONTH, changes: { base_pay: { amount: '1500.00', currency: 'EUR', payUnit: 'monthly' } }, offCycle: true });
    expect(review).toMatchObject({
      status: 'reviewed',
      before: { referencePay: '1200.00', position: { rangePosition: '0.5000' } },
      after: { referencePay: '1500.00', position: { rangePosition: '1.2500', aboveMaximum: true } },
      increase: '0.2500',
      facts: { increase_percent: 25, above_max: true, below_min: false, off_cycle: true, exception: true },
    });
    expect(review.pins[0]).toMatchObject({ kind: 'structure_version' });
  });

  it('says why a proposal cannot be placed: no range, commission-only pay, a unit with no basis', async () => {
    const w = await world();
    const unmapped = (await saveJob(w.t.ctx, { code: 'ANA-MKT', title: 'Analista de Marketing', validFrom: OPENED })).id;
    const marketing = await hire(w, { jobId: unmapped, amount: '1200.00' });
    const analyst = await hire(w, { jobId: w.analyst, amount: '1200.00' });
    const review = (changes: Record<string, unknown>, relationshipId: Id) => reviewPayProposal(w.t.ctx, { subject: { relationshipId }, type: 'pay_change', effectiveDate: NEXT_MONTH, changes });
    expect(await review({ base_pay: { amount: '1300.00', currency: 'EUR', payUnit: 'monthly' } }, marketing.id)).toMatchObject({ status: 'no_range', range: { reason: 'no_mapping' }, warnings: [] });
    expect(await review({ base_pay: { amount: null, payUnit: 'variable_only' } }, analyst.id)).toMatchObject({ status: 'commission_only', warnings: [] });
    expect(await review({ base_pay: { amount: '60.00', currency: 'EUR', payUnit: 'daily' } }, analyst.id)).toMatchObject({ status: 'not_comparable' });
    // A job change without pay is measured on the pay in force against the new range.
    const promoted = await review({ assignment: { unitId: (await placementStructure(w.t)).unitId, jobId: w.operator } }, analyst.id);
    expect(promoted).toMatchObject({ status: 'reviewed', range: { grade: { code: 'G2' } }, rangeBefore: { grade: { code: 'G1' } } });
    expect(promoted.warnings.map(warning => warning.code)).toEqual(['below_minimum', 'pay_not_on_step', 'grade_changed_without_pay']);
  });

  it('reviews a proposed hire before any relationship exists', async () => {
    const w = await world();
    const offer = await reviewPayProposal(w.t.ctx, {
      subject: { proposedHire: { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, weeklyHours: '40' } }, type: 'hire', effectiveDate: NEXT_MONTH,
      changes: { base_pay: { amount: '1450.00', currency: 'EUR', payUnit: 'monthly' } },
    });
    expect(offer).toMatchObject({ status: 'reviewed', before: null, after: { referencePay: '1450.00' }, warnings: [{ code: 'above_maximum' }] });
  });

  it('only warns on the rows of a Collective Adjustment', async () => {
    const w = await world();
    const low = await hire(w, { jobId: w.analyst, amount: '1000.00' });
    const fine = await hire(w, { jobId: w.analyst, amount: '1100.00' });
    const reviewer = adjustmentRowReviewers().find(item => item.key === 'compensation.range_review')!;
    expect(reviewer).toBeDefined();
    const warnings = await reviewer.review(w.t.ctx, {
      legalEntityId: w.entity,
      effectDate: NEXT_MONTH,
      rows: [
        { relationshipId: low.id, proposedAmount: '980.00', currency: 'EUR', payUnit: 'monthly' },
        { relationshipId: fine.id, proposedAmount: '1150.00', currency: 'EUR', payUnit: 'monthly' },
      ],
    });
    expect(warnings).toEqual([{ relationshipId: low.id, labelKey: 'huvela.compensation.structures.review.warnings.below_minimum', params: expect.objectContaining({ pay: '980.00', min: '1000.00' }) }]);
  });
});

describe('the Off-cycle Pay Change', () => {
  it('is proposed, submitted with its facts, approved by the specialist and applied as a pay change, with audit events', async () => {
    const w = await world();
    const analyst = await hire(w, { jobId: w.analyst, amount: '1100.00' });
    const specialist = await approver(w, 'specialist', 'compensation.compensation_specialist');
    const change = await expectAuditEvent(w.t, { action: 'compensation.off_cycle_change.proposed', subject: { kind: 'compensation_off_cycle_change' } }, () => proposeOffCycleChange(w.t.ctx, {
      relationshipId: analyst.id, effectiveDate: NEXT_MONTH, reasonCode: 'merit', basePay: { amount: '1250.00', payUnit: 'monthly' }, justification: 'Assumiu a auditoria de fornecedores.',
    }));
    expect(change).toMatchObject({ state: 'draft', proposal: { basePay: { amount: '1250.00' }, payPlacement: null }, review: { warnings: [], facts: { increase_percent: 13.64, off_cycle: true, exception: false } } });

    const submitted = await expectAuditEvent(w.t, { action: 'compensation.off_cycle_change.submitted' }, () => submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: change.version }));
    expect(submitted).toMatchObject({ state: 'pending', approvalCaseId: expect.any(String) });
    await expect(submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: submitted.version })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.compensation.structures.errors.off_cycle_not_draft' });
    expect(await caseState(w.t.ctx, { caseId: submitted.approvalCaseId! })).toMatchObject({ state: 'pending', stageIndex: 0 });

    await expectAuditEvent(w.t, { action: 'compensation.off_cycle_change.approved' }, () => decide(specialist, w, submitted.approvalCaseId!));
    const applied = await offCycleChange(w.t.ctx, { id: change.id });
    expect(applied).toMatchObject({ state: 'approved', movementId: expect.any(String) });
    expect(await basePay(w.t.ctx, { relationshipId: analyst.id, date: NEXT_MONTH })).toMatchObject({ state: 'known', value: { amount: '1250.00' }, origin: { movementId: applied.movementId } });
  });

  it('adds the budget authority for an exception, and a rejection or a return closes or reopens it', async () => {
    const w = await world();
    const analyst = await hire(w, { jobId: w.analyst, amount: '1100.00' });
    const specialist = await approver(w, 'specialist', 'compensation.compensation_specialist');
    const change = await proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1600.00', payUnit: 'monthly' }, justification: 'Proposta de retenção.' });
    expect(change.review).toMatchObject({ warnings: [{ code: 'above_maximum' }], facts: { above_max: true, exception: true } });
    const submitted = await submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: change.version });
    await decide(specialist, w, submitted.approvalCaseId!);
    expect(await caseState(w.t.ctx, { caseId: submitted.approvalCaseId! })).toMatchObject({ state: 'pending', stageIndex: 1 });
    expect(await offCycleChange(w.t.ctx, { id: change.id })).toMatchObject({ state: 'pending', movementId: null });

    const second = await proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1150.00', payUnit: 'monthly' }, justification: 'Ajuste de mercado.' });
    const pending = await submitOffCycleChange(w.t.ctx, { id: second.id }, { expectedVersion: second.version });
    await decide(specialist, w, pending.approvalCaseId!, 'returned');
    const returned = await offCycleChange(w.t.ctx, { id: second.id });
    expect(returned.state).toBe('draft');
    const again = await submitOffCycleChange(w.t.ctx, { id: second.id }, { expectedVersion: returned.version });
    await decide(specialist, w, again.approvalCaseId!, 'rejected');
    expect(await offCycleChange(w.t.ctx, { id: second.id })).toMatchObject({ state: 'rejected', movementId: null });
  });

  it('refuses a stale version, a missing justification, a revision of a closed change, and is withdrawn with its case', async () => {
    const w = await world();
    const analyst = await hire(w, { jobId: w.analyst, amount: '1100.00' });
    await expect(proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1200.00', payUnit: 'monthly' }, justification: ' ' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.compensation.structures.errors.justification_required' });
    await expect(proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { payUnit: 'monthly' }, justification: 'x' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.compensation.structures.errors.amount_required' });
    const change = await proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1200.00', payUnit: 'monthly' }, justification: 'Ajuste.' });
    const revised = await expectAuditEvent(w.t, { action: 'compensation.off_cycle_change.revised' }, () => proposeOffCycleChange(w.t.ctx, {
      id: change.id, relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1210.00', payUnit: 'monthly' }, justification: 'Ajuste revisto.',
    }, { expectedVersion: change.version }));
    expect(revised).toMatchObject({ version: change.version + 1, proposal: { basePay: { amount: '1210.00' } } });
    await expect(proposeOffCycleChange(w.t.ctx, { id: change.id, relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1220.00', payUnit: 'monthly' }, justification: 'x' }, { expectedVersion: change.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const pending = await submitOffCycleChange(w.t.ctx, { id: change.id }, { expectedVersion: revised.version });
    const withdrawn = await expectAuditEvent(w.t, { action: 'compensation.off_cycle_change.withdrawn' }, () => withdrawOffCycleChange(w.t.ctx, { id: change.id, reason: 'Entrou no ciclo anual.' }, { expectedVersion: pending.version }));
    expect(withdrawn.state).toBe('withdrawn');
    expect(await caseState(w.t.ctx, { caseId: pending.approvalCaseId! })).toMatchObject({ state: 'cancelled' });
    await expect(proposeOffCycleChange(w.t.ctx, { id: change.id, relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1220.00', payUnit: 'monthly' }, justification: 'x' }, { expectedVersion: withdrawn.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.off_cycle_not_draft' });
  });

  it('is never proposed about oneself, and the planning content is not read by someone without compensation_planning', async () => {
    const w = await world();
    const analyst = await hire(w, { jobId: w.analyst, amount: '1100.00' });
    const self = await w.t.asUser({ id: 'self-proposer' }, { permissions: 'all' });
    await linkFor(w.t, self, analyst.personId);
    await grantFor(w.t, self, { capabilities: ['huvela.pay_reviews.manage'] });
    await expect(proposeOffCycleChange(self.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1200.00', payUnit: 'monthly' }, justification: 'Eu mesmo.' }))
      .rejects.toMatchObject({ code: 'no_access' });
    const change = await proposeOffCycleChange(w.t.ctx, { relationshipId: analyst.id, effectiveDate: NEXT_MONTH, basePay: { amount: '1200.00', payUnit: 'monthly' }, justification: 'Ajuste.' });
    const reader = await w.t.asUser({ id: 'reader-no-planning' }, { permissions: 'all' });
    await grantFor(w.t, reader, { capabilities: ['huvela.pay_reviews.manage'], dataClasses: ['directory', 'employment', 'compensation'] });
    const [seenByReader] = await offCycleChanges(reader.ctx, {});
    expect(seenByReader).toMatchObject({ id: change.id, state: 'draft' });
    expect(seenByReader).not.toHaveProperty('proposal');
    expect(seenByReader).not.toHaveProperty('justification');
  });
});

describe('the worklists', () => {
  it('list people below their minimum and outside their range, within the viewer\'s population and classes', async () => {
    const w = await world();
    const low = await hire(w, { jobId: w.analyst, amount: '900.00' });
    const high = await hire(w, { jobId: w.analyst, amount: '1500.00' });
    await hire(w, { jobId: w.analyst, amount: '1200.00' });
    const below = await belowMinimum(w.t.ctx, { on: TODAY });
    expect(below).toMatchObject({ kind: 'below_minimum', pay: 'supported' });
    expect(below.rows.map(row => row.relationshipId)).toEqual([low.id]);
    expect(below.rows[0]).toMatchObject({ referencePay: '900.00', min: '1000.00', side: 'below', gapToMinimum: '100.00', grade: { code: 'G1' }, jobTitle: 'Analista de Qualidade' });
    const outside = await outsideRange(w.t.ctx, { on: TODAY });
    expect(outside.rows.map(row => row.relationshipId).sort()).toEqual([low.id, high.id].sort());
    expect(outside.rows.find(row => row.relationshipId === high.id)).toMatchObject({ side: 'above', gapToMinimum: '0.00', rangePosition: '1.2500' });
    expect((await positionInRange(w.t.ctx, { relationshipIds: [low.id], date: TODAY }))[0]?.pay).toMatchObject({ status: 'measured', belowMinimum: true });
    const metric = 'compensation.compa_ratio_distribution';
    expect(await checkMetricFixtures(w.t.ctx, { metrics: [metric], on: TODAY })).toEqual([
      { metric, version: 1, expected: 3, actual: 3, matches: true },
    ]);
    const distribution = await evaluate(w.t.ctx, { metric, period: { from: LocalDate.startOfMonth(TODAY), to: TODAY }, granularity: 'month', scope: { kind: 'organization' } });
    expect(distribution.cells.filter(cell => cell.coordinates.compa_band).map(cell => [cell.coordinates.compa_band, cell.value]).sort()).toEqual([
      ['100_to_119', 1], ['120_or_more', 1], ['below_80', 1],
    ]);

    const elsewhere = await w.t.asUser({ id: 'viewer-elsewhere' }, { permissions: 'all' });
    await grantFor(w.t, elsewhere, { capabilities: ['huvela.compensation.view'], legalEntityIds: [w.other] });
    expect((await outsideRange(elsewhere.ctx, { on: TODAY })).rows).toEqual([]);
    const noPay = await w.t.asUser({ id: 'viewer-no-pay' }, { permissions: 'all' });
    await grantFor(w.t, noPay, { capabilities: ['huvela.compensation.view'], legalEntityIds: [w.entity], dataClasses: ['directory', 'employment'] });
    expect((await outsideRange(noPay.ctx, { on: TODAY })).rows).toEqual([]);
  });
});

describeAccessCases({
  name: 'POST /api/huvela/ui/compensation/pay-review',
  route: payReviewRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Proposta', legalEntityId: entity!, start: day('2024-01-02') });
    return { method: 'POST', body: { relationshipId: relationship.relationshipId, type: 'pay_change', effectiveDate: '2026-12-01', changes: { base_pay: { amount: '1200.00', payUnit: 'monthly' } } } };
  },
  population: {
    capability: 'huvela.compensation.view',
    arrange: async (_t, subject) => ({
      request: { method: 'POST', body: { relationshipId: subject.relationshipId, type: 'pay_change', effectiveDate: '2026-12-01', changes: { base_pay: { amount: '1200.00', payUnit: 'monthly' } } } },
      markers: ['shown'],
    }),
  },
  dataClasses: {
    capability: 'huvela.compensation.view',
    classes: ['compensation'],
    fields: ['range', 'warnings', 'facts'],
    arrange: async (_t, subject) => ({
      request: { method: 'POST', body: { relationshipId: subject.relationshipId, type: 'pay_change', effectiveDate: '2026-12-01', changes: { base_pay: { amount: '1200.00', payUnit: 'monthly' } } } },
    }),
  },
});

/** An Off-cycle Pay Change about the matrix's subject. */
async function changeFor(t: TestContext, relationshipId: Id) {
  return proposeOffCycleChange(t.ctx, { relationshipId, effectiveDate: day('2026-12-01'), basePay: { amount: '1200.00', payUnit: 'monthly' }, justification: 'Ajuste de mercado.' });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/pay-changes',
  route: changesRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    await changeFor(t, t.people.addRelationship({ name: 'Proposta', legalEntityId: entity!, start: day('2024-01-02') }).relationshipId);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
  population: {
    capability: 'huvela.pay_reviews.manage',
    expect: 'absent',
    arrange: async (t, subject) => {
      await changeFor(t, subject.relationshipId);
      return { request: {} };
    },
  },
  dataClasses: {
    capability: 'huvela.pay_reviews.manage',
    classes: ['compensation_planning'],
    fields: ['proposal', 'justification', 'review'],
    arrange: async (t, subject) => {
      await changeFor(t, subject.relationshipId);
      return { request: {} };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/pay-changes/[id]',
  route: changeRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const change = await changeFor(t, t.people.addRelationship({ name: 'Proposta', legalEntityId: entity!, start: day('2024-01-02') }).relationshipId);
    return { params: { id: change.id } };
  },
  population: {
    capability: 'huvela.pay_reviews.manage',
    arrange: async (t, subject) => ({ request: { params: { id: (await changeFor(t, subject.relationshipId)).id } } }),
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/worklists/below-minimum',
  route: belowMinimumRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { rows: [] } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/worklists/outside-range',
  route: outsideRangeRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { rows: [] } }),
});
