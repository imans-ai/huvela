/**
 * The follow-ups of the Movement engine, through the area's entry point: before and after in words
 * (names of units, Jobs and people, copy keys for codes; never an id); who would decide a draft; a
 * transfer's receiving Unit Head read on the destination unit and the effective date; and a
 * required Acceptance with no Document to accept, which is never skipped, with Documents generated
 * for the Organization whatever the approver's own document Permission.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHIPPED_VARIANTS, appointHead, confirmRelationship, createPerson, draftRelationship, movementConsequence, movementDetail, peoplePortAdapter, proposeMovement, submitMovement,
} from '../../../server/areas/people';
import { saveUnit } from '../../../server/areas/org';
import { genericPeopleRelationship } from '../../../server/packs/generic/people/relationship';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { type ApproverRule, caseState, decideCase, pendingApprovals, publishRouteVariant } from '../../../server/kernel/approvals';
import { acceptDocument, acceptanceToShow, createTemplate, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { acceptanceRequest } from '../../../server/kernel/documents/schema';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
const FIELDS = 'huvela.people.movements_engine.preview.fields';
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

afterEach(() => {
  vi.restoreAllMocks();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

async function hire(t: TestContext, legalEntityId: Id, name: string, replace: Readonly<Record<string, unknown>> = {}): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Prado ${names}`, givenNames: name, familyNames: `Prado ${names}`, birthDate: day('1987-05-06') } })).id;
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: await placementFacts(t, legalEntityId, replace),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  readonly approver: TestContext;
  readonly boss: Hired;
  readonly report: Hired;
  readonly approverPersonId: Id;
  /** A second unit, Qualidade, under the test structure's root. */
  readonly unitId: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Qualidade', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const boss = await hire(t, legalEntityId!, 'Marta');
  const report = await hire(t, legalEntityId!, 'Rui', { reporting_line: { mode: 'explicit', managerRelationshipId: boss.id } });
  const hr = await hire(t, legalEntityId!, 'Helena');
  // The HR approver holds the HR generalist profile and no document Permission.
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, hr.personId);
  const admin = await accessAdministrator(t);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, legalEntityId: legalEntityId!, approver, boss, report, approverPersonId: hr.personId, unitId: unit.id };
}

async function approve(w: World, caseId: Id | null) {
  const state = await caseState(w.t.ctx, { caseId: caseId! });
  return decideCase(w.approver.ctx, { caseId: caseId!, outcome: 'approved' }, { expectedVersion: state!.version });
}

/** The generic pack's review, made to require one Acceptance of the amendment. */
function requireAcceptance(blocking: boolean): void {
  const generic = genericPeopleRelationship.implementation;
  const review = generic.reviewMovement.bind(generic);
  vi.spyOn(generic, 'reviewMovement').mockImplementation((proposal, context, date) => ({
    ...review(proposal, context, date),
    acceptances: [{ code: 'contract_amendment', labelKey: 'huvela.people.movements_engine.review.acceptance', blocking }],
  }));
}

const fewerHours = { contract_terms: { contractType: 'indefinite', weeklyHours: 30 } };

describe('before and after in words', () => {
  it('names each field and reads units, Jobs and managers by name, never by id', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const proposed = await proposeMovement(w.t.ctx, {
      relationshipId: w.report.id,
      type: 'job_change',
      effectiveDate: day('2026-12-01'),
      reasonCode: 'promotion',
      changes: { assignment: { unitId: w.unitId, jobId: structure.jobId, functionJobId: structure.functionJobId }, reporting_line: { mode: 'unit_head' } },
    });
    expect(proposed.findings, JSON.stringify(proposed.findings)).toEqual([]);
    const assignment = proposed.groupsView.find(group => group.code === 'assignment')!;
    expect(assignment.preview).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'unitId', labelKey: `${FIELDS}.unit`, beforeWords: [{ text: 'Grupo Teste' }], afterWords: [{ text: 'Qualidade' }] }),
      expect.objectContaining({ field: 'functionJobId', labelKey: `${FIELDS}.function`, beforeWords: null, afterWords: [{ text: 'Líder de Turno' }] }),
    ]));
    const line = proposed.groupsView.find(group => group.code === 'reporting_line')!;
    expect(line.preview).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'mode', labelKey: `${FIELDS}.mode`, beforeWords: [{ key: 'huvela.people.relationships_placement.modes.explicit' }], afterWords: [{ key: 'huvela.people.relationships_placement.modes.unit_head' }] }),
      expect.objectContaining({ field: 'managerRelationshipId', labelKey: `${FIELDS}.manager`, beforeWords: [{ text: expect.stringContaining('Marta') }], afterWords: null }),
    ]));
    const words = JSON.stringify(proposed.groupsView.flatMap(group => group.preview.map(entry => [entry.beforeWords, entry.afterWords])));
    for (const id of [w.unitId, structure.unitId, structure.functionJobId, w.boss.id]) expect(words).not.toContain(id);

    // The Movement page reads the same words, and so does the form's consequence panel.
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page.groupsView).toEqual(proposed.groupsView);
    const panel = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: fewerHours });
    expect(panel.groupsView[0]!.preview).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'weeklyHours', labelKey: `${FIELDS}.weekly_hours`, afterWords: [{ key: 'huvela.people.relationships_core.hours_per_week', params: { hours: '30' } }] }),
    ]));
  });
});

describe('who would decide a draft', () => {
  it('previews the approvers of the default route in the proposal, and no longer once it is submitted', async () => {
    const w = await world();
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: fewerHours });
    expect(proposed.approvers).toMatchObject({ requestType: 'people.contract_change', routeName: null, stages: [{ key: 'hr', decidedBy: 'seats' }] });
    expect(proposed.approvers!.stages[0]!.approvers.map(item => item.personId)).toContain(w.approverPersonId);
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).approvers).toEqual(proposed.approvers);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    expect(pending.approvers).toBeNull();
  });
});

describe('a transfer\'s receiving Unit Head', () => {
  it('is the head of the destination unit on the effective date, not of the current unit', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const current = await hire(w.t, w.legalEntityId, 'Carlos');
    const leaving = await hire(w.t, w.legalEntityId, 'Diana');
    const arriving = await hire(w.t, w.legalEntityId, 'Eva');
    await appointHead(w.t.ctx, { unitId: structure.unitId, relationshipId: current.id, from: day('2024-02-01') });
    await appointHead(w.t.ctx, { unitId: w.unitId, relationshipId: leaving.id, from: day('2024-02-01'), until: day('2026-11-30') });
    await appointHead(w.t.ctx, { unitId: w.unitId, relationshipId: arriving.id, from: day('2026-12-01') });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });

    // The shipped variant asks the head of the destination unit on the effective date.
    const shipped = SHIPPED_VARIANTS.find(item => item.requestType === 'people.transfer')!;
    const receiving = shipped.definition.stages[0]!.approvers.find(rule => rule.kind === 'unit_head') as ApproverRule;
    expect(receiving).toEqual({ kind: 'unit_head', unitFact: 'destinationUnit', onFact: 'effectiveDate' });
    await publishRouteVariant(w.t.ctx, {
      requestType: 'people.transfer',
      name: 'Receiving head',
      definition: { ...shipped.definition, stages: [{ key: 'receiving', approvers: [receiving], quorum: { kind: 'any' } }, shipped.definition.stages[1]!] },
    }, { expectedVersion: 0 });

    const changes = { assignment: { unitId: w.unitId, jobId: structure.jobId } };
    const panel = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'transfer', effectiveDate: day('2026-12-01'), changes });
    expect(panel.approvers!.stages.map(stage => stage.key)).toEqual(['receiving', 'hr']);
    expect(panel.approvers!.stages[0]!.approvers.map(item => item.personId)).toEqual([arriving.personId]);

    // Before Eva arrives, Diana receives the person.
    const early = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'transfer', effectiveDate: day('2026-11-20'), changes });
    expect(early.approvers!.stages[0]!.approvers.map(item => item.personId)).toEqual([leaving.personId]);

    // The case opened on submission asks Eva.
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'transfer', effectiveDate: day('2026-12-01'), changes });
    expect(proposed.findings, JSON.stringify(proposed.findings)).toEqual([]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    const eva = await w.t.asUser({ id: 'eva', name: 'Eva Prado' }, { permissions: ['huvela.approvals.decide'] });
    await linkFor(w.t, eva, arriving.personId);
    const carlos = await w.t.asUser({ id: 'carlos', name: 'Carlos Prado' }, { permissions: ['huvela.approvals.decide'] });
    await linkFor(w.t, carlos, current.personId);
    expect((await pendingApprovals(eva.ctx, {})).map(item => item.caseId)).toContain(pending.approvalCaseId);
    expect((await pendingApprovals(carlos.ctx, {})).map(item => item.caseId)).not.toContain(pending.approvalCaseId);
  });
});

describe('a required Acceptance with no Document to accept', () => {
  it('warns on the proposal and keeps the approved Movement waiting until HR asks for the Acceptance on a document of its own', async () => {
    const w = await world();
    requireAcceptance(true);
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: fewerHours });
    expect(proposed.findings).toEqual([expect.objectContaining({ severity: 'warning', group: 'review', labelKey: 'huvela.people.movements_engine.review.acceptance_will_wait' })]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    await approve(w, pending.approvalCaseId);
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page).toMatchObject({ state: 'pending', acceptances: [], documents: [] });
    expect(page.unaskedAcceptances).toEqual([{ code: 'contract_amendment', labelKey: 'huvela.people.movements_engine.review.acceptance' }]);
    const waiting = (await auditEventsOf(w.t)).find(event => event.action === 'people.movement.awaiting_acceptance' && event.subject.id === proposed.id);
    expect(waiting?.reason).toContain('contract_amendment');

    // HR stores the signed amendment about the Movement and asks for the Acceptance; given, it applies.
    const file = { name: 'aditivo.html', bytes: new TextEncoder().encode('<p>Aditivo assinado.</p>'), generated: 'text/html' as const };
    const stored = await storeDocument(w.t.ctx, { type: 'contract_amendment', relationshipId: w.report.id, subject: { kind: 'movement', id: proposed.id }, dataClass: 'employment', file });
    const asked = await requestAcceptance(w.t.ctx, { documentId: stored.id, personId: w.report.personId, relationshipId: w.report.id, subject: { kind: 'movement', id: proposed.id } });
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).unaskedAcceptances).toEqual([]);
    const self = await w.t.asUser({ id: 'rui', name: 'Rui' }, { permissions: ['huvela.self.use', 'huvela.documents.view'] });
    await linkFor(w.t, self, w.report.personId);
    const shown = await acceptanceToShow(self.ctx, { requestId: asked.id });
    await acceptDocument(self.ctx, { requestId: asked.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: shown.request.version });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });

  it('applies a Movement whose Acceptance the pack does not make blocking, after warning that it will not be asked', async () => {
    const w = await world();
    requireAcceptance(false);
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: fewerHours });
    expect(proposed.findings).toEqual([expect.objectContaining({ severity: 'warning', labelKey: 'huvela.people.movements_engine.review.acceptance_not_asked' })]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    await approve(w, pending.approvalCaseId);
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });

  it('generates the amendment and asks for the Acceptance for the Organization, whatever the approver may do with documents', async () => {
    const w = await world();
    requireAcceptance(true);
    await createTemplate(w.t.ctx, { code: 'aditivo', name: 'Aditivo contratual', type: 'contract_amendment', dataClass: 'employment', title: 'Aditivo', body: '<p>Aditivo ao contrato.</p>' });
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: fewerHours });
    expect(proposed.findings).toEqual([]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    // The approver holds no `huvela.documents.manage`.
    expect(w.approver.ctx.can('huvela.documents.manage')).toBe(false);
    await approve(w, pending.approvalCaseId);
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page).toMatchObject({ state: 'pending', unaskedAcceptances: [] });
    expect(page.documents.map(item => item.type)).toEqual(['contract_amendment']);
    const requests = await w.t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.subjectId, proposed.id));
    expect(requests).toEqual([expect.objectContaining({ personId: w.report.personId, state: 'pending' })]);
  });
});
