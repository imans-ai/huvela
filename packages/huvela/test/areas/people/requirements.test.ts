/**
 * Operation groups `requirements/documents` and `requirements/completeness` of the `people` area
 * through the area's entry point: requirements raised as requests with a Task for the person and an
 * alert for HR, the review of uploads, renewal before expiry, forbidden and needs-justification
 * types at upload, confirmation blocked by completeness and passing after the fix, held-outside
 * pack requirements, typed errors, audit events, a version conflict, the manager-missing Task,
 * access (cases as data and direct), the Processing Registry and the demo.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type RestrictedType, appointHead, completeness, completenessOf, confirmRelationship, createPerson, documentPolicies, documentRequirementRules, documentRequirements,
  draftRelationship, listPeople, peoplePortAdapter, requestMissingDocuments, requirementsOf, reviewDocument, reviewQueue, saveDocumentPolicy,
  saveDocumentRequirement, teamCompleteness,
} from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { privacy as documentsPrivacy } from '../../../server/areas/people/requirements/documents/privacy';
import { peopleDocumentRequirement, peopleDocumentTypePolicy } from '../../../server/areas/people/requirements/documents/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { genericPeopleRequirements } from '../../../server/packs/generic/people';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { addCatalogItem } from '../../../server/kernel/catalog';
import { documentType, fulfilRequest, getDocument, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { document as documentTable } from '../../../server/kernel/documents/schema';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import { type PeoplePort, providePeoplePort } from '../../../server/kernel/people-port';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { registerDefaults } from '../../../server/kernel/seeding';
import { task, taskList } from '../../../server/kernel/tasks/schema';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import personCompletenessRoute from '../../../server/api/huvela/ui/people/persons/[personId]/completeness.get';
import teamCompletenessRoute from '../../../server/api/huvela/ui/people/team/completeness.get';
import policiesRoute from '../../../server/api/huvela/ui/people/document-policies.get';
import savePolicyRoute from '../../../server/api/huvela/ui/people/document-policies.put';
import requestDocumentsRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/request-documents.post';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const RECENT = day('2026-11-10');
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.configure', 'huvela.documents.view', 'huvela.documents.manage'];
const pdf = (text: string) => ({ name: `${text}.pdf`, bytes: new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`) });
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
if (peopleDefaults) registerDefaults('people', peopleDefaults);

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly version: number;
}

/** Drafts (and, unless `draft`, confirms) a relationship placed in the test structure. */
async function hire(t: TestContext, input: { legalEntityId: Id; start?: LocalDate; managerId?: Id; nationalities?: string[]; draft?: boolean }): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, {
    civilIdentity: { legalName: `Renata Prado ${names}`, givenNames: 'Renata', familyNames: `Prado ${names}`, birthDate: day('1990-05-06'), nationalities: input.nationalities ?? ['PT'] },
  })).id;
  const facts = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: 'employee', start: input.start ?? RECENT, contractTerms: {}, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  if (input.draft) return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId, version: drafted.relationship.version };
  const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId, version: confirmed.relationship.version };
}

/** Asserts that an audit event with this action (and reason) was recorded in the Organization. */
async function expectAudited(t: TestContext, expected: { action: string; reason?: string }): Promise<void> {
  expect(await auditEventsOf(t)).toContainEqual(expect.objectContaining(expected));
}

async function settle(t: TestContext): Promise<void> {
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

async function grantProfile(t: TestContext, user: TestContext, key: string): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant', reason: 'Test' });
}

async function specialist(options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<{ t: TestContext; entity: Id; other: Id }> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  realPeople(t);
  await grantFor(t, t, { capabilities: PEOPLE });
  const [entity, other] = await testLegalEntities(t, 2);
  await placementStructure(t);
  return { t, entity: entity!, other: other! };
}

/** The person's own session, linked to the Person. */
async function self(t: TestContext, personId: Id, id: string, permissions: string[] = ['huvela.self.use']): Promise<TestContext> {
  const user = await t.asUser({ id }, { permissions: permissions as never });
  await linkFor(t, user, personId);
  realPeople(user);
  return user;
}

const statusOf = async (t: TestContext, relationshipId: Id, type: string) =>
  (await documentRequirements(t.ctx, { relationshipId, date: TODAY })).statuses.find(item => item.type === type);

const ownRequirement = (type: string, over: Record<string, unknown> = {}) => ({
  source: 'organization' as const,
  type,
  predicates: [],
  trigger: { kind: 'at_confirmation' as const },
  severity: 'warn' as const,
  dueDays: 10,
  justification: null,
  ...over,
});

describe('a requirement asks for a document', () => {
  it('opens a request with a Task for the person on confirmation and alerts HR, never the manager', async () => {
    const { t, entity } = await specialist();
    const hr = await t.asUser({ id: 'hr-generalist' }, { permissions: ['huvela.people.view'] });
    await grantProfile(t, hr, 'hr_generalist');
    await saveDocumentRequirement(t.ctx, ownRequirement('education_certificate'), { expectedVersion: 0 });
    const boss = await hire(t, { legalEntityId: entity, start: day('2020-01-02') });
    const bossUser = await self(t, boss.personId, 'boss');
    const hired = await hire(t, { legalEntityId: entity, managerId: boss.id });
    await settle(t);

    const view = await documentRequirements(t.ctx, { relationshipId: hired.id, date: TODAY });
    expect(view.recordsOnly).toBe(true);
    expect(view.statuses.map(item => [item.type, item.state, item.request?.state ?? null]).sort()).toEqual([
      ['education_certificate', 'missing', 'open'],
      ['employment_contract', 'missing', 'open'],
      ['identity_document', 'missing', 'open'],
      ['proof_of_address', 'missing', 'open'],
    ]);
    // An existing workforce asks for nothing by itself: the boss started years ago.
    expect((await documentRequirements(t.ctx, { relationshipId: boss.id, date: TODAY })).statuses.every(item => item.request === null)).toBe(true);

    const lists = await t.db.select().from(taskList).where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.subjectId, hired.id)));
    expect(lists.map(row => row.templateKey).sort()).toContain('people.document_request.education_certificate');
    const tasks = await t.db.select().from(task).where(eq(task.listId, lists.find(row => row.templateKey === 'people.document_request.education_certificate')!.id));
    expect(tasks[0]?.owners).toEqual([expect.objectContaining({ personId: hired.personId })]);
    expect(tasks[0]?.expected).toMatchObject({ kind: 'document', requestId: view.statuses.find(item => item.type === 'education_certificate')!.request!.id });

    const alerts = await t.db.select().from(notification).where(and(eq(notification.organizationId, t.organization.id), eq(notification.type, 'people.document_missing')));
    expect(alerts.length).toBe(4);
    expect(new Set(alerts.map(row => row.recipientUserId))).toEqual(new Set([hr.session.user.id]));
    expect(alerts.some(row => row.recipientUserId === bossUser.session.user.id || row.recipientPersonId === boss.personId)).toBe(false);
    expect((await auditEventsOf(t)).filter(event => event.action === 'people.document_requirement.requested')).toHaveLength(4);

    // Delivered twice, the reaction opens nothing more.
    expect((await requestMissingDocuments(t.ctx, { relationshipId: hired.id })).opened).toBe(0);
  });

  it('asks for everything still missing on demand and refuses a relationship that does not exist', async () => {
    const { t, entity } = await specialist();
    const old = await hire(t, { legalEntityId: entity, start: day('2019-03-04') });
    await settle(t);
    expect((await requestMissingDocuments(t.ctx, { relationshipId: old.id })).opened).toBe(3);
    await expectAudited(t, { action: 'people.document_requirement.missing_requested', reason: 'opened:3' });
    await expect(requestMissingDocuments(t.ctx, { relationshipId: '00000000-0000-4000-8000-000000000999' as Id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the review of uploads', () => {
  it('puts the person\'s upload in the queue, rejects it with a reason, then accepts the next one', async () => {
    const { t, entity } = await specialist();
    const hired = await hire(t, { legalEntityId: entity });
    await settle(t);
    const person = await self(t, hired.personId, 'renata');
    const request = (await statusOf(t, hired.id, 'proof_of_address'))!.request!;

    await fulfilRequest(person.ctx, { requestId: request.id, file: pdf('comprovante') }, { expectedVersion: request.version });
    expect((await statusOf(t, hired.id, 'proof_of_address'))?.state).toBe('unverified');
    // The person reads their own requirements and completeness under the self rule.
    const mine = await requirementsOf(person.ctx, {});
    expect(mine).toMatchObject({ personId: hired.personId, self: true });
    expect(mine.relationships[0]?.statuses.find(item => item.type === 'proof_of_address')?.state).toBe('unverified');
    expect((await completenessOf(person.ctx, {})).relationships.map(item => item.relationshipId)).toEqual([hired.id]);
    const queue = await reviewQueue(t.ctx, {});
    const item = queue.items.find(entry => entry.personId === hired.personId && entry.type === 'proof_of_address')!;
    expect(item).toMatchObject({ relationshipId: hired.id, fileName: 'comprovante.pdf', labelKey: 'huvela.pack.generic.people.requirements.types.proof_of_address' });
    expect(await listPeople(t.ctx, { worklist: 'requirements-documents.pending_review' })).toMatchObject({ items: [expect.objectContaining({ id: hired.personId })] });

    await expect(reviewDocument(t.ctx, { documentId: item.documentId, versionId: item.versionId, decision: 'reject' }, { expectedVersion: item.documentVersion }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'review_reason_required' } });
    await expect(reviewDocument(t.ctx, { documentId: item.documentId, versionId: item.versionId, decision: 'accept' }, { expectedVersion: item.documentVersion + 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await reviewDocument(t.ctx, { documentId: item.documentId, versionId: item.versionId, decision: 'reject', reason: 'O comprovante está ilegível.' }, { expectedVersion: item.documentVersion });
    await expectAudited(t, { action: 'people.document.rejected', reason: 'O comprovante está ilegível.' });
    const reopened = (await statusOf(t, hired.id, 'proof_of_address'))!;
    expect(reopened.state).toBe('missing');
    expect(reopened.request?.state).toBe('open');

    await fulfilRequest(person.ctx, { requestId: reopened.request!.id, file: pdf('comprovante-novo') }, { expectedVersion: reopened.request!.version });
    const next = (await reviewQueue(t.ctx, {})).items.find(entry => entry.personId === hired.personId)!;
    const accepted = await reviewDocument(t.ctx, { documentId: next.documentId, versionId: next.versionId, decision: 'accept' }, { expectedVersion: next.documentVersion });
    expect(accepted.current).not.toBeNull();
    await expectAudited(t, { action: 'people.document.accepted' });
    expect(await statusOf(t, hired.id, 'proof_of_address')).toMatchObject({ state: 'satisfied', request: null });
    expect((await reviewQueue(t.ctx, {})).items.some(entry => entry.personId === hired.personId)).toBe(false);
    await expect(reviewDocument(t.ctx, { documentId: next.documentId, versionId: next.versionId, decision: 'accept' }, { expectedVersion: accepted.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'review_not_pending' } });
  });
});

describe('renewal', () => {
  it('opens a new request the lead time before a tracked expiry', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, entity } = await specialist({ clock });
    await saveDocumentPolicy(t.ctx, {
      type: 'proof_of_address', subject: 'person', dataClass: 'personal_identity', retentionRule: 'labour.records', tracksExpiry: true, expiryLeadDays: 15,
      uploadedBy: ['self', 'hr'], readBy: ['self', 'hr'], evidences: 'address',
    }, { expectedVersion: 0 });
    const hired = await hire(t, { legalEntityId: entity });
    await settle(t);
    const person = await self(t, hired.personId, 'renata');
    const request = (await statusOf(t, hired.id, 'proof_of_address'))!.request!;
    await fulfilRequest(person.ctx, { requestId: request.id, file: pdf('comprovante'), expiresOn: day('2026-12-24') }, { expectedVersion: request.version });
    const item = (await reviewQueue(t.ctx, {})).items[0]!;
    await reviewDocument(t.ctx, { documentId: item.documentId, versionId: item.versionId, decision: 'accept' }, { expectedVersion: item.documentVersion });
    expect((await statusOf(t, hired.id, 'proof_of_address'))?.state).toBe('satisfied');

    const [watched] = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.documentRenewal')));
    expect(watched).toMatchObject({ status: 'scheduled', payload: { relationshipId: hired.id, type: 'proof_of_address' } });

    clock.advance(Duration.hours(24 * 26));
    await runDue(t.ctx);
    expect(await statusOf(t, hired.id, 'proof_of_address')).toMatchObject({ state: 'expiring', renewOn: '2026-12-24', request: { state: 'open' } });
  });
});

describe('forbidden and needs-justification types', () => {
  const port = genericPeopleRequirements.implementation as unknown as { forbiddenTypes: readonly RestrictedType[]; justificationTypes: readonly RestrictedType[] };
  const saved = { forbiddenTypes: port.forbiddenTypes, justificationTypes: port.justificationTypes };
  afterEach(() => {
    port.forbiddenTypes = saved.forbiddenTypes;
    port.justificationTypes = saved.justificationTypes;
  });

  it('refuses a forbidden type at upload and in a requirement, and a needs-justification type without a reason tied to the Job', async () => {
    const { t, entity } = await specialist();
    for (const code of ['pregnancy_test', 'criminal_record']) {
      await addCatalogItem(t.ctx, { kind: documentType.key, code, labels: { 'pt-BR': code, 'en': code }, activeFrom: day('2020-01-01') });
    }
    port.forbiddenTypes = [{ type: 'pregnancy_test', labelKey: 'x', source: 'test', awaitingValidation: false }];
    port.justificationTypes = [{ type: 'criminal_record', labelKey: 'y', source: 'test', awaitingValidation: false }];
    const hired = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const upload = (type: string) => storeDocument(t.ctx, { type, relationshipId: hired.id, dataClass: 'personal_identity', file: pdf(type) });

    await expect(upload('pregnancy_test')).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'type_forbidden' } });
    await expect(saveDocumentRequirement(t.ctx, ownRequirement('pregnancy_test'), { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'type_forbidden' } });
    await expect(upload('criminal_record')).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'justification_required' } });
    await expect(saveDocumentRequirement(t.ctx, ownRequirement('criminal_record'), { expectedVersion: 0 }))
      .rejects.toMatchObject({ details: { rule: 'justification_required' } });
    await expect(saveDocumentRequirement(t.ctx, ownRequirement('criminal_record', { justification: 'Transporte de valores' }), { expectedVersion: 0 }))
      .rejects.toMatchObject({ details: { rule: 'justification_job_required' } });

    const { jobId } = await placementStructure(t);
    await saveDocumentRequirement(t.ctx, ownRequirement('criminal_record', { justification: 'Transporte de valores', predicates: [{ kind: 'job', values: [jobId] }] }), { expectedVersion: 0 });
    expect((await upload('criminal_record')).type).toBe('criminal_record');
    const policies = await documentPolicies(t.ctx, {});
    expect(policies.policies.find(item => item.type === 'pregnancy_test')?.restriction).toBe('forbidden');
  });
});

describe('completeness', () => {
  it('blocks a confirmation on a block finding and lets it pass once the document is on file', async () => {
    const { t, entity } = await specialist();
    const { jobId } = await placementStructure(t);
    await saveDocumentRequirement(t.ctx, ownRequirement('education_certificate', { severity: 'block', predicates: [{ kind: 'job', values: [jobId] }] }), { expectedVersion: 0 });
    const drafted = await hire(t, { legalEntityId: entity, draft: true });

    const found = (await completeness(t.ctx, { relationshipIds: [drafted.id], purpose: 'confirmation', date: TODAY })).get(drafted.id)!;
    expect(found[0]).toMatchObject({ requirement: { documentType: 'education_certificate' }, status: 'missing', severity: 'block', source: 'organization', blocks: 'confirmation', fix: { kind: 'request_document' } });
    expect(found.find(item => item.requirement.key === 'capability:people.requirements')).toMatchObject({ severity: 'warn', source: 'area' });
    expect(await listPeople(t.ctx, { worklist: 'requirements-completeness.incomplete' })).toMatchObject({ items: [expect.objectContaining({ id: drafted.personId })] });

    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.id }, { expectedVersion: drafted.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'confirmation_incomplete' }, params: { count: 1 } });

    await storeDocument(t.ctx, { type: 'education_certificate', personId: drafted.personId, legalEntityId: entity, dataClass: 'personal_identity', file: pdf('diploma') });
    const after = (await completeness(t.ctx, { relationshipIds: [drafted.id], purpose: 'confirmation', date: TODAY })).get(drafted.id)!;
    expect(after.filter(item => item.severity === 'block')).toEqual([]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.id }, { expectedVersion: drafted.version });
  });

  it('reports a purpose nobody registered, and is batched', async () => {
    const { t, entity } = await specialist();
    const first = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const second = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const payroll = await completeness(t.ctx, { relationshipIds: [first.id, second.id], purpose: 'payroll', date: TODAY });
    expect([...payroll.keys()].sort()).toEqual([first.id, second.id].sort());
    expect(payroll.get(first.id)).toEqual([expect.objectContaining({ requirement: expect.objectContaining({ key: 'capability:purpose:payroll' }), severity: 'warn' })]);
  });

  it('a foreign national needs a work permit before the start', async () => {
    const { t, entity } = await specialist();
    const local = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const foreign = await hire(t, { legalEntityId: entity, start: day('2019-01-02'), nationalities: ['BR'] });
    expect(await statusOf(t, local.id, 'work_permit')).toBeUndefined();
    expect(await statusOf(t, foreign.id, 'work_permit')).toMatchObject({ state: 'missing', trigger: { kind: 'before_start' } });
  });
});

describe('the Organization\'s requirements', () => {
  it('holds a pack requirement outside Huvela with a reason, never drops it, and edits its own with versions', async () => {
    const { t, entity } = await specialist();
    const hired = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const held = await saveDocumentRequirement(t.ctx, { source: 'pack', packKey: 'employment_contract', heldOutsideReason: 'Contratos em papel no arquivo do RH.' }, { expectedVersion: 0 });
    await expectAudited(t, { action: 'people.document_requirement.held_outside', reason: 'Contratos em papel no arquivo do RH.' });
    expect(await statusOf(t, hired.id, 'employment_contract')).toMatchObject({ state: 'held_outside', heldOutside: { reason: 'Contratos em papel no arquivo do RH.' } });
    await expect(saveDocumentRequirement(t.ctx, { source: 'pack', packKey: 'employment_contract', heldOutsideReason: null }, { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await saveDocumentRequirement(t.ctx, { source: 'pack', packKey: 'employment_contract', heldOutsideReason: null }, { expectedVersion: held.rowVersion! });
    expect((await statusOf(t, hired.id, 'employment_contract'))?.state).toBe('missing');
    await expect(saveDocumentRequirement(t.ctx, { source: 'pack', packKey: 'invented', heldOutsideReason: 'x' }, { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_pack_requirement' } });

    const own = await saveDocumentRequirement(t.ctx, ownRequirement('education_certificate'), { expectedVersion: 0 });
    await expectAudited(t, { action: 'people.document_requirement.created' });
    await saveDocumentRequirement(t.ctx, { ...ownRequirement('education_certificate'), id: own.rowId, active: false }, { expectedVersion: own.rowVersion! });
    const rules = await documentRequirementRules(t.ctx, {});
    expect(rules.requirements.find(item => item.rowId === own.rowId)).toMatchObject({ active: false });
    expect(rules.requirements.filter(item => item.source === 'pack').map(item => item.packKey)).toContain('employment_contract');
    expect(await statusOf(t, hired.id, 'education_certificate')).toBeUndefined();

    await expect(saveDocumentRequirement(t.ctx, ownRequirement('not_a_type'), { expectedVersion: 0 })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_type' } });
    await expect(saveDocumentRequirement(t.ctx, ownRequirement('education_certificate', { trigger: { kind: 'every_months', months: 0 } }), { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'trigger_months' } });
    const rows = await t.db.select().from(peopleDocumentRequirement).where(eq(peopleDocumentRequirement.organizationId, t.organization.id));
    expect(rows).toHaveLength(2);
  });

  it('saves a policy over the pack default, with its version, and gives new Documents the policy\'s retention rule', async () => {
    const { t, entity } = await specialist();
    const before = (await documentPolicies(t.ctx, {})).policies.find(item => item.type === 'proof_of_address')!;
    expect(before).toMatchObject({ source: 'pack', version: 0, tracksExpiry: false });
    await expect(saveDocumentPolicy(t.ctx, { ...before, retentionRule: 'Not A Rule' }, { expectedVersion: 0 })).rejects.toMatchObject({ details: { rule: 'policy_retention' } });
    const saved = await saveDocumentPolicy(t.ctx, { ...before, retentionRule: 'social_security.records', tracksExpiry: true, expiryLeadDays: 10 }, { expectedVersion: 0 });
    expect(saved).toMatchObject({ source: 'organization', version: 1, tracksExpiry: true });
    await expectAudited(t, { action: 'people.document_policy.created' });
    await expect(saveDocumentPolicy(t.ctx, { ...before }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });

    const hired = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const stored = await storeDocument(t.ctx, { type: 'proof_of_address', personId: hired.personId, legalEntityId: entity, dataClass: 'personal_identity', file: pdf('conta') });
    const [row] = await t.db.select().from(documentTable).where(eq(documentTable.id, stored.id));
    expect(row?.retentionRule).toBe('social_security.records');
  });
});

describe('the manager-missing Task', () => {
  it('opens one Task for HR when the due work finds a relationship nobody manages', async () => {
    const { t, entity } = await specialist();
    const alone = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    await settle(t);
    await runDue(t.ctx);
    await runDue(t.ctx);
    const lists = await t.db.select().from(taskList).where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.templateKey, 'people.manager_missing')));
    expect(lists.map(row => row.subjectId)).toEqual([alone.id]);
    await expectAudited(t, { action: 'people.manager_missing.task_opened' });

    // Heading the root makes the relationship the top of the tree: nothing new is opened.
    await appointHead(t.ctx, { unitId: (await placementStructure(t)).unitId, relationshipId: alone.id, from: day('2019-01-02') });
    await settle(t);
    await runDue(t.ctx);
    expect(await t.db.select().from(taskList).where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.templateKey, 'people.manager_missing')))).toHaveLength(1);
  });
});

describe('access', () => {
  it('shows a Person\'s requirements only for the Data Classes the viewer\'s rule allows', async () => {
    const { t, entity } = await specialist();
    const hired = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const narrow = await t.asUser({ id: 'narrow' }, { permissions: ['huvela.people.view'] });
    realPeople(narrow);
    await grantFor(t, narrow, { capabilities: ['huvela.people.view'], dataClasses: ['directory', 'employment'] });
    const full = await requirementsOf(t.ctx, { personId: hired.personId });
    expect(full.relationships[0]?.statuses.map(item => item.type)).toContain('identity_document');
    const seen = await requirementsOf(narrow.ctx, { personId: hired.personId });
    expect(seen.relationships[0]?.statuses.map(item => item.type)).toEqual(['employment_contract']);
    const findings = await completenessOf(narrow.ctx, { personId: hired.personId });
    expect(findings.relationships[0]?.findings.some(item => item.requirement.documentType === 'identity_document')).toBe(false);
  });

  it('gives a manager counts of their reports\' findings, never a document', async () => {
    const { t, entity } = await specialist();
    const boss = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const report = await hire(t, { legalEntityId: entity, start: day('2019-01-02'), managerId: boss.id });
    await settle(t);
    const user = await self(t, boss.personId, 'manager', ['huvela.team.use']);
    const flags = await teamCompleteness(user.ctx, {});
    expect(flags).toEqual([{ relationshipId: report.id, personId: report.personId, blocking: 0, warnings: 3 }]);
    expect(JSON.stringify(flags)).not.toContain('identity_document');
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/completeness',
  route: personCompletenessRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const hired = await hire(t, { legalEntityId: legalEntityId!, start: day('2019-01-02') });
    return { method: 'GET', params: { personId: hired.personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      realPeople(t);
      const hired = await hire(t, { legalEntityId: subject.legalEntityId, start: day('2019-01-02') });
      return { request: { method: 'GET', params: { personId: hired.personId } }, markers: [hired.id] };
    },
    expect: 'absent',
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/team/completeness',
  route: teamCompletenessRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/relationships/[relationshipId]/request-documents',
  route: requestDocumentsRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const hired = await hire(t, { legalEntityId: legalEntityId!, start: day('2019-01-02') });
    return { method: 'POST', params: { relationshipId: hired.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/document-policies',
  route: policiesRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ policies: expect.any(Array) }),
});

describeAccessCases({
  name: 'PUT /api/huvela/ui/people/document-policies',
  route: savePolicyRoute,
  arrange: async () => ({
    method: 'PUT',
    headers: { 'if-match': '0' },
    body: { type: 'education_certificate', subject: 'person', dataClass: 'personal_identity', retentionRule: 'labour.records', tracksExpiry: false, uploadedBy: ['self'], readBy: ['hr'] },
  }),
  // The other Organization's catalog does not hold the type: nothing of the first one is reached.
  anotherOrganization: response => expect(response.body).toMatchObject({ code: 'invalid_input' }),
});

describe('the Processing Registry', () => {
  it('declares the policies and requirements with no personal data', async () => {
    const [record] = documentsPrivacy;
    expect(record).toMatchObject({ activity: 'people.document_rules', dataClasses: [] });
    expect(record.tables).toEqual([peopleDocumentTypePolicy, peopleDocumentRequirement]);
  });
});

describe('a Document already issued', () => {
  it('is what the requirement reads, about the Person', async () => {
    const { t, entity } = await specialist();
    const hired = await hire(t, { legalEntityId: entity, start: day('2019-01-02') });
    const stored = await storeDocument(t.ctx, { type: 'identity_document', personId: hired.personId, legalEntityId: entity, dataClass: 'personal_identity', expiresOn: day('2030-01-01'), file: pdf('id') });
    expect((await getDocument(t.ctx, { id: stored.id })).current).not.toBeNull();
    expect(await statusOf(t, hired.id, 'identity_document')).toMatchObject({ state: 'satisfied', documentId: stored.id, renewOn: '2030-01-01' });
  });
});

describe('the demo', () => {
  it('seeds policies and requirements, a missing proof of address with its Task, an upload to review, the pre-hire failing completeness and a requirement held outside', async () => {
    registerProcessingDeclarations(privacyDeclarations);
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('people') });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${JSON.stringify(loaded)}`);
    const s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    await grantFor(t, t, { capabilities: PEOPLE });

    const rules = await documentRequirementRules(ctx, {});
    expect(rules.requirements.find(item => item.packKey === 'employment_contract')?.heldOutside?.reason).toMatch(/papel/);
    expect(rules.requirements.some(item => item.source === 'organization' && item.type === 'education_certificate' && item.severity === 'block')).toBe(true);
    expect((await documentPolicies(ctx, {})).policies.find(item => item.type === 'proof_of_address')).toMatchObject({ source: 'organization', tracksExpiry: true });

    const payroll = s.persona('payroll_analyst');
    const address = (await documentRequirements(ctx, { relationshipId: payroll.relationshipId, date: s.anchor })).statuses.find(item => item.type === 'proof_of_address');
    expect(address).toMatchObject({ state: 'missing', request: { state: 'open' } });
    expect(address?.request?.taskId ?? (await t.db.select().from(taskList).where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.subjectId, payroll.relationshipId), eq(taskList.templateKey, 'people.document_request.proof_of_address')))).length).toBeTruthy();

    const queue = await reviewQueue(ctx, {});
    expect(queue.items.some(item => item.personId === s.persona('employee').personId && item.type === 'education_certificate')).toBe(true);

    const preHire = s.relationship(s.cases.preHire).id;
    const findings = (await completeness(ctx, { relationshipIds: [preHire], purpose: 'confirmation', date: s.anchor })).get(preHire)!;
    expect(findings.some(item => item.severity === 'block' && item.requirement.documentType === 'education_certificate')).toBe(true);
  }, 300_000);
});
