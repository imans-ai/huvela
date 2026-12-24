/**
 * The hooks other areas put on Movements (ADR 0175) through the area's entry
 * point: a registered review's warnings on the proposal, never blocking; a registered guard
 * refusing a Movement until it holds, and letting a Correction, an import and the termination half
 * of a transfer between Legal Entities through; the origin stored and returned; the termination's
 * facts `modality`, `initiator` and `protection` driving a route condition; and `pay_placement`
 * under `may` on the four types that may carry it.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type MovementGuard, type ProposedMovement, chainOf, confirmRelationship, correctMovement, createPerson, draftRelationship, listMovements, movementConsequence,
  movementDetail, peoplePortAdapter, proposeMovement, registerMovementGuard, registerMovementReview, requestTermination, submitMovement, transferToEntity,
} from '../../../server/areas/people';
import type { FactGroup } from '../../../server/areas/people/ports';
import { saveUnit } from '../../../server/areas/org';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { caseState, decideCase, pendingApprovals, publishRouteVariant } from '../../../server/kernel/approvals';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { MOVEMENT_TYPE_TABLE } from '../../../server/areas/people/relationships/core/domain/movement-types';
import { TEST_NOW, type TestContext, accessAdministrator, createTestContext, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { placementFacts, placementStructure, replaceFactGroup, testEstablishment } from './placement';

// This file installs its own termination guard to exercise the hook contract.
vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) cleanups.pop()!();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; managerId?: Id; name: string }): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${input.name} Prado ${names}`, givenNames: input.name, familyNames: `Prado ${names}`, birthDate: day('1990-05-17') } })).id;
  const facts = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts,
  });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

interface World {
  readonly t: TestContext;
  readonly first: Id;
  readonly second: Id;
  readonly approver: TestContext;
  readonly report: Hired;
  /** The report's line manager, who may decide approvals. */
  readonly manager: TestContext;
  readonly unitId: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Expedição', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const boss = await hire(t, { legalEntityId: first!, name: 'Marta' });
  const report = await hire(t, { legalEntityId: first!, managerId: boss.id, name: 'Rui' });
  const holder = await hire(t, { legalEntityId: first!, name: 'Helena' });
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, holder.personId);
  const admin = await accessAdministrator(t);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  const manager = await t.asUser({ id: 'boss', name: 'Marta Boss' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.request', 'huvela.team.use'] });
  await linkFor(t, manager, boss.personId);
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, first: first!, second: second!, approver, report, manager, unitId: unit.id };
}

async function approve(as: TestContext, caseId: Id | null) {
  const state = await caseState(as.ctx, { caseId: caseId! });
  return decideCase(as.ctx, { caseId: caseId!, outcome: 'approved' }, { expectedVersion: state!.version });
}

/** A job change of the report to the second unit, as the form would send it. */
async function jobChange(w: World, extra: { origin?: { area: string; ref: string } | null } = {}) {
  const structure = await placementStructure(w.t);
  return proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), reasonCode: 'lateral', changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } }, ...extra });
}

const relationshipVersion = async (w: World, hired: Hired) =>
  (await chainOf(w.t.ctx, { personId: hired.personId })).chapters.find(chapter => chapter.relationshipId === hired.id)!.version;

describe('a Movement Review', () => {
  it('shows its warnings on the proposal, the consequence panel and the submitted Movement, and never blocks it', async () => {
    const w = await world();
    const seenBy: ProposedMovement[] = [];
    cleanups.push(registerMovementReview('test-compensation', async (_ctx, proposal) => {
      seenBy.push(proposal);
      return [
        { labelKey: 'huvela.test.out_of_range', params: { position: 'above' }, group: 'assignment', field: ['jobId'] },
        { labelKey: 'huvela.test.budget', group: 'base_pay' },
      ];
    }));
    const proposed = await jobChange(w);
    expect(proposed.findings).toEqual([
      { severity: 'warning', group: 'assignment', field: ['jobId'], labelKey: 'huvela.test.out_of_range', params: { position: 'above' } },
      // A group the Movement does not carry: about the whole proposal.
      { severity: 'warning', group: 'review', field: [], labelKey: 'huvela.test.budget' },
    ]);
    expect(seenBy[0]).toMatchObject({
      movementId: null, relationshipId: w.report.id, personId: w.report.personId, legalEntityId: w.first, type: 'job_change', reasonCode: 'lateral',
      effectiveDate: '2026-12-01', origin: null, termination: null, correctsMovementId: null, changes: { assignment: { unitId: w.unitId } },
    });
    expect(Object.keys(seenBy[0]!.before)).toEqual(['assignment']);

    const structure = await placementStructure(w.t);
    const consequence = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } } });
    expect(consequence.findings.map(finding => finding.labelKey)).toEqual(['huvela.test.out_of_range', 'huvela.test.budget']);

    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    expect(pending).toMatchObject({ state: 'pending', findings: [expect.objectContaining({ severity: 'warning' }), expect.objectContaining({ severity: 'warning' })] });
    expect(seenBy.at(-1)!.movementId).toBe(proposed.id);
    await approve(w.approver, pending.approvalCaseId);
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });

  it('turns a review that fails into one warning that it could not run', async () => {
    const w = await world();
    cleanups.push(registerMovementReview('test-failing', async () => {
      throw new Error('the range table is not there');
    }));
    const proposed = await jobChange(w);
    expect(proposed.findings).toEqual([{ severity: 'warning', group: 'review', field: [], labelKey: 'huvela.people.movements_engine.review.area_unavailable', params: { area: 'test-failing' } }]);
    expect((await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version })).state).toBe('pending');
  });

  it('is registered once per area, under a module folder', () => {
    const review = async () => [];
    cleanups.push(registerMovementReview('test-once', review));
    expect(() => registerMovementReview('test-once', async () => [])).toThrow(TypeError);
    expect(() => registerMovementReview('Not a folder', review)).toThrow(TypeError);
  });
});

describe('a Movement Guard', () => {
  /** The guard journeys registers, in shape: the Movement must come from an Offboarding Case the test knows, with a current assessment. */
  const offboardingGuard = (cases: ReadonlySet<string>): MovementGuard => async (_ctx, proposal) =>
    (proposal.origin?.area === 'journeys' && cases.has(proposal.origin.ref) ? null : { labelKey: 'huvela.test.offboarding_case_required' });

  it('refuses to submit a Movement that fails it, keeps the draft, and lets it through once it holds', async () => {
    const w = await world();
    cleanups.push(registerMovementGuard('job_change', offboardingGuard(new Set(['case-1']))));
    const refused = await jobChange(w);
    expect(refused.state).toBe('draft');
    expect(refused.findings).toEqual([{ severity: 'error', group: 'movement', field: [], labelKey: 'huvela.test.offboarding_case_required' }]);
    await expect(submitMovement(w.t.ctx, { movementId: refused.id }, { expectedVersion: refused.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'movement_has_findings' } });

    const held = await jobChange(w, { origin: { area: 'journeys', ref: 'case-1' } });
    expect(held.findings).toEqual([]);
    expect((await submitMovement(w.t.ctx, { movementId: held.id }, { expectedVersion: held.version })).state).toBe('pending');
  });

  it('is not run for a Movement an Import Run proposed, nor for a Correction', async () => {
    const w = await world();
    const unregister = registerMovementGuard('job_change', offboardingGuard(new Set()));
    cleanups.push(unregister);
    const imported = await jobChange(w, { origin: { area: 'import', ref: 'run-7' } });
    expect(imported.findings).toEqual([]);

    // Applied while nothing guards it, then corrected while the guard refuses everything.
    unregister();
    const structure = await placementStructure(w.t);
    const past = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-11-01'), changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } } });
    const pending = await submitMovement(w.t.ctx, { movementId: past.id }, { expectedVersion: past.version });
    await approve(w.approver, pending.approvalCaseId);
    cleanups.push(registerMovementGuard('job_change', offboardingGuard(new Set())));
    const correction = await correctMovement(w.t.ctx, { movementId: past.id, changes: { assignment: { unitId: w.unitId, jobId: structure.functionJobId } }, reason: 'O cargo foi registrado errado' });
    expect(correction.findings).toEqual([]);
    expect((await submitMovement(w.t.ctx, { movementId: correction.id }, { expectedVersion: correction.version })).state).toBe('pending');
  });

  it('guards a termination, which passes with its Offboarding Case, while the termination half of a transfer between Legal Entities is not guarded', async () => {
    const w = await world();
    const reviewed: ProposedMovement[] = [];
    cleanups.push(registerMovementGuard('termination', async (ctx, proposal) => {
      reviewed.push(proposal);
      return offboardingGuard(new Set(['case-9']))(ctx, proposal);
    }));
    await expect(requestTermination(w.t.ctx, { relationshipId: w.report.id, lastDay: day('2026-12-31'), reasonCode: 'dismissal_without_cause' }, { expectedVersion: await relationshipVersion(w, w.report) }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'movement_has_findings' } });

    const view = await requestTermination(w.t.ctx, {
      relationshipId: w.report.id, lastDay: day('2026-12-31'), reasonCode: 'dismissal_without_cause', initiator: 'line_manager', protection: 'none', origin: { area: 'journeys', ref: 'case-9' },
    }, { expectedVersion: await relationshipVersion(w, w.report) });
    expect(view).toMatchObject({ state: 'pending', origin: { area: 'journeys', ref: 'case-9' }, termination: { modality: 'dismissal', initiator: 'line_manager', protection: 'none' } });
    expect(reviewed.at(-1)).toMatchObject({ type: 'termination', termination: { modality: 'dismissal', initiator: 'line_manager', protection: 'none' } });
    expect((await movementDetail(w.t.ctx, { movementId: view.movementId })).origin).toEqual({ area: 'journeys', ref: 'case-9' });

    const other = await hire(w.t, { legalEntityId: w.first, name: 'Olga' });
    const transfer = await transferToEntity(w.t.ctx, {
      relationshipId: other.id,
      destinationLegalEntityId: w.second,
      start: day('2026-12-01'),
      // The destination's own Pay Schedule: the origin's belongs to the origin.
      facts: { work_setting: { establishmentId: await testEstablishment(w.t, w.second), arrangement: 'on_site' }, reporting_line: { mode: 'unit_head' }, base_pay: { amount: '3500.00', payUnit: 'monthly' } },
    }, { expectedVersion: await relationshipVersion(w, other) });
    expect((await caseState(w.t.ctx, { caseId: transfer.approvalCaseId! }))!.state).toBe('pending');
  });
});

describe('the origin of a Movement', () => {
  it('is stored, returned in the detail and the list, and fixed once the Movement is created', async () => {
    const w = await world();
    const proposed = await jobChange(w, { origin: { area: 'compensation', ref: '  review-2027:row-3 ' } });
    expect(proposed.origin).toEqual({ area: 'compensation', ref: 'review-2027:row-3' });
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).origin).toEqual({ area: 'compensation', ref: 'review-2027:row-3' });
    const list = await listMovements(w.t.ctx, { relationshipId: w.report.id });
    expect(list.items.find(item => item.id === proposed.id)!.origin).toEqual({ area: 'compensation', ref: 'review-2027:row-3' });
    expect(list.items.find(item => item.type === 'hire')!.origin).toBeNull();

    const structure = await placementStructure(w.t);
    const changes = { assignment: { unitId: w.unitId, jobId: structure.functionJobId } };
    // A revision may leave it out or repeat it, never change it.
    const revised = await proposeMovement(w.t.ctx, { id: proposed.id, relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes }, { expectedVersion: proposed.version });
    expect(revised.origin).toEqual({ area: 'compensation', ref: 'review-2027:row-3' });
    await expect(proposeMovement(w.t.ctx, { id: proposed.id, relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes, origin: { area: 'journeys', ref: 'case-1' } }, { expectedVersion: revised.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'origin_fixed' } });

    await expect(jobChange(w, { origin: { area: 'Journeys!', ref: 'case-1' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'origin_invalid' } });
    await expect(jobChange(w, { origin: { area: 'journeys', ref: ' ' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'origin_invalid' } });
  });
});

describe('the termination facts', () => {
  it('drive a route condition: a dismissal for cause also goes to the line manager, a resignation does not', async () => {
    const w = await world();
    await publishRouteVariant(w.t.ctx, {
      requestType: 'people.termination',
      key: 'for_cause',
      name: 'Justa causa',
      conditions: [{ fact: 'modality', operator: 'eq', value: 'dismissal_for_cause' }],
      definition: {
        stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }],
        fallback: { kind: 'profile_holders', profile: 'administrator' },
      },
    }, { expectedVersion: 0 });
    const forCause = await requestTermination(w.t.ctx, { relationshipId: w.report.id, lastDay: day('2026-12-31'), reasonCode: 'dismissal_for_cause', initiator: 'hr' }, { expectedVersion: await relationshipVersion(w, w.report) });
    const [opened] = await w.t.db.select().from(approvalCase).where(and(eq(approvalCase.organizationId, w.t.organization.id), eq(approvalCase.id, forCause.approvalCaseId!)));
    expect(opened!.facts).toMatchObject({ movementType: 'termination', modality: 'dismissal_for_cause', initiator: 'hr', protection: 'unknown' });
    expect((await pendingApprovals(w.manager.ctx, {})).map(item => item.caseId)).toContain(forCause.approvalCaseId);

    const other = await hire(w.t, { legalEntityId: w.first, name: 'Olga' });
    const resignation = await requestTermination(w.t.ctx, { relationshipId: other.id, lastDay: day('2026-12-31'), reasonCode: 'resignation' }, { expectedVersion: await relationshipVersion(w, other) });
    expect(resignation.termination).toEqual({ modality: 'resignation', initiator: null, protection: 'unknown' });
    expect((await pendingApprovals(w.manager.ctx, {})).map(item => item.caseId)).not.toContain(resignation.approvalCaseId);
    expect((await pendingApprovals(w.approver.ctx, {})).map(item => item.caseId)).toContain(resignation.approvalCaseId);
  });

  it('refuses a value outside its list', async () => {
    const w = await world();
    await expect(requestTermination(w.t.ctx, { relationshipId: w.report.id, lastDay: day('2026-12-31'), reasonCode: 'resignation', protection: 'maybe' as never }, { expectedVersion: await relationshipVersion(w, w.report) }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_termination_fact', issues: [expect.objectContaining({ path: ['protection'] })] } });
  });
});

/** compensation's Pay Placement, held in memory. */
function placementGroup(): FactGroup<{ stepCode: string | null }> {
  return {
    id: 'pay_placement',
    dataClass: 'compensation',
    labelKey: 'huvela.test.pay_placement',
    async validate(_ctx, { proposed }) {
      return { value: { stepCode: (proposed as { stepCode?: string | null } | null)?.stepCode ?? null }, issues: [] };
    },
    async apply() {
      return { rowId: newId() };
    },
    async read(_ctx, { relationshipIds }) {
      const out = new Map();
      for (const relationshipId of relationshipIds) out.set(relationshipId, { state: 'unknown', timeline: 'test.pay_placement', subjectId: relationshipId, knownFrom: null });
      return out;
    },
    preview: (_before, after) => [{ field: 'stepCode', before: null, after: after.stepCode }],
  };
}

describe('Pay Placement', () => {
  it('may be carried by a hire, a job change, a pay change and a transfer, and by no other type', async () => {
    const may = Object.entries(MOVEMENT_TYPE_TABLE).filter(([, row]) => row.may.includes('pay_placement')).map(([type]) => type);
    expect(may.sort()).toEqual(['hire', 'job_change', 'pay_change', 'transfer']);

    const w = await world();
    cleanups.push(replaceFactGroup(placementGroup()));
    const structure = await placementStructure(w.t);
    const proposed = await proposeMovement(w.t.ctx, {
      relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), reasonCode: 'promotion', changes: { assignment: { unitId: w.unitId, jobId: structure.jobId }, pay_placement: { stepCode: 'B' } },
    });
    expect(proposed.findings).toEqual([]);
    expect(proposed.groups).toEqual(['assignment', 'pay_placement']);
    const reporting = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'reporting_change', effectiveDate: day('2026-12-01'), changes: { reporting_line: { mode: 'unit_head' }, pay_placement: { stepCode: 'B' } } });
    expect(reporting.findings).toContainEqual(expect.objectContaining({ group: 'pay_placement', labelKey: 'huvela.people.relationships_core.errors.group_not_allowed' }));
  });
});
