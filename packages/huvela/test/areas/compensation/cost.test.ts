import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { budgetPlanLines, budgetVariance, compensationSettings, costSnapshots, loadingSettings, peopleCost, peopleCostScreen, registerCostSources, registerPayFacts, saveBudgetDraft, saveBudgetPlanFte, saveCompensationSettings, saveLoadingAssumption, submitBudget, takeSnapshot } from '../../../server/areas/compensation';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { register } from '../../../server/composition/compensation/cost';
import { checkMetricFixtures, evaluate, evaluateBoard } from '../../../server/kernel/analytics';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../server/kernel/time';
import { accessAdministrator, createTestContext, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { createProfile, grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { defaults as costDefaults } from '../../../server/areas/compensation/cost/defaults';
import { OPENED, placementFacts, placementStructure, testEstablishment } from '../people/placement';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { outboxEvent } from '../../../server/kernel/outbox/schema';

const day = LocalDate.parse;
const month = day('2025-02-01');
const period = { from: month, to: day('2025-02-28') };

async function world() {
  const t = await createTestContext({ permissions: 'all' });
  register();
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.people.view', 'huvela.people_cost.view', 'huvela.people_budget.manage', 'huvela.people_budget_plan.view', 'huvela.compensation.configure', 'huvela.insights.view'] });
  const [entity] = await testLegalEntities(t, 1);
  const { unitId, jobId } = await placementStructure(t);
  return { t, entity: entity!, unitId, jobId };
}

describe('compensation cost', () => {
  it('audits defaults, rejects foreign employers, and forbids lowering the disclosure minimum', async () => {
    const { t, entity } = await world();
    const other = await createTestContext({ permissions: 'all' });
    const [foreign] = await testLegalEntities(other, 1);
    const viewer = await t.asUser({ id: 'settings-viewer' }, { permissions: ['huvela.people_cost.view'] });
    const input = { overBudget: 'block' as const, minimum: 7, managerEntities: [entity], letter: { title: 'Annual review', introduction: '', closing: '' } };
    await expect(compensationSettings(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(saveCompensationSettings(t.ctx, { ...input, managerEntities: [foreign!] }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(t, { action: 'compensation.settings.saved', subject: { kind: 'compensation_setting' } },
      () => saveCompensationSettings(t.ctx, input, { expectedVersion: 0 }));
    await expect(saveCompensationSettings(t.ctx, { ...input, minimum: 6 }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await compensationSettings(t.ctx, {})).toMatchObject({ ...input, version: 1 });
    expect(await compensationSettings(other.ctx, {})).toMatchObject({ minimum: 5, version: 0, managerEntities: [] });
  });

  it('lets a no-pay planner edit FTE without reading or overwriting amounts', async () => {
    const { t, entity, unitId } = await world();
    const planner = await t.asUser({ id: 'planner' }, { permissions: ['huvela.people_budget_plan.view', 'huvela.people_budget_plan.manage'] });
    await grantFor(t, planner, { capabilities: ['huvela.people_budget_plan.view', 'huvela.people_budget_plan.manage'], dataClasses: [], legalEntityIds: [entity] });
    const line = { legalEntityId: entity, keyId: unitId, month, currency: 'EUR', plannedFte: '2', kind: 'existing' as const };
    const draft = await saveBudgetDraft(t.ctx, { year: 2025, name: 'Annual plan', axis: 'unit', lines: [{ ...line, amount: '5000' }, { ...line, month: day('2025-03-01'), amount: null }] });
    const [before] = await budgetPlanLines(planner.ctx, { versionId: draft.id });
    expect(before).not.toHaveProperty('amount');
    const edited = await saveBudgetPlanFte(planner.ctx, { versionId: draft.id, lineId: before!.id, plannedFte: '2.5' }, { expectedVersion: draft.version });
    expect(edited.line).toMatchObject({ plannedFte: '2.5' });
    expect(edited.line).not.toHaveProperty('amount');
    await expect(saveBudgetPlanFte(planner.ctx, { versionId: draft.id, lineId: before!.id, plannedFte: '3' }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(budgetVariance(planner.ctx, { versionId: draft.id, period })).rejects.toMatchObject({ code: 'no_permission' });
    const variance = await budgetVariance(t.ctx, { versionId: draft.id, period: { from: month, to: day('2025-03-31') } });
    expect(variance).toEqual(expect.arrayContaining([
      expect.objectContaining({ budget: '5000.00', plannedFte: '2.5' }),
      expect.objectContaining({ budget: null, budgetState: 'not_budgeted', plannedFte: '2', actualVariance: null }),
    ]));
  });

  it('does not move a frozen snapshot when an assumption changes and suppresses a one-person cell', async () => {
    const { t, entity, unitId, jobId } = await world();
    const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Lia Torres', givenNames: 'Lia', familyNames: 'Torres', birthDate: day('1990-03-04') } })).id;
    const facts = await placementFacts(t, entity, { assignment: { unitId, jobId }, work_setting: { establishmentId: await testEstablishment(t, entity), arrangement: 'on_site' } });
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40, fullTimeEquivalent: '1' }, facts });
    const relationshipId = drafted.relationship.id;
    await confirmRelationship(t.ctx, { relationshipId }, { expectedVersion: drafted.relationship.version });
    const undo = registerPayFacts({
      basePay: async () => new Map([[relationshipId, [{ from: month, to: null, currency: 'EUR', amount: '2800', basis: 'monthly', arrangement: 'fixed', movementId: null, reasonClass: null }]]]),
      referencePay: async () => new Map(),
    });
    const undoSources = registerCostSources({
      payrollActuals: async () => [{ relationshipId, ...period, amount: '3000', currency: 'EUR', component: 'payroll', pin: 'payroll-revision-1' }],
      leaveFacts: async (_ctx, { on }) => [{ relationshipId, from: on, to: on, amount: '450', currency: 'EUR', component: 'accrued_vacation', pin: 'fictional-leave' }],
    });
    try {
      const assumption = { legalEntityId: entity, from: OPENED, name: 'Planning rate', currency: 'EUR', rate: '0.1', fixedMonthly: '0', paymentsPerYear: 12 };
      await saveLoadingAssumption(t.ctx, assumption);
      expect(await loadingSettings(t.ctx, {})).toContainEqual(expect.objectContaining({ id: entity, assumption: expect.objectContaining({ name: assumption.name, rate: '0.1' }) }));
      const ungranted = await t.asUser({ id: 'ungranted-configurer' }, { permissions: ['huvela.compensation.configure'] });
      expect(await loadingSettings(ungranted.ctx, {})).toEqual([]);
      const criteria = { legalEntityId: entity, month, basis: 'contractual' as const };
      await expectAuditEvent(t, { action: 'compensation.cost.snapshot_taken' }, () => takeSnapshot(t.ctx, criteria));
      await takeSnapshot(t.ctx, { ...criteria, basis: 'actual' });
      const metrics = ['contractual_people_cost', 'actual_people_cost', 'contractual_cost_snapshot', 'actual_cost_snapshot', 'cost_per_fte', 'accrued_vacation_cost'].map(name => `compensation.${name}`);
      const checks = await checkMetricFixtures(t.ctx, { on: period.to, metrics });
      expect(checks).toHaveLength(metrics.length);
      expect(checks.filter(check => !check.matches)).toEqual([]);
      await saveLoadingAssumption(t.ctx, { ...assumption, rate: '0.2', reason: 'Correct planning rate' });
      const [reading] = await costSnapshots(t.ctx, criteria);
      expect(reading?.cells).toContainEqual(expect.objectContaining({ component: 'employer_loading', amount: '280.00' }));
      const evaluation = await evaluate(t.ctx, { metric: 'compensation.contractual_cost_snapshot', period, granularity: 'month', scope: { kind: 'legal_entity', id: entity } });
      expect(evaluation.cells[0]?.value).toBeCloseTo(3080);
      expect(await peopleCost(t.ctx, { period, population: { legalEntityId: entity }, groupBy: 'unit', basis: 'actual' })).toContainEqual(expect.objectContaining({ component: 'payroll', amount: '3000.00' }));
      const screenInput = { period, population: { legalEntityId: entity }, basis: 'actual' } as const;
      expect(await peopleCostScreen(t.ctx, { ...screenInput, groupBy: 'unit' })).toContainEqual(expect.objectContaining({ keyId: unitId, groupName: 'Grupo Teste' }));
      expect(await peopleCostScreen(t.ctx, { ...screenInput, groupBy: 'cost_centre' })).toContainEqual(expect.objectContaining({ groupName: 'Administração' }));
      expect(await peopleCostScreen(t.ctx, { ...screenInput, groupBy: 'organization' })).toContainEqual(expect.objectContaining({ keyId: null, groupName: expect.any(String) }));
      const viewer = await t.asUser({ id: 'cost-viewer' }, { permissions: ['huvela.people_cost.view'] });
      await seen(viewer);
      const admin = await accessAdministrator(t);
      const profile = await createProfile(admin.ctx, { name: 'Aggregate only', capabilities: ['huvela.people_cost.view'], aggregateEntitlements: ['huvela.people_cost.view'], dataClasses: [] });
      await grantAccess(admin.ctx, { userId: viewer.session.user.id, profileId: profile.id, legalEntityIds: [entity], reason: 'Test suppression' });
      const suppressed = await peopleCost(viewer.ctx, { period, population: { legalEntityId: entity }, groupBy: 'unit', basis: 'contractual' });
      expect(suppressed).toContainEqual(expect.objectContaining({ component: 'base_pay', status: 'unavailable', amount: null, pins: [] }));
      expect(await peopleCostScreen(viewer.ctx, { period, population: { legalEntityId: entity }, groupBy: 'unit', basis: 'contractual' })).toContainEqual(expect.objectContaining({ groupName: 'Grupo Teste', amount: null }));
      const date = today(viewer.ctx.clock, TimeZone.utc);
      const from = LocalDate.startOfMonth(date);
      const to = LocalDate.addDays(LocalDate.addMonths(from, 1), -1);
      await expect(peopleCost(viewer.ctx, { period: { from, to }, population: { legalEntityId: entity }, groupBy: 'unit', basis: 'contractual' })).rejects.toMatchObject({ code: 'invalid_input' });
      await expect(peopleCost(viewer.ctx, { period, population: { legalEntityId: entity }, groupBy: 'relationship', basis: 'contractual' })).rejects.toMatchObject({ code: 'no_access' });
    }
    finally {
      undo();
      undoSources();
    }
  });

  it('checks dominance and previous-month membership for aggregate-only cost readers', async () => {
    const { t, entity, unitId, jobId } = await world();
    const establishmentId = await testEstablishment(t, entity);
    const facts = await placementFacts(t, entity, { assignment: { unitId, jobId }, work_setting: { establishmentId, arrangement: 'on_site' } });
    const ids = [];
    for (const index of [0, 1, 2, 3, 4, 5]) {
      const { id: personId } = await createPerson(t.ctx, { civilIdentity: { legalName: `Person ${index}`, givenNames: 'Fixture', familyNames: 'Reader', birthDate: day('1990-03-04') } });
      const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: index === 5 ? month : day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts });
      await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
      ids.push(drafted.relationship.id);
    }
    const january = { from: day('2025-01-01'), to: day('2025-01-31') };
    const undo = registerCostSources({ payrollActuals: async () => ids.flatMap((relationshipId, index) => [january, period].flatMap(range => [
      { relationshipId, ...range, amount: index === 0 ? '900' : '10', currency: 'EUR', component: 'bonuses', pin: 'fictional-payroll' },
      { relationshipId, ...range, amount: '100', currency: 'EUR', component: 'payroll', pin: 'fictional-payroll' },
    ])) });
    try {
      const reader = await t.asUser({ id: 'disclosure-viewer' }, { permissions: ['huvela.people_cost.view', 'huvela.insights.view'] });
      await seen(reader);
      const admin = await accessAdministrator(t);
      const profile = await createProfile(admin.ctx, { name: 'Cost disclosure fixture', capabilities: ['huvela.people_cost.view'], aggregateEntitlements: ['huvela.people_cost.view'], dataClasses: [] });
      await grantAccess(admin.ctx, { userId: reader.session.user.id, profileId: profile.id, legalEntityIds: [entity], reason: 'Cost disclosure fixture' });
      const input = { period, population: { legalEntityId: entity }, basis: 'actual', groupBy: 'organization' } as const;
      const costPage = await peopleCost(reader.ctx, { ...input, groupBy: 'unit' });
      expect(await peopleCost(reader.ctx, input)).toEqual(expect.arrayContaining([
        expect.objectContaining({ component: 'bonuses', amount: null, reason: 'dominance' }),
        expect.objectContaining({ component: 'payroll', amount: null, reason: 'membership_change' }),
      ]));
      const { tiles } = await evaluateBoard(reader.ctx, { code: 'compensation.cost', on: period.to, scope: { kind: 'legal_entity', id: entity } });
      const tile = tiles.find(entry => entry.key === 'actual');
      expect(tile?.kind).toBe('released');
      const hidden = (tile?.kind === 'released' ? tile.cells.cells : []).filter(cell => cell.state === 'suppressed');
      expect(hidden.map(({ coordinates, reason, value }) => ({ unit: coordinates.unit, component: coordinates.component, reason, value }))).toEqual(
        costPage.filter(cell => cell.reason !== null).map(cell => ({ unit: cell.keyId, component: cell.component, reason: cell.reason, value: null })),
      );
      const snapshotInput = { legalEntityId: entity, basis: 'actual', groupBy: 'organization' } as const;
      await takeSnapshot(t.ctx, { ...snapshotInput, month: january.from });
      await takeSnapshot(t.ctx, { ...snapshotInput, month });
      const [snapshot] = await costSnapshots(reader.ctx, { ...snapshotInput, month });
      expect(snapshot?.cells).toEqual(await peopleCost(reader.ctx, input));
    }
    finally {
      undo();
    }
  });

  it('publishes an IDs-only event when the budget authority approves the frozen version', async () => {
    const { t, entity, unitId, jobId } = await world();
    const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Eva Lima', givenNames: 'Eva', familyNames: 'Lima', birthDate: day('1990-03-04') } })).id;
    const facts = await placementFacts(t, entity, { assignment: { unitId, jobId }, work_setting: { establishmentId: await testEstablishment(t, entity), arrangement: 'on_site' } });
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts });
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    const approver = await t.asUser({ id: 'budget-authority' }, { permissions: ['huvela.approvals.decide', 'huvela.compensation_planning.read'] });
    await linkFor(t, approver, personId);
    const admin = await accessAdministrator(t);
    registerDefaults('access', accessDefaults);
    registerDefaults('compensation', costDefaults);
    await ensureDefaults(t.ctx);
    const profile = (await listProfiles(admin.ctx, {})).find(row => row.key === 'administrator')!;
    await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, reason: 'Budget approval' });
    const draft = await saveBudgetDraft(t.ctx, { year: 2025, name: 'Annual plan', axis: 'unit', lines: [{ legalEntityId: entity, keyId: unitId, month, currency: 'EUR', plannedFte: '2', kind: 'existing', amount: '3000' }] });
    const submitted = await submitBudget(t.ctx, { versionId: draft.id }, { expectedVersion: draft.version });
    expect(submitted.state).toBe('in_approval');
    const caseId = submitted.approvalCaseId!;
    const state = await caseState(t.ctx, { caseId });
    await expectAuditEvent(t, { action: 'compensation.cost.budget_approved' }, () => decideCase(approver.ctx, { caseId, outcome: 'approved' }, { expectedVersion: state!.version }));
    const events = await t.db.select({ data: outboxEvent.data }).from(outboxEvent).where(and(eq(outboxEvent.subjectId, draft.id), eq(outboxEvent.type, 'compensation.peopleBudget.approved.v1')));
    expect(events).toEqual([{ data: { budgetId: draft.budgetId, versionId: draft.id } }]);
    await expect(saveBudgetDraft(t.ctx, { versionId: draft.id, year: 2025, name: 'Changed', axis: 'unit', lines: [{ legalEntityId: entity, keyId: unitId, month, currency: 'EUR', plannedFte: '4', kind: 'existing', amount: null }] }, { expectedVersion: submitted.version + 1 })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const undo = registerCostSources({ payrollActuals: async () => [{ relationshipId: drafted.relationship.id, ...period, amount: '3400', currency: 'EUR', component: 'payroll', pin: 'fictional-payroll' }] });
    try {
      const { tiles } = await evaluateBoard(t.ctx, { code: 'compensation.cost', on: period.to });
      const budget = tiles.find(tile => tile.key === 'budget');
      expect(budget?.kind === 'released' ? budget.cells.cells : []).toEqual([
        expect.objectContaining({ state: 'value', value: 400, coordinates: expect.objectContaining({ unit: unitId, currency: 'EUR' }) }),
      ]);
    }
    finally {
      undo();
    }
  });
});
