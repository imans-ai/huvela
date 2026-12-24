/**
 * Operation group `adjustments` of the `pay` area through its entry point (ADR 0170): a Collective
 * Adjustment planned from a readjustment clause of a Brazilian CCT, rows revised and previewed,
 * submitted to its Approval Case, decided by an HR stage and a payroll approver stage and applied
 * as one `pay_change` Movement Batch with the reason `collective_adjustment`; the retroactive
 * rebuild of later intervals; a leaver's Period Impact with no Movement; staleness; withdrawal;
 * typed refusals; audit events; lapsed clause reviews; the Processing Registry and the access cases
 * as data.
 *
 * Hires, Movements and agreements go through the `people` entry point, the Movement core and the
 * `rules` kernel; the people port is the people area's own adapter over the real tables.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { addIdentifier, batchDetail, confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import {
  type AdjustmentView, basePay, collectiveAdjustment, decideLapsedClause, lapsedClauses, listCollectiveAdjustments, planCollectiveAdjustment,
  previewCollectiveAdjustment, readjustmentClauses, resolveCollectiveAdjustment, reviseAdjustmentRow, submitCollectiveAdjustment,
  withdrawCollectiveAdjustment,
} from '../../../server/areas/pay';
import { privacy } from '../../../server/areas/pay/adjustments/privacy';
import { payAdjustment, payAdjustmentRow } from '../../../server/areas/pay/adjustments/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { type CommandContext, createContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { type PeoplePort, providePeoplePort } from '../../../server/kernel/people-port';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { addClause, approveClauseVersion, confirmApplicability, listCompanyPolicies, proposeApplicability, registerAgreement } from '../../../server/kernel/rules';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import adjustmentRoute from '../../../server/api/huvela/ui/pay/adjustments/[adjustmentId]/index.get';
import listRoute from '../../../server/api/huvela/ui/pay/adjustments.get';
import planRoute from '../../../server/api/huvela/ui/pay/adjustments.post';
import {
  type TestContext, accessAdministrator, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, seen,
  testLegalEntities,
} from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const EFFECT = day('2026-03-01');
const CAPABILITIES = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.pay.view', 'huvela.agreements.view', 'huvela.agreements.manage', 'huvela.agreements.confirm',
];
const PARTIES = [
  { role: 'worker_union' as const, name: 'Sindicato Fictício dos Metalúrgicos de Teste' },
  { role: 'employer_union' as const, name: 'Sindicato Fictício das Indústrias de Teste' },
];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('people', peopleDefaults);
registerDefaults('payroll', payrollDefaults);

const ledger = definePeriodOwner({ owner: 'test-pay-adjustments', reopenPermission: 'huvela.test_pay_adjustments.reopen' });

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

async function brazilian(t: TestContext): Promise<Id> {
  names += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`pay-adjustments-test:${names}`), 1),
    legalName: 'Metalúrgica Teste Reajuste Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await testEstablishment(t, entity.id);
  return entity.id;
}

async function hire(t: TestContext, legalEntityId: Id, start: string, amount: string, country = 'BR'): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Rui Teles ${names}`, givenNames: 'Rui', familyNames: `Teles ${names}`, birthDate: day('1990-04-11') } })).id;
  if (country === 'BR') await addIdentifier(t.ctx, { personId, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`pay-adjustments-test:${names}`) });
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId,
    kind: 'employee',
    start: day(start),
    contractTerms: { contractType: 'indefinite', weeklyHours: 44 },
    facts: await placementFacts(t, legalEntityId, { base_pay: { amount, payUnit: 'monthly' } }),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId };
}

/** A Movement applied through the Movement core, as the base pay tests do. */
const move = defineCommand('test.payAdjustmentsMove143', async (ctx, input: { hired: Hired; type: MovementType; effectiveDate: string; reasonCode?: string | null; changes: Record<string, unknown> }) => {
  const subject = { id: input.hired.id, personId: input.hired.personId, legalEntityId: input.hired.legalEntityId, country: 'BR', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: day(input.effectiveDate), proposed: input.changes, reasonCode: input.reasonCode ?? null });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: input.reasonCode ?? null, effectiveDate: day(input.effectiveDate), validated });
  return applyMovement(ctx, movement, subject);
});

const raise = (t: TestContext, hired: Hired, effectiveDate: string, amount: string, reasonCode = 'merit') =>
  move(t.ctx, { hired, type: 'pay_change', effectiveDate, reasonCode, changes: { base_pay: { amount, payUnit: 'monthly' } } });

/** Ends a relationship: `lastDay` is its last day. */
const terminate = (t: TestContext, hired: Hired, lastDay: string) =>
  move(t.ctx, { hired, type: 'termination', effectiveDate: LocalDate.addDays(day(lastDay), 1), changes: { status: {} } });

interface ClauseSeed {
  readonly number: string;
  readonly parameterKey: string | null;
  readonly value: unknown;
  readonly approve?: boolean;
}

/** A CCT over the Legal Entity, its clauses approved, and its applicability confirmed at the Establishment. */
async function agreement(t: TestContext, legalEntityId: Id, clauses: readonly ClauseSeed[], term: { from: string; to: string } = { from: '2026-03-01', to: '2027-02-28' }) {
  let detail = await registerAgreement(t.ctx, {
    instrument: 'cct',
    title: 'CCT Metalúrgicos Teste',
    parties: PARTIES,
    validFrom: day(term.from),
    validTo: day(term.to),
    scope: [{ legalEntityId }],
  });
  for (const seed of clauses) {
    detail = await addClause(t.ctx, { agreementId: detail.id, number: seed.number, title: seed.number, parameterKey: seed.parameterKey, text: `${seed.number}: texto fictício de teste.`, value: seed.value as never });
    const added = detail.clauses.find(clause => clause.number === seed.number)!;
    if (seed.approve !== false) detail = await approveClauseVersion(t.ctx, { versionId: added.draft!.id });
  }
  const proposed = await proposeApplicability(t.ctx, { agreementId: detail.id });
  await confirmApplicability(t.ctx, { decisions: proposed.proposed.map(decision => ({ decisionId: decision.id, outcome: decision.proposed })) });
  return detail;
}

const READJUSTMENT: readonly ClauseSeed[] = [
  { number: 'Cláusula 4ª', parameterKey: 'pay.readjustment_rate', value: '0.05' },
  { number: 'Cláusula 5ª', parameterKey: 'pay.readjustment_proportionality', value: { rows: [{ qualifiers: { hire_month: 4 }, value: '0.9167' }] } },
];

/** A user holding a reference profile over the Brazilian Legal Entity, linked to a Person of another one (never a row of the plan). */
async function approver(t: TestContext, key: string, profileKey: string, legalEntityId: Id, elsewhere: Id): Promise<TestContext> {
  const own = await hire(t, elsewhere, '2020-01-02', '4000.00', 'PT');
  const user = await t.asUser({ id: `approver-${key}`, name: `Approver ${key}` }, { permissions: ['huvela.approvals.decide', 'huvela.pay.manage', 'huvela.pay.view'] });
  await linkFor(t, user, own.personId);
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === profileKey)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: [legalEntityId], reason: 'Test' });
  return user;
}

async function decide(user: TestContext, t: TestContext, caseId: Id, outcome: 'approved' | 'rejected' = 'approved') {
  const state = await caseState(t.ctx, { caseId });
  return decideCase(user.ctx, { caseId, outcome, ...(outcome === 'rejected' ? { comment: 'Não aprovado' } : {}) }, { expectedVersion: state!.version });
}

interface World {
  readonly t: TestContext;
  readonly entity: Id;
  readonly elsewhere: Id;
  readonly agreementId: Id;
  readonly versionId: Id;
  readonly ana: Hired;
  readonly bia: Hired;
  readonly caio: Hired;
  readonly dora: Hired;
  readonly fabio: Hired;
  /** Holders of the HR generalist and the payroll approver profiles over the Brazilian entity. */
  readonly hr: TestContext;
  readonly payroll: TestContext;
}

/**
 * A Brazilian Legal Entity on a 5% readjustment from 2026-03-01 (approved 2026-11-14, so it
 * retroacts), with: Ana (R$ 3.000,00, nothing else), Bia (R$ 3.000,00, a merit raise to R$ 3.300,00
 * on 2026-07-01), Caio (hired 2025-06-02, after the previous data-base, with no share for June),
 * Dora (left on 2026-05-31) and Fábio (the agreement confirmed not to apply to him).
 */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [elsewhere] = await testLegalEntities(t, 1);
  const entity = await brazilian(t);
  const ana = await hire(t, entity, '2024-01-02', '3000.00');
  const bia = await hire(t, entity, '2024-01-02', '3000.00');
  await raise(t, bia, '2026-07-01', '3300.00');
  const caio = await hire(t, entity, '2025-06-02', '2800.00');
  const dora = await hire(t, entity, '2024-01-02', '3000.00');
  await terminate(t, dora, '2026-05-31');
  const fabio = await hire(t, entity, '2024-01-02', '3000.00');
  const detail = await agreement(t, entity, READJUSTMENT);
  const own = await proposeApplicability(t.ctx, { agreementId: detail.id, relationshipIds: [fabio.id], from: EFFECT });
  await confirmApplicability(t.ctx, { decisions: own.proposed.map(decision => ({ decisionId: decision.id, outcome: 'does_not_apply', evidence: 'Cargo de confiança fora da categoria (fictício).' })) });
  const versionId = detail.clauses.find(clause => clause.number === 'Cláusula 4ª')!.versions[0]!.id;
  const hr = await approver(t, 'hr', 'hr_generalist', entity, elsewhere!);
  const payroll = await approver(t, 'payroll', 'payroll.payroll_approver', entity, elsewhere!);
  return { t, entity, elsewhere: elsewhere!, agreementId: detail.id, versionId, ana, bia, caio, dora, fabio, hr, payroll };
}

const plan = (w: World) => planCollectiveAdjustment(w.t.ctx, { agreementId: w.agreementId, clauseVersionId: w.versionId, legalEntityId: w.entity });
const rowOf = (view: AdjustmentView, hired: Hired) => view.rows.find(row => row.relationshipId === hired.id)!;

/** Settles Caio's row (5% × 11/12 of R$ 2.800,00, as HR read the clause) and previews. */
async function settled(w: World, view: AdjustmentView): Promise<AdjustmentView> {
  const revised = await reviseAdjustmentRow(w.t.ctx, { adjustmentId: view.id, relationshipId: w.caio.id, state: 'resolved', proposedAmount: '2928.33', note: 'Proporcional de 11/12 conforme a cláusula 5ª.' }, { expectedVersion: view.version });
  return previewCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: revised.version });
}

const amountOn = async (t: TestContext, hired: Hired, date: string) => {
  const reading = await basePay(t.ctx, { relationshipId: hired.id, date: day(date) });
  return reading.state === 'known' ? reading.value.amount : null;
};

describe('planning', () => {
  it('freezes the population and proposes one row per relationship from the clause and its companions', async () => {
    const w = await world();
    const view = await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.planned' }, () => plan(w));
    expect(view).toMatchObject({
      state: 'draft',
      effectDate: '2026-03-01',
      previousDataBase: '2025-03-01',
      retroactive: true,
      packCode: 'br',
      counts: { resolved: 3, needsReview: 1, excluded: 1, leavers: 1 },
      title: 'CCT Metalúrgicos Teste — Cláusula 4ª',
      terms: { rate: '0.05', proportionality: { rows: [{ qualifiers: { hire_month: 4 }, value: '0.9167' }] }, offsetsPriorRaises: false },
      hiddenRows: 0,
    });
    expect(rowOf(view, w.ana)).toMatchObject({ state: 'resolved', oldAmount: '3000.00', proposedAmount: '3150.00', segments: [], leaver: false, hidden: [] });
    expect(rowOf(view, w.bia)).toMatchObject({ state: 'resolved', proposedAmount: '3150.00', segments: [{ from: '2026-07-01', oldAmount: '3300.00', newAmount: '3450.00' }] });
    expect(rowOf(view, w.caio)).toMatchObject({ state: 'needs_review', reason: 'proportionality_row_missing', oldAmount: '2800.00', proposedAmount: null });
    expect(rowOf(view, w.dora)).toMatchObject({ state: 'resolved', leaver: true, endedOn: '2026-05-31', proposedAmount: '3150.00' });
    expect(rowOf(view, w.fabio)).toMatchObject({ state: 'excluded', reason: 'not_covered' });
    expect(rowOf(view, w.ana).displayName).toMatch(/^Rui/);

    const clauses = await readjustmentClauses(w.t.ctx, {});
    expect(clauses).toEqual([expect.objectContaining({ clauseVersionId: w.versionId, effectDate: '2026-03-01', legalEntities: [expect.objectContaining({ id: w.entity, adjustmentId: view.id })] })]);
    expect((await listCollectiveAdjustments(w.t.ctx, {})).map(item => [item.id, item.state])).toEqual([[view.id, 'draft']]);
    await expect(plan(w)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_planned' } });
  });

  it('refuses a clause that is not an approved typed readjustment, a Legal Entity outside its scope and a country without a pack', async () => {
    const w = await world();
    const detail = await agreement(w.t, w.entity, [
      { number: 'Cláusula 1ª', parameterKey: 'pay.readjustment_rate', value: '0.04', approve: false },
      { number: 'Cláusula 2ª', parameterKey: 'pay.readjustment_rate', value: null },
      { number: 'Cláusula 3ª', parameterKey: 'worktime.overtime_premium', value: '0.6' },
    ]);
    const version = (number: string) => detail.clauses.find(clause => clause.number === number)!.versions[0]!.id;
    const attempt = (clauseVersionId: Id, legalEntityId = w.entity) => planCollectiveAdjustment(w.t.ctx, { agreementId: detail.id, clauseVersionId, legalEntityId });
    await expect(attempt(version('Cláusula 1ª'))).rejects.toMatchObject({ details: { rule: 'clause_not_approved' } });
    await expect(attempt(version('Cláusula 2ª'))).rejects.toMatchObject({ details: { rule: 'clause_narrative' } });
    await expect(attempt(version('Cláusula 3ª'))).rejects.toMatchObject({ details: { rule: 'clause_not_readjustment' } });
    await expect(attempt(newId())).rejects.toMatchObject({ code: 'not_found' });
    await expect(planCollectiveAdjustment(w.t.ctx, { agreementId: w.agreementId, clauseVersionId: w.versionId, legalEntityId: w.elsewhere })).rejects.toMatchObject({ details: { rule: 'outside_scope' } });

    const lisbon = await agreement(w.t, w.elsewhere, [{ number: 'Cláusula 1ª', parameterKey: 'pay.readjustment_rate', value: '0.03' }], { from: '2026-03-01', to: '2027-02-28' }).catch((error: unknown) => error);
    if (!(lisbon instanceof Error)) {
      const lisbonVersion = lisbon.clauses[0]!.versions[0]!.id;
      await expect(planCollectiveAdjustment(w.t.ctx, { agreementId: lisbon.id, clauseVersionId: lisbonVersion, legalEntityId: w.elsewhere })).rejects.toMatchObject({ code: 'unsupported' });
    }
    const plain = await w.t.asUser({ id: 'no-pay-manage' }, { permissions: ['huvela.pay.view'] });
    const refused = await plain.request(planRoute, { method: 'POST', body: { agreementId: w.agreementId, clauseVersionId: w.versionId, legalEntityId: w.entity } });
    expect(refused).toMatchObject({ status: 403, body: { code: 'no_permission' } });
  });
});

describe('revising, previewing and submitting', () => {
  it('settles and excludes rows with a note, never below the base pay or for someone the agreement does not cover', async () => {
    const w = await world();
    const view = await plan(w);
    const revise = (input: Partial<Parameters<typeof reviseAdjustmentRow>[1]>, version = view.version) =>
      reviseAdjustmentRow(w.t.ctx, { adjustmentId: view.id, relationshipId: w.caio.id, state: 'resolved', proposedAmount: '2928.33', note: 'Nota', ...input }, { expectedVersion: version });
    await expect(revise({ note: ' ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'note_required' } });
    await expect(revise({ proposedAmount: '2700.00' })).rejects.toMatchObject({ details: { rule: 'below_current' } });
    await expect(revise({ proposedAmount: 'abc' })).rejects.toMatchObject({ details: { rule: 'amount_invalid' } });
    await expect(revise({ relationshipId: w.fabio.id })).rejects.toMatchObject({ details: { rule: 'not_covered' } });
    await expect(revise({}, view.version + 5)).rejects.toMatchObject({ code: 'version_conflict' });
    const revised = await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.row_revised' }, () => revise({}));
    expect(rowOf(revised, w.caio)).toMatchObject({ state: 'resolved', proposedAmount: '2928.33', plannedAmount: null, revised: true, note: 'Nota' });
    const excluded = await revise({ relationshipId: w.ana.id, state: 'excluded', note: 'Reajuste pago por acordo individual.' }, revised.version);
    expect(rowOf(excluded, w.ana)).toMatchObject({ state: 'excluded', reason: 'excluded_on_revision', proposedAmount: null });
  });

  it('previews every row as its Movement would be checked, and submits only with nothing left for review', async () => {
    const w = await world();
    const view = await plan(w);
    await expect(submitCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: view.version })).rejects.toMatchObject({ details: { rule: 'not_previewed' } });
    const previewed = await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.previewed' }, () => previewCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: view.version }));
    expect(previewed.state).toBe('previewed');
    await expect(submitCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: previewed.version })).rejects.toMatchObject({ details: { rule: 'rows_need_review' } });
    const ready = await settled(w, previewed);
    expect(ready).toMatchObject({ state: 'previewed', counts: { resolved: 4, needsReview: 0 }, can: { submit: true } });
    const submitted = await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.submitted' }, () => submitCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: ready.version }));
    expect(submitted).toMatchObject({ state: 'pending', can: { revise: false, submit: false, withdraw: true } });
    expect(submitted.approvalCaseId).not.toBeNull();
    await expect(reviseAdjustmentRow(w.t.ctx, { adjustmentId: view.id, relationshipId: w.ana.id, state: 'excluded', note: 'x' }, { expectedVersion: submitted.version })).rejects.toMatchObject({ details: { rule: 'not_editable' } });
  });

  it('leaves for review a row whose base pay changed since it was planned', async () => {
    const w = await world();
    const view = await plan(w);
    await raise(w.t, w.ana, '2026-09-01', '3400.00');
    const previewed = await previewCollectiveAdjustment(w.t.ctx, { adjustmentId: view.id }, { expectedVersion: view.version });
    expect(rowOf(previewed, w.ana)).toMatchObject({ state: 'needs_review', reason: 'stale' });
    const replanned = await reviseAdjustmentRow(w.t.ctx, { adjustmentId: view.id, relationshipId: w.ana.id, state: 'resolved', proposedAmount: '3150.00', note: 'Revisto após o mérito de setembro.' }, { expectedVersion: previewed.version });
    expect(rowOf(replanned, w.ana)).toMatchObject({ state: 'resolved', segments: [{ from: '2026-09-01', oldAmount: '3400.00', newAmount: '3550.00' }] });
  });
});

describe('the decision', () => {
  it('is an HR stage then a payroll approver stage, and its approval applies one batch, rebuilds later intervals and gives a leaver a Period Impact', async () => {
    const w = await world();
    const lock = await ledger.lock(w.t.ctx, {
      kind: 'competence',
      from: day('2026-03-01'),
      to: day('2026-04-01'),
      artifact: { kind: 'test_run', id: newId() },
      uses: [await basePay(w.t.ctx, { relationshipId: w.ana.id, date: day('2026-03-15') })],
      watches: [{ stream: 'pay.collective_adjustment', subjectId: w.dora.id }],
    });
    const ready = await settled(w, await plan(w));
    expect(rowOf(ready, w.ana).closedPeriods).toBe(1);
    const submitted = await submitCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id }, { expectedVersion: ready.version });
    const caseId = submitted.approvalCaseId!;
    const { hr, payroll } = w;
    await expect(decide(payroll, w.t, caseId)).rejects.toMatchObject({ code: 'no_access' });
    await decide(hr, w.t, caseId);
    expect((await collectiveAdjustment(w.t.ctx, { adjustmentId: ready.id })).state).toBe('pending');
    expect(await amountOn(w.t, w.ana, '2026-03-01')).toBe('3000.00');
    await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.applied' }, () => decide(payroll, w.t, caseId));

    const applied = await collectiveAdjustment(w.t.ctx, { adjustmentId: ready.id });
    expect(applied).toMatchObject({ state: 'applied' });
    expect(applied.movementBatchId).not.toBeNull();
    const batch = await batchDetail(w.t.ctx, { batchId: applied.movementBatchId! });
    expect(batch).toMatchObject({ type: 'pay_change', reasonCode: 'collective_adjustment', state: 'applied', effectiveDate: '2026-03-01', approvalCaseId: caseId });
    expect(batch.rows.map(row => row.relationshipId).sort()).toEqual([w.ana.id, w.bia.id, w.caio.id].sort());

    expect(await amountOn(w.t, w.ana, '2026-02-28')).toBe('3000.00');
    expect(await amountOn(w.t, w.ana, '2026-03-01')).toBe('3150.00');
    expect(await amountOn(w.t, w.bia, '2026-03-01')).toBe('3150.00');
    expect(await amountOn(w.t, w.bia, '2026-07-01')).toBe('3450.00');
    expect(await basePay(w.t.ctx, { relationshipId: w.bia.id, date: day('2026-07-01') })).toMatchObject({ kind: 'correction', origin: { movementId: rowOf(applied, w.bia).movementId } });
    expect(await amountOn(w.t, w.caio, '2026-03-01')).toBe('2928.33');
    expect(await amountOn(w.t, w.dora, '2026-04-01')).toBe('3000.00');
    expect(rowOf(applied, w.dora).movementId).toBeNull();
    expect(rowOf(applied, w.ana).movementId).toBe(batch.rows.find(row => row.relationshipId === w.ana.id)!.movementId);

    const impacts = await ledger.impacts(w.t.ctx, { lockId: lock.id });
    expect(impacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ timeline: 'pay.base_pay', subjectId: w.ana.id }),
      expect.objectContaining({ stream: 'pay.collective_adjustment', subjectId: w.dora.id, cause: { kind: 'pay_collective_adjustment', id: ready.id } }),
    ]));

    // A second delivery of the decision changes nothing.
    const again = defineCommand('test.payAdjustmentsResolveAgain143', async (ctx: CommandContext, input: { adjustmentId: Id; caseId: Id }) => {
      await recordTestAuditEvent(ctx);
      await resolveCollectiveAdjustment(ctx, { adjustmentId: input.adjustmentId, caseId: input.caseId, state: 'approved' });
    });
    await again(w.t.ctx, { adjustmentId: ready.id, caseId });
    expect(await amountOn(w.t, w.bia, '2026-07-01')).toBe('3450.00');
    expect((await collectiveAdjustment(w.t.ctx, { adjustmentId: ready.id })).version).toBe(applied.version);
    await expect(withdrawCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id, reason: 'Tarde demais' }, { expectedVersion: applied.version })).rejects.toMatchObject({ details: { rule: 'not_withdrawable' } });
  });

  it('returns the adjustment to its author when a row went stale before the last stage, and withdraws it when rejected', async () => {
    const w = await world();
    const ready = await settled(w, await plan(w));
    const submitted = await submitCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id }, { expectedVersion: ready.version });
    const { hr, payroll } = w;
    await decide(hr, w.t, submitted.approvalCaseId!);
    await raise(w.t, w.ana, '2026-10-01', '3500.00');
    await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.returned_stale' }, () => decide(payroll, w.t, submitted.approvalCaseId!));
    const returned = await collectiveAdjustment(w.t.ctx, { adjustmentId: ready.id });
    expect(returned).toMatchObject({ state: 'draft', movementBatchId: null, note: 'stale' });
    expect(rowOf(returned, w.ana)).toMatchObject({ state: 'needs_review', reason: 'stale' });
    expect(await amountOn(w.t, w.bia, '2026-03-01')).toBe('3000.00');

    const resettled = await reviseAdjustmentRow(w.t.ctx, { adjustmentId: ready.id, relationshipId: w.ana.id, state: 'resolved', proposedAmount: '3150.00', note: 'Revisto.' }, { expectedVersion: returned.version });
    const previewed = await previewCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id }, { expectedVersion: resettled.version });
    const again = await submitCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id }, { expectedVersion: previewed.version });
    await decide(hr, w.t, again.approvalCaseId!, 'rejected');
    expect(await collectiveAdjustment(w.t.ctx, { adjustmentId: ready.id })).toMatchObject({ state: 'withdrawn', note: 'rejected' });
  });

  it('is withdrawn before it applies, with a reason, and its case is cancelled; a withdrawn plan may be planned again', async () => {
    const w = await world();
    const ready = await settled(w, await plan(w));
    const submitted = await submitCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id }, { expectedVersion: ready.version });
    await expect(withdrawCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id, reason: ' ' }, { expectedVersion: submitted.version })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    const withdrawn = await expectAuditEvent(w.t, { action: 'pay.collective_adjustment.withdrawn' }, () =>
      withdrawCollectiveAdjustment(w.t.ctx, { adjustmentId: ready.id, reason: 'O sindicato retificou o índice.' }, { expectedVersion: submitted.version }));
    expect(withdrawn).toMatchObject({ state: 'withdrawn', note: 'O sindicato retificou o índice.' });
    expect((await caseState(w.t.ctx, { caseId: submitted.approvalCaseId! }))!.state).toBe('cancelled');
    expect((await plan(w)).state).toBe('draft');
  });
});

describe('lapsed clause reviews', () => {
  it('lists a typed floor clause of an agreement that ended with no successor and records each decision', async () => {
    const w = await world();
    const floor = { amount: '1900.00', currency: 'BRL', unit: 'per_month' };
    const lapsed = await agreement(w.t, w.entity, [{ number: 'Cláusula 2ª', parameterKey: 'pay.salary_floor', value: floor }], { from: '2024-06-01', to: '2026-05-31' });
    const [review] = await lapsedClauses(w.t.ctx, {});
    expect(review).toMatchObject({ agreementId: lapsed.id, parameterKey: 'pay.salary_floor', lapsedOn: '2026-06-01', legalEntityId: w.entity, value: floor, decision: null });
    const decision = (input: Partial<Parameters<typeof decideLapsedClause>[1]>) =>
      decideLapsedClause(w.t.ctx, { clauseId: review!.clauseId, legalEntityId: w.entity, decision: 'provisional_pending_successor', ...input });
    await expect(decision({ reviewOn: null })).rejects.toMatchObject({ details: { rule: 'review_required' } });
    await expect(decision({ decision: 'stop_from', from: day('2026-05-01') })).rejects.toMatchObject({ details: { rule: 'from_before_lapse' } });
    const provisional = await expectAuditEvent(w.t, { action: 'pay.lapsed_clause.decided' }, () => decision({ reviewOn: day('2026-12-01'), note: 'Aguardando a nova CCT.' }));
    expect(provisional.decision).toMatchObject({ decision: 'provisional_pending_successor', reviewOn: '2026-12-01', version: 1 });
    const continued = await decideLapsedClause(w.t.ctx, { clauseId: review!.clauseId, legalEntityId: w.entity, decision: 'continue_as_policy', from: day('2026-06-01') }, { expectedVersion: 1 });
    expect(continued.decision).toMatchObject({ decision: 'continue_as_policy', from: '2026-06-01', version: 2 });
    const policies = await listCompanyPolicies(w.t.ctx, { legalEntityId: w.entity, on: day('2026-06-01') });
    expect(policies.policies.find(item => item.parameter.key === 'pay.salary_floor')?.current).toMatchObject({ value: floor });
    await expect(decideLapsedClause(w.t.ctx, { clauseId: newId(), legalEntityId: w.entity, decision: 'stop_from', from: day('2026-07-01') })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the Processing Registry', () => {
  it('declares the rows under the payroll retention rule and exports every row about the Person', async () => {
    const w = await world();
    await plan(w);
    const [declaration] = privacy;
    expect(declaration).toMatchObject({ activity: 'pay.collective_adjustments', retention: 'payroll.records', legalBasis: 'legal_obligation', dataClasses: ['compensation', 'directory'] });
    const exported = await defineQuery('test.payAdjustmentsExport143', async ctx => declaration.export(ctx, w.ana.personId))(w.t.ctx, {});
    expect(exported).toEqual([expect.objectContaining({ relationshipId: w.ana.id, state: 'resolved', proposedAmount: '3150.00', adjustment: 'CCT Metalúrgicos Teste — Cláusula 4ª' })]);
  });
});

describe('the demo', () => {
  it('applies one Collective Adjustment for the Manaus plant\'s agreement, as one batch under the collective adjustment reason', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const unregister = registerDemoDefaults();
    const loaded = await loadDemo(createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] }), { seeds: demoSeedsFor('pay') }).finally(unregister);
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    realPeople(t);
    await grantFor(t, t, { capabilities: CAPABILITIES });
    const applied = await collectiveAdjustment(t.ctx, { adjustmentId: s.id('pay-adjustments:manaus') });
    expect(applied).toMatchObject({ state: 'applied', retroactive: true, legalEntityId: s.legalEntity('legal-entity:taruvel-industria').id });
    expect(applied.counts.resolved).toBeGreaterThan(0);
    expect(applied.title).toContain('Aramiri');
    const batch = await batchDetail(t.ctx, { batchId: applied.movementBatchId! });
    expect(batch).toMatchObject({ state: 'applied', type: 'pay_change', reasonCode: 'collective_adjustment', effectiveDate: applied.effectDate });
    const plant = s.establishment('establishment:manaus').id;
    const worker = applied.rows.find(row => row.state === 'resolved' && !row.leaver)!;
    expect(s.relationships.find(item => item.id === worker.relationshipId)?.establishmentId).toBe(plant);
  }, 300_000);
});

/** An adjustment with one row about a relationship of the fake people port, for the access matrix (planning needs a pack the matrix's entities lack). */
const arrangeRow = defineCommand('test.payAdjustmentsArrange143', async (ctx: CommandContext, input: { legalEntityId: Id; relationshipId: Id; personId: Id }) => {
  await recordTestAuditEvent(ctx);
  const [adjustment] = await ctx.tx.insert(payAdjustment).values({
    organizationId: ctx.organization.id,
    legalEntityId: input.legalEntityId,
    agreementId: newId(),
    clauseId: newId(),
    clauseVersionId: newId(),
    title: 'Matrix adjustment',
    effectDate: day('2026-03-01'),
    previousDataBase: day('2025-03-01'),
    terms: { agreementTitle: 'Matrix', clauseNumber: '1', text: 'Matrix', effectDate: day('2026-03-01'), previousDataBase: day('2025-03-01'), rate: '0.05', fixedAmount: null, ceiling: null, proportionality: null, offsetsPriorRaises: false },
    packCode: 'br',
    packRelease: 'test',
    state: 'applied',
    requestedBy: 'test',
  }).returning();
  await ctx.tx.insert(payAdjustmentRow).values({
    organizationId: ctx.organization.id,
    adjustmentId: adjustment!.id,
    relationshipId: input.relationshipId,
    personId: input.personId,
    state: 'resolved',
    oldAmount: '3000.00',
    plannedAmount: '3150.00',
    proposedAmount: '3150.00',
    explanation: [{ key: 'increase', params: { amount: '150.00' } }],
    currency: 'BRL',
    payUnit: 'monthly',
  });
  return adjustment!.id;
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/adjustments/[adjustmentId]',
  route: adjustmentRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Matrix Readjusted', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    const adjustmentId = await arrangeRow(t.ctx, { legalEntityId: legalEntityId!, relationshipId: relationship.relationshipId, personId: relationship.personId });
    return { method: 'GET', params: { adjustmentId } };
  },
  anotherOrganization: response => expect(response.status).toBe(404),
  population: {
    capability: 'huvela.pay.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const adjustmentId = await arrangeRow(t.ctx, { legalEntityId: subject.legalEntityId, relationshipId: subject.relationshipId, personId: subject.personId });
      return { request: { method: 'GET', params: { adjustmentId } }, markers: [subject.relationshipId] };
    },
  },
  dataClasses: {
    capability: 'huvela.pay.view',
    classes: ['compensation'],
    fields: ['oldAmount', 'proposedAmount', 'explanation'],
    arrange: async (t, subject) => {
      const adjustmentId = await arrangeRow(t.ctx, { legalEntityId: subject.legalEntityId, relationshipId: subject.relationshipId, personId: subject.personId });
      return { request: { method: 'GET', params: { adjustmentId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/adjustments',
  route: listRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});
