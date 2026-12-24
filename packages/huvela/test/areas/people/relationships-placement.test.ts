/**
 * Operation group `relationships/placement` of the `people` area through its entry point: the four
 * fact groups a hire now requires and writes in one transaction (work setting, assignment, Cost
 * Allocation, Reporting Line), their typed refusals, the default Cost Allocation copied from the
 * unit, a later Movement changing them, `org`'s closing checks answered by the usage port, the work
 * setting `structure.employmentContext` reads, the screen read and the people list, the access
 * cases as data, the Processing Registry and the demo.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelRelationship, confirmRelationship, createPerson, draftRelationship, facts, listPeople, managerCandidates, placementOf, placementPeoplePort,
  relationshipsPeoplePort,
} from '../../../server/areas/people';
import { type FactGroup, registerFactGroup } from '../../../server/areas/people/ports';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { privacy } from '../../../server/areas/people/relationships/core/privacy';
import { assignmentGroup, costAllocationGroup, reportingLineGroup, workSettingGroup } from '../../../server/areas/people/relationships/placement/fact-groups';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { peopleAssignment, peopleCostAllocation, peopleReportingLine, peopleWorkSetting } from '../../../server/areas/people/relationships/placement/schema';
import { closeUnit, deactivateJob, saveCostCentre, saveJob, saveUnit } from '../../../server/areas/org';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { createEstablishment, employmentContext } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import placementRoute from '../../../server/api/huvela/ui/people/persons/[personId]/placement.get';
import managersRoute from '../../../server/api/huvela/ui/people/relationships/managers.get';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, testLegalEntities,
} from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from './placement';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const GROUPS = ['work_setting', 'assignment', 'cost_allocation', 'reporting_line'];
let names = 0;

async function specialist(): Promise<{ t: TestContext; first: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: PEOPLE });
  const [first, second] = await testLegalEntities(t, 2);
  return { t, first: first!, second: second! };
}

async function person(t: TestContext): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `Ana Ribeiro ${names}`, givenNames: 'Ana', familyNames: `Ribeiro ${names}`, birthDate: day('1990-05-02') } })).id;
}

/** Drafts and confirms a relationship placed with `facts` (default: the test structure). */
async function hire(t: TestContext, input: { legalEntityId: Id; start: string; kind?: 'employee' | 'intern' | 'officer'; personId?: Id; facts?: Record<string, unknown> }): Promise<{ id: Id; personId: Id; movementId: Id }> {
  const personId = input.personId ?? await person(t);
  const contractTerms = input.kind === 'intern' ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31') } : {};
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: input.kind ?? 'employee', start: day(input.start), contractTerms, facts: input.facts ?? await placementFacts(t, input.legalEntityId) });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, movementId: confirmed.movementId };
}

/** A later Movement of a relationship through the Movement core (the Movement lifecycle is built on the same functions). */
const moveRelationship = defineCommand('test.placementMove35', async (ctx, input: { relationshipId: Id; personId: Id; legalEntityId: Id; type: MovementType; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const subject = { id: input.relationshipId, personId: input.personId, legalEntityId: input.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  return applyMovement(ctx, movement, subject);
});

/** A unit under the test structure's root. */
async function childUnit(t: TestContext, name: string, extra: { legalEntityId?: Id; defaultCostCentreId?: Id | null } = {}) {
  const structure = await placementStructure(t);
  return saveUnit(t.ctx, { name, parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED, ...extra });
}

const findingsOf = async (t: TestContext, legalEntityId: Id, replace: Record<string, unknown>, start = '2026-07-01') =>
  (await draftRelationship(t.ctx, { personId: await person(t), legalEntityId, kind: 'employee', start: day(start), contractTerms: {}, facts: await placementFacts(t, legalEntityId, replace) })).findings;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a hire places the person', () => {
  it('requires the four groups, and writes them with the hire in one transaction, the hire Movement as their origin', async () => {
    const { t, first } = await specialist();
    const structure = await placementStructure(t);
    const establishmentId = await testEstablishment(t, first);
    const personId = await person(t);
    const without = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {} });
    expect(without.findings.filter(finding => GROUPS.includes(finding.group)).map(finding => [finding.group, finding.labelKey])).toEqual(
      GROUPS.map(group => [group, 'huvela.people.relationships_core.errors.group_required']),
    );

    const split = await saveCostCentre(t.ctx, { code: 'CC-OPS', name: 'Operações', legalEntityId: first, activeFrom: OPENED });
    const drafted = await draftRelationship(t.ctx, {
      personId,
      legalEntityId: first,
      kind: 'employee',
      start: day('2026-12-01'),
      contractTerms: {},
      facts: await placementFacts(t, first, {
        assignment: { unitId: structure.unitId, jobId: structure.jobId, functionJobId: structure.functionJobId },
        cost_allocation: { shares: [{ costCentreId: structure.costCentreId, share: '0.60' }, { costCentreId: split.id, share: 0.4 }] },
        work_setting: { establishmentId, arrangement: 'hybrid' },
      }),
    });
    expect(drafted.findings).toEqual([]);
    const confirmed = await expectAuditEvent(t, { action: 'people.assignment.changed', subject: { kind: 'employment_relationship', id: drafted.relationship.id, personId } },
      () => confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 }));
    const actions = (await auditEventsOf(t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['people.work_setting.changed', 'people.assignment.changed', 'people.cost_allocation.changed', 'people.reporting_line.changed']));

    const read = await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day('2027-01-10') });
    expect(read.groups).toMatchObject({
      work_setting: { state: 'known', from: '2026-12-01', value: { establishmentId, workLocationId: null, arrangement: 'hybrid', packData: {} }, origin: { movementId: confirmed.movementId } },
      assignment: { state: 'known', value: { unitId: structure.unitId, jobId: structure.jobId, functionJobId: structure.functionJobId, positionId: null }, origin: { movementId: confirmed.movementId } },
      cost_allocation: { state: 'known', value: { shares: [{ costCentreId: structure.costCentreId, share: '0.6' }, { costCentreId: split.id, share: '0.4' }] } },
      reporting_line: { state: 'known', value: { mode: 'unit_head', managerRelationshipId: null, dottedLineIds: [] } },
    });
    expect((await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-11-30') })).groups.assignment).toMatchObject({ state: 'unknown', knownFrom: '2026-12-01' });
  });

  it('copies the unit\'s default Cost Centre when the hire sends none, and a later change of that default never rewrites it', async () => {
    const { t, first } = await specialist();
    const structure = await placementStructure(t);
    const other = await saveCostCentre(t.ctx, { code: 'CC-NEW', name: 'Novo', activeFrom: OPENED });
    const sales = await childUnit(t, 'Vendas', { defaultCostCentreId: structure.costCentreId });
    const { id } = await hire(t, { legalEntityId: first, start: '2025-01-02', facts: await placementFacts(t, first, { assignment: { unitId: sales.id, jobId: structure.jobId } }) });
    await saveUnit(t.ctx, { id: sales.id, name: 'Vendas', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: other.id, validFrom: day('2026-01-01') }, { expectedVersion: sales.version });
    const allocation = (await facts(t.ctx, { relationshipId: id, date: day('2026-06-01') })).groups.cost_allocation;
    expect(allocation).toMatchObject({ state: 'known', value: { shares: [{ costCentreId: structure.costCentreId, share: '1' }] } });
  });

  it('writes nothing when one group fails to apply', async () => {
    const { t, first } = await specialist();
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) });
    vi.spyOn(reportingLineGroup, 'apply').mockRejectedValueOnce(new Error('line store unavailable'));
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 })).rejects.toThrow('line store unavailable');
    const read = await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-02') });
    expect(GROUPS.map(group => read.groups[group]?.state)).toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('typed refusals', () => {
  it('refuses an Establishment of another Legal Entity', async () => {
    const { t, first, second } = await specialist();
    const elsewhere = await testEstablishment(t, second);
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'employee', start: day('2026-07-01'), contractTerms: {}, facts: await placementFacts(t, first, { work_setting: { establishmentId: elsewhere } }) });
    expect(drafted.findings).toEqual([expect.objectContaining({ severity: 'error', group: 'work_setting', field: ['establishmentId'], labelKey: 'huvela.structure.errors.establishment_of_another_legal_entity' })]);
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'hire_has_findings', issues: [{ path: ['work_setting', 'establishmentId'] }] } });
    expect(await findingsOf(t, first, { work_setting: {} })).toEqual([expect.objectContaining({ field: ['establishmentId'], labelKey: 'huvela.people.relationships_placement.errors.establishment_required' })]);
  });

  it('refuses a unit closed on the effective date or closing while the row would hold, and a Job or Function that does not fit', async () => {
    const { t, first, second } = await specialist();
    const structure = await placementStructure(t);
    const closed = await childUnit(t, 'Antiga');
    await closeUnit(t.ctx, { id: closed.id, on: day('2026-06-01') }, { expectedVersion: closed.version });
    const closing = await childUnit(t, 'Temporária');
    await closeUnit(t.ctx, { id: closing.id, on: day('2027-01-01') }, { expectedVersion: closing.version });
    const lisbon = await childUnit(t, 'Lisboa', { legalEntityId: second });
    const plain = await saveJob(t.ctx, { code: 'ADM-01', title: 'Assistente', validFrom: OPENED });
    const keyOf = (findings: readonly { labelKey: string }[]) => findings.map(finding => finding.labelKey.replace('huvela.people.relationships_placement.errors.', ''));
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: closed.id, jobId: structure.jobId } }))).toEqual(['unit_not_valid']);
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: closing.id, jobId: structure.jobId } }))).toEqual(['unit_ends_during']);
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: lisbon.id, jobId: structure.jobId } }))).toEqual(['unit_other_legal_entity']);
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: structure.unitId, jobId: structure.jobId, functionJobId: plain.id } }))).toEqual(['function_not_usable_as_function']);
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: structure.unitId, jobId: structure.jobId, functionJobId: structure.jobId } }))).toEqual(['function_same_as_job']);
    expect(keyOf(await findingsOf(t, first, { assignment: { unitId: structure.unitId } }))).toEqual(['job_required']);
  });

  it('refuses a Cost Centre of another Legal Entity and shares that do not add up to 1', async () => {
    const { t, first, second } = await specialist();
    const structure = await placementStructure(t);
    const foreign = await saveCostCentre(t.ctx, { code: 'CC-LIS', name: 'Lisboa', legalEntityId: second, activeFrom: OPENED });
    expect(await findingsOf(t, first, { cost_allocation: { shares: [{ costCentreId: foreign.id, share: '1' }] } }))
      .toEqual([expect.objectContaining({ group: 'cost_allocation', field: ['shares', '0'], labelKey: 'huvela.people.relationships_placement.errors.cost_centre_other_legal_entity' })]);
    expect(await findingsOf(t, first, { cost_allocation: { shares: [{ costCentreId: structure.costCentreId, share: '0.5' }] } }))
      .toEqual([expect.objectContaining({ field: ['shares'], labelKey: 'huvela.people.relationships_placement.errors.allocation_sum_not_one' })]);
    const bare = await childUnit(t, 'Sem centro', { defaultCostCentreId: null });
    expect(await findingsOf(t, first, { assignment: { unitId: bare.id, jobId: structure.jobId } }))
      .toEqual([expect.objectContaining({ group: 'cost_allocation', labelKey: 'huvela.people.relationships_placement.errors.allocation_no_default' })]);
  });

  it('refuses a manager who may not manage, the person themselves, and one not yet in force; accepts one of another Legal Entity', async () => {
    const { t, first, second } = await specialist();
    const intern = await hire(t, { legalEntityId: first, start: '2025-01-02', kind: 'intern' });
    const boss = await hire(t, { legalEntityId: second, start: '2024-01-02' });
    const later = await hire(t, { legalEntityId: first, start: '2027-01-04' });
    const line = (managerRelationshipId: Id) => ({ reporting_line: { mode: 'explicit', managerRelationshipId } });
    expect(await findingsOf(t, first, line(intern.id))).toEqual([expect.objectContaining({ group: 'reporting_line', field: ['managerRelationshipId'], labelKey: 'huvela.people.relationships_placement.errors.manager_may_not_manage' })]);
    expect(await findingsOf(t, first, line(later.id))).toEqual([expect.objectContaining({ labelKey: 'huvela.people.relationships_placement.errors.manager_not_in_force' })]);
    expect(await findingsOf(t, first, line(boss.id))).toEqual([]);
    const drafted = await draftRelationship(t.ctx, { personId: boss.personId, legalEntityId: first, kind: 'employee', start: day('2026-07-01'), contractTerms: {}, facts: await placementFacts(t, first, line(boss.id)) });
    expect(drafted.findings).toEqual([expect.objectContaining({ labelKey: 'huvela.people.relationships_placement.errors.manager_is_self' })]);
    expect(await findingsOf(t, first, { reporting_line: { mode: 'explicit' } })).toEqual([expect.objectContaining({ labelKey: 'huvela.people.relationships_placement.errors.manager_required' })]);
  });
});

describe('a later Movement', () => {
  it('changes a group from its date, keeps the history, and publishes a management change when the line changes', async () => {
    const { t, first, second } = await specialist();
    const boss = await hire(t, { legalEntityId: second, start: '2020-01-02' });
    const { id, personId } = await hire(t, { legalEntityId: first, start: '2025-01-02' });
    await moveRelationship(t.ctx, { relationshipId: id, personId, legalEntityId: first, type: 'reporting_change', effectiveDate: day('2026-03-01'), changes: { reporting_line: { managerRelationshipId: boss.id, dottedLineIds: [] } } });
    expect((await facts(t.ctx, { relationshipId: id, date: day('2026-02-28') })).groups.reporting_line).toMatchObject({ value: { mode: 'unit_head' } });
    expect((await facts(t.ctx, { relationshipId: id, date: day('2026-03-01') })).groups.reporting_line).toMatchObject({ value: { mode: 'explicit', managerRelationshipId: boss.id } });
    const [event] = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.management.changed.v1')));
    expect(event!.data).toEqual({ effectiveDate: '2026-03-01', relationshipIds: [id] });
  });
});

describe('org closing checks', () => {
  it('refuses to close a unit, deactivate a Job or a Cost Centre that a future assignment or allocation points at, until it is cancelled', async () => {
    const { t, first } = await specialist();
    const structure = await placementStructure(t);
    const sales = await childUnit(t, 'Vendas');
    const job = await saveJob(t.ctx, { code: 'VEN-01', title: 'Vendedor', validFrom: OPENED });
    const centre = await saveCostCentre(t.ctx, { code: 'CC-VEN', name: 'Vendas', activeFrom: OPENED });
    const { id } = await hire(t, { legalEntityId: first, start: '2027-03-01', facts: await placementFacts(t, first, { assignment: { unitId: sales.id, jobId: job.id }, cost_allocation: { shares: [{ costCentreId: centre.id, share: '1' }] } }) });
    await expect(closeUnit(t.ctx, { id: sales.id, on: day('2026-12-01') }, { expectedVersion: sales.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'unit_in_use', usage: [{ labelKey: 'huvela.people.relationships_placement.usage.assignments', count: 1 }] } });
    await expect(deactivateJob(t.ctx, { id: job.id, on: day('2026-12-01') }, { expectedVersion: job.version })).rejects.toMatchObject({ details: { rule: 'job_in_use' } });
    await expect(saveCostCentre(t.ctx, { id: centre.id, code: 'CC-VEN', name: 'Vendas', activeFrom: OPENED, activeUntil: day('2026-12-01') }, { expectedVersion: centre.version }))
      .rejects.toMatchObject({ details: { rule: 'cost_centre_in_use' } });
    expect(structure.unitId).not.toBe(sales.id);
    await cancelRelationship(t.ctx, { relationshipId: id, reason: 'Não iniciou' }, { expectedVersion: 2 });
    await expect(closeUnit(t.ctx, { id: sales.id, on: day('2026-12-01') }, { expectedVersion: sales.version })).resolves.toMatchObject({ id: sales.id });
  });
});

describe('the work setting of the employment context', () => {
  it('reads the Establishment before and after a later row, and unknown before the first row', async () => {
    const { t, first } = await specialist();
    vi.spyOn(t.people, 'employment').mockImplementation(relationshipsPeoplePort.employment);
    vi.spyOn(t.people, 'workSetting').mockImplementation(placementPeoplePort.workSetting);
    const head = await testEstablishment(t, first);
    const branch = await createEstablishment(t.ctx, { legalEntityId: first, registrationNumber: '599999001', openedOn: OPENED, name: 'Filial' });
    const { id, personId } = await hire(t, { legalEntityId: first, start: '2025-01-02' });
    await moveRelationship(t.ctx, { relationshipId: id, personId, legalEntityId: first, type: 'transfer', effectiveDate: day('2026-03-01'), changes: { work_setting: { establishmentId: branch.id, arrangement: 'remote' } } });
    expect(await employmentContext(t.ctx, { relationshipId: id, date: day('2025-06-01') })).toMatchObject({ establishment: { id: head }, arrangement: 'on_site' });
    expect(await employmentContext(t.ctx, { relationshipId: id, date: day('2026-06-01') })).toMatchObject({ establishment: { id: branch.id }, arrangement: 'remote' });
    await expect(employmentContext(t.ctx, { relationshipId: id, date: day('2024-06-01') })).rejects.toMatchObject({ details: { rule: 'not_in_force' } });

    // A relationship recorded before the placement groups (as an import's Opening State would be): unknown until its first row.
    const groups = [workSettingGroup, assignmentGroup, costAllocationGroup, reportingLineGroup] as unknown as readonly FactGroup[];
    groups.forEach(group => registerFactGroup(group)());
    let older: { id: Id; personId: Id } | null = null;
    try {
      const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'employee', start: day('2024-01-02'), contractTerms: {}, facts: { 'base_pay': { amount: '3500.00', payUnit: 'monthly' }, 'worktime.arrangement': {} } });
      await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
      older = { id: drafted.relationship.id, personId: drafted.relationship.personId };
    }
    finally {
      groups.forEach(group => registerFactGroup(group));
    }
    if (!older) throw new Error('the older relationship was not hired');
    await moveRelationship(t.ctx, { relationshipId: older.id, personId: older.personId, legalEntityId: first, type: 'transfer', effectiveDate: day('2026-03-01'), changes: { work_setting: { establishmentId: head } } });
    expect(await employmentContext(t.ctx, { relationshipId: older.id, date: day('2025-06-01') })).toMatchObject({ establishment: 'unknown', workLocation: 'unknown', arrangement: 'unknown', timeZone: { fallback: true } });
    expect(await employmentContext(t.ctx, { relationshipId: older.id, date: day('2026-06-01') })).toMatchObject({ establishment: { id: head } });
    const unitsOf = defineQuery('test.unitsOf35', async ctx => placementPeoplePort.unitsOf(ctx, { relationshipId: id, on: day('2026-06-01') }));
    expect(await unitsOf(t.ctx, {})).toEqual([(await placementStructure(t)).unitId]);
  });
});

describe('screens and the people list', () => {
  it('shows each group with what holds, what is scheduled and what held, and a draft\'s proposal', async () => {
    const { t, first } = await specialist();
    const structure = await placementStructure(t);
    const sales = await childUnit(t, 'Vendas');
    const { id, personId } = await hire(t, { legalEntityId: first, start: '2025-01-02' });
    await moveRelationship(t.ctx, { relationshipId: id, personId, legalEntityId: first, type: 'transfer', effectiveDate: day('2027-02-01'), changes: { assignment: { unitId: sales.id, jobId: structure.jobId } } });
    const draft = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'officer', start: day('2027-01-04'), contractTerms: {}, facts: await placementFacts(t, first) });
    const view = await placementOf(t.ctx, { personId, on: day('2026-11-14') });
    const current = view.relationships.find(item => item.id === id)!;
    expect(current.assignment).toMatchObject({
      current: { from: '2025-01-02', to: '2027-02-01', value: { unit: { label: 'Grupo Teste' }, job: { label: 'Analista', code: 'ANA-01' }, function: null } },
      upcoming: [{ from: '2027-02-01', value: { unit: { label: 'Vendas' } } }],
      past: [],
    });
    expect(current.workSetting?.current?.value).toMatchObject({ establishment: { label: expect.stringContaining('Sede') }, workLocation: null, arrangement: 'on_site' });
    expect(current.costAllocation?.current?.value).toEqual({ shares: [{ costCentre: { id: structure.costCentreId, label: 'Administração', code: 'CC-ADM' }, share: '1' }] });
    expect(current.reportingLine?.current?.value).toEqual({ mode: 'unit_head', manager: null, dottedLines: [] });
    expect(current.draft).toBeNull();
    const proposed = view.relationships.find(item => item.id === draft.relationship.id)!;
    expect(proposed.draft).toMatchObject({ assignment: { unit: { label: 'Grupo Teste' } }, costAllocation: { shares: [{ share: '1' }] }, reportingLine: { mode: 'unit_head' } });
    expect((await placementOf(t.ctx, { personId, on: day('2027-03-01') })).relationships.find(item => item.id === id)!.assignment!.past).toHaveLength(1);
  });

  it('filters the people list by unit (with the units below), Job, Establishment and Cost Centre, one or several of each, and shows the columns', async () => {
    const { t, first, second } = await specialist();
    const structure = await placementStructure(t);
    const sales = await childUnit(t, 'Vendas');
    const seller = await saveJob(t.ctx, { code: 'VEN-01', title: 'Vendedor', validFrom: OPENED });
    const boss = await hire(t, { legalEntityId: first, start: '2020-01-02' });
    const inSales = await hire(t, {
      legalEntityId: first,
      start: '2024-01-02',
      facts: await placementFacts(t, first, { assignment: { unitId: sales.id, jobId: seller.id }, reporting_line: { mode: 'explicit', managerRelationshipId: boss.id } }),
    });
    const elsewhere = await hire(t, { legalEntityId: second, start: '2024-01-02' });
    const ids = async (filters: Record<string, string>) => (await listPeople(t.ctx, { filters })).items.map(item => item.id).sort();
    expect(await ids({ 'relationships-placement.unit': sales.id })).toEqual([inSales.personId]);
    expect(await ids({ 'relationships-placement.unit': structure.unitId })).toEqual([boss.personId, inSales.personId, elsewhere.personId].sort());
    expect(await ids({ 'relationships-placement.job': seller.id })).toEqual([inSales.personId]);
    expect(await ids({ 'relationships-placement.establishment': await testEstablishment(t, second) })).toEqual([elsewhere.personId]);
    expect(await ids({ 'relationships-placement.cost_centre': structure.costCentreId })).toEqual([boss.personId, inSales.personId, elsewhere.personId].sort());
    expect(await ids({ 'relationships-placement.unit': 'not-an-id' })).toEqual([]);
    expect(await ids({ 'relationships-placement.unit': `${sales.id},not-an-id` })).toEqual([inSales.personId]);
    expect(await ids({ 'relationships-placement.establishment': `${await testEstablishment(t, first)},${await testEstablishment(t, second)}` })).toEqual([boss.personId, inSales.personId, elsewhere.personId].sort());
    const row = (await listPeople(t.ctx, { filters: { 'relationships-placement.unit': sales.id } })).items[0]!;
    expect(row.columns['relationships-placement.unit']).toEqual([expect.objectContaining({ relationshipId: inSales.id, unit: expect.objectContaining({ label: 'Vendas' }), job: expect.objectContaining({ label: 'Vendedor' }) })]);
    expect(row.columns['relationships-placement.manager']).toEqual([expect.objectContaining({ manager: { mode: 'explicit', manager: expect.objectContaining({ id: boss.id }) } })]);
  });

  it('offers as managers only active relationships allowed to manage', async () => {
    const { t, first } = await specialist();
    const manager = await hire(t, { legalEntityId: first, start: '2020-01-02' });
    await hire(t, { legalEntityId: first, start: '2025-01-02', kind: 'intern' });
    const found = await managerCandidates(t.ctx, { text: 'Ana Ribeiro', on: day('2026-11-14') });
    expect(found.items.map(item => item.relationshipId)).toEqual([manager.id]);
    expect(found.items[0]).toMatchObject({ job: 'Analista', legalEntity: expect.any(String) });
  });
});

describe('access cases', () => {
  it('a viewer without employment sees the unit, the Job and the Reporting Line, and no work setting, Cost Allocation or Function', async () => {
    const { t, first } = await specialist();
    const { personId } = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    const directory = await t.asUser({ id: 'viewer-directory' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, directory, { capabilities: PEOPLE, dataClasses: ['directory', 'personal_identity'] });
    const [seen] = (await placementOf(directory.ctx, { personId })).relationships;
    expect(Object.keys(seen!).sort()).toEqual(['assignment', 'draft', 'id', 'reportingLine']);
    expect(Object.keys(seen!.assignment!.current!.value).sort()).toEqual(['job', 'unit']);
    const outside = await t.asUser({ id: 'viewer-outside' }, { permissions: ['huvela.people.view'] });
    const [other] = await testLegalEntities(t, 1);
    await grantFor(t, outside, { capabilities: PEOPLE, legalEntityIds: [other!] });
    expect((await placementOf(outside.ctx, { personId })).relationships).toEqual([]);
  });
});

describe('the Processing Registry', () => {
  it('extends the personnel record to the four groups, exported beside each relationship', async () => {
    const { t, first } = await specialist();
    const { personId } = await hire(t, { legalEntityId: first, start: '2025-01-02' });
    const [record] = privacy;
    expect(record.tables).toEqual(expect.arrayContaining([peopleWorkSetting, peopleAssignment, peopleCostAllocation, peopleReportingLine]));
    const exported = defineQuery('test.exportPlacement35', async ctx => record.export(ctx, personId));
    expect(await exported(t.ctx, {})).toEqual([expect.objectContaining({
      workSetting: [expect.objectContaining({ arrangement: 'on_site' })],
      assignment: [expect.objectContaining({ validFrom: '2025-01-02' })],
      costAllocation: [expect.objectContaining({ shares: [expect.objectContaining({ share: '1' })] })],
      reportingLine: [expect.objectContaining({ mode: 'unit_head' })],
    })]);
  });
});

describe('the demo', () => {
  it('places every story relationship, splits the payroll analyst 60/40, names managers beside unit heads and draws the dotted line', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
      ],
    });
    const assigned = await t.db.select().from(peopleAssignment).where(eq(peopleAssignment.organizationId, t.organization.id));
    const lines = await t.db.select().from(peopleReportingLine).where(eq(peopleReportingLine.organizationId, t.organization.id));
    const allocations = await t.db.select().from(peopleCostAllocation).where(eq(peopleCostAllocation.organizationId, t.organization.id));
    expect(assigned.length).toBeGreaterThanOrEqual(50);
    // Every employee with an Assignment has a Reporting Line; a contractor or external worker may
    // hold an Assignment but never a Reporting Line. A relationship can hold several rows.
    const kinds = new Map((await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id))).map(row => [row.id, row.kind]));
    const reportable = new Set(assigned.map(row => row.relationshipId).filter(id => !['contractor', 'external_worker'].includes(kinds.get(id) ?? '')));
    expect(new Set(lines.map(line => line.relationshipId))).toEqual(reportable);
    expect(new Set(lines.map(line => line.mode))).toEqual(new Set(['unit_head', 'explicit']));
    expect(allocations.filter(row => row.shares.length > 1).map(row => row.shares.map(share => share.share))).toEqual([['0.6', '0.4']]);
    expect(lines.filter(line => line.dottedLineIds.length > 0)).toHaveLength(1);
    expect(assigned.some(row => row.functionJobId !== null)).toBe(true);
    expect(story.cases.costSplit).toBe('relationship:payroll-analyst');
  }, 120_000);
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/placement',
  route: placementRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const { personId } = await hire(t, { legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', params: { personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const placed = await hire(t, { legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId: placed.personId } }, markers: [placed.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['employment'],
    fields: ['workSetting', 'costAllocation', 'function'],
    arrange: async (t, subject) => {
      const placed = await hire(t, { legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId: placed.personId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/placement without directory',
  route: placementRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const { personId } = await hire(t, { legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', params: { personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['directory'],
    fields: ['assignment', 'reportingLine'],
    arrange: async (t, subject) => {
      const placed = await hire(t, { legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId: placed.personId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/relationships/managers',
  route: managersRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    await hire(t, { legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', query: { text: 'Ana Ribeiro' } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
});
