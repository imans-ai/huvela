import { expect, it, vi } from 'vitest';
import { saveBudgetDraft, submitBudget } from '../../../server/areas/compensation';
import { PLAN_VIEW, WORKFORCE_VIEW, capacityFor, createPlannedPositions, planCard, workforceBridge } from '../../../server/areas/insights';
import { setPositionManagement } from '../../../server/areas/org';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { accessAdministrator, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts, placementStructure, testEstablishment } from '../people/placement';

it('compares real month-end FTE with an approved, amount-free plan and creates each Position once', async () => {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.people_budget.manage', PLAN_VIEW, WORKFORCE_VIEW, 'huvela.org.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const { unitId, jobId } = await placementStructure(t);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  const month = LocalDate.parse('2026-11-01');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Eva Lima', givenNames: 'Eva', familyNames: 'Lima', birthDate: LocalDate.parse('1990-03-04') } });
  const facts = await placementFacts(t, legalEntityId!, { assignment: { unitId, jobId }, work_setting: { establishmentId, arrangement: 'on_site' } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: legalEntityId!, kind: 'employee', start: LocalDate.parse('2025-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 20, fullTimeEquivalent: '0.5' }, facts });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  const approver = await t.asUser({ id: 'bridge-budget-authority' }, { permissions: ['huvela.approvals.decide', 'huvela.compensation_planning.read'] });
  await linkFor(t, approver, person.id);
  const admin = await accessAdministrator(t);
  registerDefaults('access', accessDefaults);
  await ensureDefaults(t.ctx);
  const profile = (await listProfiles(admin.ctx, {})).find(row => row.key === 'administrator')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, reason: 'Budget approval' });
  const line = { legalEntityId: legalEntityId!, keyId: unitId, month, currency: 'EUR', jobId };
  const draft = await saveBudgetDraft(t.ctx, { year: 2026, name: 'Annual plan', axis: 'unit', lines: [
    { ...line, plannedFte: '1', kind: 'existing', amount: '42500' },
    { ...line, plannedFte: '1', kind: 'addition', amount: null },
    { ...line, plannedFte: '0.25', kind: 'reduction', amount: null },
  ] });
  const submitted = await submitBudget(t.ctx, { versionId: draft.id }, { expectedVersion: draft.version });
  const caseId = submitted.approvalCaseId!;
  const state = await caseState(t.ctx, { caseId });
  await decideCase(approver.ctx, { caseId, outcome: 'approved' }, { expectedVersion: state!.version });
  const reader = await t.asUser({ id: 'bridge-no-pay' }, { permissions: [PLAN_VIEW, WORKFORCE_VIEW] });
  await grantFor(t, reader, { capabilities: [PLAN_VIEW, WORKFORCE_VIEW], dataClasses: [], legalEntityIds: [legalEntityId!] });
  const criteria = { month, scope: { kind: 'legal_entity', id: legalEntityId! } } as const;
  const bridge = await workforceBridge(reader.ctx, criteria);
  expect(bridge.versionId).toBe(draft.id);
  expect(bridge.rows).toMatchObject([{ keyId: unitId, plan: '1.75', actual: '0.5', committed: '0', arriving: '0', openToHire: '1.25', headcount: 1 }]);
  expect(JSON.stringify(bridge)).not.toContain('42500');
  expect(await planCard(reader.ctx, {})).toMatchObject({ planned: '1.75', actual: null });
  await expect(workforceBridge(reader.ctx, { ...criteria, scope: { kind: 'organization' } })).rejects.toMatchObject({ code: 'no_access' });
  const request = { legalEntityId: legalEntityId!, unitId, costCentreId: null, on: month, fte: '1' };
  expect(await capacityFor(reader.ctx, request)).toEqual({ status: 'within', planVersion: draft.id });
  expect(await capacityFor(reader.ctx, { ...request, fte: '1.5' })).toEqual({ status: 'exceeds', planVersion: draft.id });
  expect(await capacityFor(reader.ctx, { ...request, on: LocalDate.addMonths(month, 1) })).toEqual({ status: 'no_plan', planVersion: draft.id });
  await setPositionManagement(t.ctx, { enabled: true });
  const positionLines = (await workforceBridge(t.ctx, criteria)).positionLines;
  expect(positionLines).toHaveLength(1);
  const args = { ...criteria, versionId: draft.id, lineIds: positionLines.map(item => item.id) };
  const created = await createPlannedPositions(t.ctx, args);
  expect(created.created).toBe(1);
  expect(await createPlannedPositions(t.ctx, args)).toEqual({ created: 0, positionIds: created.positionIds });
}, 60_000);
