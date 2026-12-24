/**
 * Operation group `hiring` of the `journeys` area through the area's entry point (ADR 0075, ADR
 * 0081, ADR 0083), on the real people area: a case opened from a draft (idempotent), from the
 * new-person page's hand-over (`drafting` until HR drafts) and from the recruiting hand-over
 * (`start`, `amend`, `cancel`); sections sent by the hire under the `pre_hire` Actor Stage,
 * returned with a reason and accepted (applied through the people area), and entered by HR as
 * assisted entry; the Hiring Document Kit generated and signed on paper; Cleared to Start with its
 * reasons; formalization through the people area's confirmation and its check; cancellation; the
 * manager's view once released; typed errors, audit events, events; the Processing Registry; access
 * cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelHiring, clearance, formalize, generateKit, hiringCase, hiringCases, hiringParticipant, journey, myHiring, openHiringCase, recordExternalSignature,
  recruitingHandover, reviewSection, submitSection, teamHiring,
} from '../../../server/areas/journeys';
import { defaults as journeysDefaults } from '../../../server/areas/journeys/defaults';
import { journeysCollectionSection, journeysHiringCase } from '../../../server/areas/journeys/schema';
import {
  confirmRelationship, createPerson, draftRelationship, handOverHiring, peoplePortAdapter, personalData, relationshipsOf,
} from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { privacyDeclarations } from '../../../server/composition';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { createTemplate } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import caseRoute from '../../../server/api/huvela/ui/journeys/hiring/[caseId].get';
import casesRoute from '../../../server/api/huvela/ui/journeys/hiring/index.get';
import mineRoute from '../../../server/api/huvela/ui/journeys/hiring/mine/index.get';
import {
  type AccessSubject, type TestContext, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';
import { placementFacts } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
/** Eighteen days after the test's today (2026-11-14). */
const START = day('2026-12-02');
const HR = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.hiring.view', 'huvela.hiring.manage', 'huvela.documents.view', 'huvela.documents.manage', 'huvela.journeys.view',
  'huvela.journeys.manage', 'huvela.tasks.use',
];

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
if (journeysDefaults) registerDefaults('journeys', journeysDefaults);

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
  vi.restoreAllMocks();
});

/** The people port answered by the people area itself, as in production. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface World {
  readonly t: TestContext;
  readonly le: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [le] = await testLegalEntities(t, 1);
  return { t, le: le! };
}

let names = 0;

async function person(w: World, given = 'Ana'): Promise<Id> {
  names += 1;
  const created = await createPerson(w.t.ctx, { civilIdentity: { legalName: `${given} Pereira ${names}`, givenNames: given, familyNames: `Pereira ${names}`, birthDate: day('1995-04-12') } });
  return created.id;
}

async function draftFor(w: World, personId: Id, start = START): Promise<Id> {
  const drafted = await draftRelationship(w.t.ctx, { personId, legalEntityId: w.le, kind: 'employee', start, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(w.t, w.le) });
  return drafted.relationship.id;
}

async function openFor(w: World): Promise<{ personId: Id; relationshipId: Id; caseId: Id }> {
  const personId = await person(w);
  const relationshipId = await draftFor(w, personId);
  const opened = await openHiringCase(w.t.ctx, { personId, relationshipId });
  return { personId, relationshipId, caseId: opened.caseId };
}

/** The pre-hire signed in early, linked to their Person (ADR 0081). */
async function preHireUser(w: World, personId: Id): Promise<TestContext> {
  const user = await w.t.asUser({ id: `pre-hire-${personId}`, name: 'Pré-admitida' }, { permissions: ['huvela.hiring.participate', 'huvela.self.use'] });
  await linkFor(w.t, user, personId);
  return user;
}

const VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'people.contact': { personalEmail: 'ana.pereira@exemplo.pt', personalPhone: '+351 912 000 111' },
  'people.address': { line1: 'Rua das Amoreiras, 12', city: 'Lisboa', postalCode: '1250-020', country: 'pt' },
  'people.emergency_contact': { name: 'Rui Pereira', relation: 'parent', phone: '+351 913 000 222' },
};

const sectionOf = async (w: World, caseId: Id, key: string) => (await hiringCase(w.t.ctx, { caseId })).sections.find(item => item.key === key)!;

/** HR enters and accepts every section still open (assisted entry). */
async function completeSections(w: World, caseId: Id): Promise<void> {
  for (const key of Object.keys(VALUES)) {
    const before = await sectionOf(w, caseId, key);
    if (before.state === 'accepted') continue;
    const sent = await submitSection(w.t.ctx, { caseId, section: key, values: VALUES[key]! }, { expectedVersion: before.version });
    await reviewSection(w.t.ctx, { caseId, section: key, outcome: 'accept' }, { expectedVersion: sent.version });
  }
}

async function refusal(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const ruleOf = (error: HuvelaError) => (error.toJSON().details as { rule?: string } | undefined)?.rule;
const auditActions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);
const eventsOf = async (t: TestContext, type: string) => t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
/** The hand-over runs inside the caller's command (ADR 0075): a recruiting command, here. */
const accepting = defineCommand('test.acceptOffer', async (ctx, run: (ctx: CommandContext) => Promise<unknown>) => {
  const out = await run(ctx);
  await recordTestAuditEvent(ctx, 'test.offer.accepted');
  return out;
});
const inRecruiting = <T>(t: TestContext, run: (ctx: CommandContext) => Promise<T>): Promise<T> => accepting(t.ctx, run) as Promise<T>;
const upload = (name: string) => ({ name, content: Buffer.from(`%PDF-1.4\n% ${name}\n%%EOF\n`).toString('base64') });

describe('opening a Hiring Case', () => {
  it('opens from a draft relationship with the people area\'s sections, and again returns the same case', async () => {
    const w = await world();
    const personId = await person(w);
    const relationshipId = await draftFor(w, personId);
    const opened = await openHiringCase(w.t.ctx, { personId, relationshipId });
    expect(opened).toMatchObject({ relationshipId, state: 'collecting', created: true });
    const again = await openHiringCase(w.t.ctx, { personId, relationshipId });
    expect(again).toMatchObject({ caseId: opened.caseId, created: false });
    const view = await hiringCase(w.t.ctx, { caseId: opened.caseId });
    expect(view.sections.map(item => [item.key, item.state, item.participantState])).toEqual([
      ['people.contact', 'needed', 'your_action'],
      ['people.address', 'needed', 'your_action'],
      ['people.emergency_contact', 'needed', 'your_action'],
    ]);
    expect(view).toMatchObject({ start: START, originalStart: START, participation: 'assisted', may: { manage: true, formalize: false } });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.hiring_case.opened', 'journeys.hiring_case.drafted', 'journeys.hiring_case.open_repeated']));
    expect(await eventsOf(w.t, 'journeys.hiring.opened.v1')).toHaveLength(1);
  });

  it('drafts the relationship itself when given the draft', async () => {
    const w = await world();
    const personId = await person(w);
    const opened = await openHiringCase(w.t.ctx, { personId, draft: { legalEntityId: w.le, kind: 'employee', start: START, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(w.t, w.le) } });
    const [relationship] = await relationshipsOf(w.t.ctx, { personId });
    expect(relationship).toMatchObject({ id: opened.relationshipId, recordState: 'draft', start: START });
  });

  it('waits `drafting` after the new-person page\'s hand-over until HR drafts the relationship', async () => {
    const w = await world();
    const personId = await person(w);
    const handed = await handOverHiring(w.t.ctx, { personId });
    expect(handed.to).toBe(`/huvela/journeys/hiring/${handed.caseId}`);
    expect((await hiringCase(w.t.ctx, { caseId: handed.caseId })).state).toBe('drafting');
    const relationshipId = await draftFor(w, personId);
    const attached = await openHiringCase(w.t.ctx, { personId });
    expect(attached).toMatchObject({ caseId: handed.caseId, relationshipId, state: 'collecting', created: false });
  });

  it('refuses a relationship that is not a draft, and a reader without the Permission', async () => {
    const w = await world();
    const personId = await person(w);
    const relationshipId = await draftFor(w, personId);
    await confirmRelationship(w.t.ctx, { relationshipId });
    const confirmed = await refusal(openHiringCase(w.t.ctx, { personId, relationshipId }));
    expect([confirmed.code, ruleOf(confirmed)]).toEqual(['domain_rule_violated', 'relationship_not_draft']);
    const outsider = await w.t.asUser({ id: 'outsider', name: 'Outsider' }, { permissions: ['huvela.self.use'] });
    expect((await refusal(hiringCases(outsider.ctx, {}))).code).toBe('no_permission');
  });
});

describe('Collection Sections', () => {
  it('are sent by the pre-hire, returned with a reason, sent again and accepted into the people area', async () => {
    const w = await world();
    const { personId, caseId } = await openFor(w);
    const hire = await preHireUser(w, personId);
    expect(await hiringParticipant(hire.ctx, {})).toEqual({ caseId, personId, capabilities: ['section.fill', 'document.upload', 'acceptance.accept'] });
    expect(await hiringParticipant(w.t.ctx, {})).toBeNull();

    const first = (await myHiring(hire.ctx, {})).sections.find(item => item.key === 'people.contact')!;
    const sent = await submitSection(hire.ctx, { caseId, section: 'people.contact', values: { personalEmail: 'ana@exemplo', personalPhone: '+351 912 000 111' } }, { expectedVersion: first.version })
      .then(() => null, (error: unknown) => error as HuvelaError);
    expect([sent?.code, ruleOf(sent!)]).toEqual(['invalid_input', 'field_shape']);
    const submitted = await submitSection(hire.ctx, { caseId, section: 'people.contact', values: VALUES['people.contact']! }, { expectedVersion: first.version });
    expect(submitted).toMatchObject({ state: 'submitted', caseState: 'collecting' });

    const noReason = await refusal(reviewSection(w.t.ctx, { caseId, section: 'people.contact', outcome: 'return' }, { expectedVersion: submitted.version }));
    expect([noReason.code, ruleOf(noReason)]).toEqual(['invalid_input', 'return_reason_required']);
    const returned = await reviewSection(w.t.ctx, { caseId, section: 'people.contact', outcome: 'return', reason: 'Use o e-mail pessoal, não o da escola.' }, { expectedVersion: submitted.version });
    expect(returned.state).toBe('returned');
    const mine = (await myHiring(hire.ctx, {})).sections.find(item => item.key === 'people.contact')!;
    expect(mine).toMatchObject({ participantState: 'your_action', returnReason: 'Use o e-mail pessoal, não o da escola.', values: VALUES['people.contact'] });

    const again = await submitSection(hire.ctx, { caseId, section: 'people.contact', values: VALUES['people.contact']! }, { expectedVersion: returned.version });
    const own = await refusal(reviewSection(hire.ctx, { caseId, section: 'people.contact', outcome: 'accept' }, { expectedVersion: again.version }));
    expect(own.code).toBe('no_permission');
    await reviewSection(w.t.ctx, { caseId, section: 'people.contact', outcome: 'accept' }, { expectedVersion: again.version });
    expect((await personalData(w.t.ctx, { personId })).contact).toMatchObject({ personalEmail: 'ana.pereira@exemplo.pt', personalPhone: '+351 912 000 111' });
    const [row] = await w.t.db.select().from(journeysCollectionSection).where(and(eq(journeysCollectionSection.caseId, caseId), eq(journeysCollectionSection.sectionKey, 'people.contact')));
    expect(row).toMatchObject({ state: 'accepted', enteredBy: 'subject', draft: null });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.collection_section.submitted', 'journeys.collection_section.returned', 'journeys.collection_section.accepted']));
    await expect(submitSection(hire.ctx, { caseId, section: 'people.contact', values: VALUES['people.contact']! }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'section_accepted' } });
  });

  it('records HR\'s assisted entry as such, and moves the case to ready once everything is accepted', async () => {
    const w = await world();
    const { caseId } = await openFor(w);
    const before = await sectionOf(w, caseId, 'people.address');
    await submitSection(w.t.ctx, { caseId, section: 'people.address', values: VALUES['people.address']! }, { expectedVersion: before.version });
    const entered = await sectionOf(w, caseId, 'people.address');
    expect(entered).toMatchObject({ state: 'submitted', enteredBy: 'staff', values: { line1: 'Rua das Amoreiras, 12', country: 'PT' } });
    expect(await auditActions(w.t)).toContain('journeys.collection_section.entered_by_staff');
    await reviewSection(w.t.ctx, { caseId, section: 'people.address', outcome: 'accept' }, { expectedVersion: entered.version });
    await completeSections(w, caseId);
    const view = await hiringCase(w.t.ctx, { caseId });
    expect(view.sections.every(item => item.state === 'accepted')).toBe(true);
    expect(view).toMatchObject({ state: 'ready', may: { formalize: true } });
    expect(await eventsOf(w.t, 'journeys.hiring.ready.v1')).toHaveLength(1);
  });

  it('refuses a section the case does not ask', async () => {
    const w = await world();
    const { caseId } = await openFor(w);
    const unknown = await refusal(submitSection(w.t.ctx, { caseId, section: 'people.bank_account', values: {} }));
    expect([unknown.code, ruleOf(unknown)]).toEqual(['invalid_input', 'section_unknown']);
  });
});

describe('the Hiring Document Kit', () => {
  it('generates the contract from the Organization\'s template and completes it with the hire\'s hand-signed copy', async () => {
    const w = await world();
    const { personId, caseId } = await openFor(w);
    await createTemplate(w.t.ctx, { code: 'contrato', name: 'Contrato de trabalho', type: 'employment_contract', dataClass: 'employment', title: 'Contrato', body: '<p>Contrato de trabalho.</p>' });
    const generated = await generateKit(w.t.ctx, { caseId });
    expect(generated.generated).toHaveLength(1);
    const [contract] = (await hiringCase(w.t.ctx, { caseId })).kit;
    expect(contract).toMatchObject({ itemKey: 'journeys.employment_contract', state: 'pending', documentType: 'employment_contract' });
    expect(contract!.signers).toEqual([expect.objectContaining({ role: 'subject', personId, state: 'pending', requestId: expect.any(String) })]);
    const hire = await preHireUser(w, personId);
    expect((await myHiring(hire.ctx, {})).kit[0]!.myRequestId).toBe(contract!.signers[0]!.requestId);
    const again = await refusal(generateKit(w.t.ctx, { caseId }));
    expect(ruleOf(again)).toBe('kit_complete');

    const signed = await recordExternalSignature(w.t.ctx, {
      caseId, kitDocumentId: contract!.id, signerId: contract!.signers[0]!.id, signedDocument: { file: upload('contrato-assinado.pdf') }, signedOn: day('2026-11-13'),
    }, { expectedVersion: contract!.version });
    expect(signed.state).toBe('complete');
    expect((await hiringCase(w.t.ctx, { caseId })).kit[0]).toMatchObject({ state: 'complete', method: 'on_paper', signedOn: '2026-11-13' });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.kit_document.generated', 'journeys.kit_document.signature_recorded', 'documents.acceptance.recorded_on_behalf']));
  });

  it('waits for the signed copy itself when the Organization has no template of the type', async () => {
    const w = await world();
    const { caseId } = await openFor(w);
    await generateKit(w.t.ctx, { caseId });
    const [contract] = (await hiringCase(w.t.ctx, { caseId })).kit;
    expect(contract).toMatchObject({ state: 'pending', documentId: null, signers: [] });
    const missing = await refusal(recordExternalSignature(w.t.ctx, { caseId, kitDocumentId: contract!.id, signerId: null, signedDocument: { file: upload('x.pdf') } }, { expectedVersion: contract!.version + 1 }));
    expect(missing.code).toBe('version_conflict');
    await recordExternalSignature(w.t.ctx, { caseId, kitDocumentId: contract!.id, signedDocument: { file: upload('contrato-assinado.pdf'), title: 'Contrato assinado' } }, { expectedVersion: contract!.version });
    expect((await hiringCase(w.t.ctx, { caseId })).kit[0]).toMatchObject({ state: 'complete', method: 'on_paper', documentId: expect.any(String) });
  });
});

describe('Cleared to Start, formalization and cancellation', () => {
  it('clears a formalized case with a signed kit when occupational health requires no exam', async () => {
    const w = await world();
    const { relationshipId, caseId } = await openFor(w);
    const before = await clearance(w.t.ctx, { relationshipId, date: START });
    expect(before.state).toBe('not_cleared');
    expect(before.reasons!.map(item => item.code)).toEqual(expect.arrayContaining(['kit_missing', 'not_formalized']));
    // The exam's reason is shown only to a reader with `health_occupational`, and counted otherwise.
    expect(before.reasons!.length + before.hidden).toBe(3);

    const early = await refusal(formalize(w.t.ctx, caseId, { expectedVersion: (await hiringCase(w.t.ctx, { caseId })).version }));
    expect([early.code, ruleOf(early)]).toEqual(['domain_rule_violated', 'case_not_ready']);
    const direct = await refusal(confirmRelationship(w.t.ctx, { relationshipId }));
    expect(ruleOf(direct)).toBe('sections_pending');

    await completeSections(w, caseId);
    await generateKit(w.t.ctx, { caseId });
    const [contract] = (await hiringCase(w.t.ctx, { caseId })).kit;
    await recordExternalSignature(w.t.ctx, { caseId, kitDocumentId: contract!.id, signedDocument: { file: upload('contrato.pdf') } }, { expectedVersion: contract!.version });
    const ready = await hiringCase(w.t.ctx, { caseId });
    const formalized = await formalize(w.t.ctx, caseId, { expectedVersion: ready.version });
    expect(formalized.state).toBe('formalized');
    const [relationship] = await relationshipsOf(w.t.ctx, { personId: ready.personId });
    expect(relationship!.recordState).toBe('confirmed');
    const view = await hiringCase(w.t.ctx, { caseId });
    expect(view.onboardingJourneyId).not.toBeNull();
    expect((await journey(w.t.ctx, { id: view.onboardingJourneyId! })).state).toBe('open');
    expect(await eventsOf(w.t, 'journeys.hiring.formalized.v1')).toHaveLength(1);

    expect((await hiringCases(w.t.ctx, { cleared: 'not_cleared' })).map(item => item.id)).not.toContain(caseId);
    expect(await clearance(w.t.ctx, { relationshipId, date: START })).toMatchObject({ state: 'cleared', reasons: [], hidden: 0 });
    const twice = await refusal(formalize(w.t.ctx, caseId, { expectedVersion: formalized.version }));
    expect(ruleOf(twice)).toBe('case_formalized');
    const late = await refusal(cancelHiring(w.t.ctx, { caseId, reason: 'Desistiu' }, { expectedVersion: formalized.version }));
    expect(ruleOf(late)).toBe('case_formalized');
  });

  it('cancels a case with its relationship, voids the kit and tells who listens', async () => {
    const w = await world();
    const { personId, caseId } = await openFor(w);
    await generateKit(w.t.ctx, { caseId });
    const view = await hiringCase(w.t.ctx, { caseId });
    const noReason = await refusal(cancelHiring(w.t.ctx, { caseId, reason: ' ' }, { expectedVersion: view.version }));
    expect(ruleOf(noReason)).toBe('reason_required');
    await cancelHiring(w.t.ctx, { caseId, reason: 'A pessoa recusou a vaga.' }, { expectedVersion: view.version });
    const [relationship] = await relationshipsOf(w.t.ctx, { personId });
    expect(relationship!.recordState).toBe('cancelled');
    const after = await hiringCase(w.t.ctx, { caseId });
    expect(after).toMatchObject({ state: 'cancelled', cancelReason: 'A pessoa recusou a vaga.', cleared: null });
    expect(after.kit.map(item => item.state)).toEqual(['void']);
    expect(await eventsOf(w.t, 'journeys.hiring.cancelled.v1')).toHaveLength(1);
    expect(await eventsOf(w.t, 'people.relationship.cancelled.v1')).toHaveLength(1);
    await drainOutbox(w.t.ctx);
    expect((await hiringCase(w.t.ctx, { caseId })).state).toBe('cancelled');
  });

  it('follows a relationship cancelled from the Employment tab', async () => {
    const w = await world();
    const { caseId, relationshipId } = await openFor(w);
    const { cancelRelationship } = await import('../../../server/areas/people');
    await cancelRelationship(w.t.ctx, { relationshipId, reason: 'Vaga cancelada.' });
    await drainOutbox(w.t.ctx);
    expect((await hiringCase(w.t.ctx, { caseId })).state).toBe('cancelled');
  });
});

describe('the manager', () => {
  it('sees the incoming report only once the case is released at formalization, and never a reason', async () => {
    const w = await world();
    const managerPerson = await person(w, 'Marta');
    const managerRelationship = await draftFor(w, managerPerson, day('2020-01-02'));
    await confirmRelationship(w.t.ctx, { relationshipId: managerRelationship });
    const { relationshipId, caseId } = await openFor(w);
    const real = peoplePortAdapter.managerOf;
    vi.spyOn(w.t.people, 'managerOf').mockImplementation(async (ctx, input) => (input.relationshipId === relationshipId
      ? { relationshipId: managerRelationship, source: 'explicit', substantiveRelationshipId: managerRelationship }
      : real(ctx, input)));
    const manager = await w.t.asUser({ id: 'manager', name: 'Marta' }, { permissions: ['huvela.team.use', 'huvela.self.use'] });
    await linkFor(w.t, manager, managerPerson);
    expect(await teamHiring(manager.ctx, {})).toEqual([]);
    await completeSections(w, caseId);
    await formalize(w.t.ctx, caseId, { expectedVersion: (await hiringCase(w.t.ctx, { caseId })).version });
    expect(await teamHiring(manager.ctx, {})).toEqual([expect.objectContaining({ id: caseId, relationshipId, start: START, cleared: 'not_cleared' })]);
    expect(await clearance(manager.ctx, { relationshipId, date: START })).toMatchObject({ state: 'not_cleared', reasons: null });
    const review = await refusal(hiringCase(manager.ctx, { caseId }));
    expect(review.code).toBe('no_permission');
  });
});

describe('the recruiting hand-over', () => {
  it('starts once per offer, takes a newer revision and cancels the case in the caller\'s transaction', async () => {
    const w = await world();
    const personId = await person(w, 'Otávio');
    const facts = await placementFacts(w.t, w.le);
    const input = { offerId: 'offer-1', revision: 1, personId, legalEntityId: w.le, kind: 'employee' as const, start: START, contractTerms: { contractType: 'indefinite' as const }, facts };
    const started = await inRecruiting(w.t, ctx => recruitingHandover.start(ctx, input));
    expect(await inRecruiting(w.t, ctx => recruitingHandover.start(ctx, input))).toEqual(started);
    const [row] = await w.t.db.select().from(journeysHiringCase).where(eq(journeysHiringCase.id, started.caseId));
    expect(row).toMatchObject({ source: 'offer', sourceRef: 'offer-1', sourceRevision: 1, relationshipId: started.relationshipId });

    await createTemplate(w.t.ctx, { code: 'contrato', name: 'Contrato de trabalho', type: 'employment_contract', dataClass: 'employment', title: 'Contrato', body: '<p>Contrato.</p>' });
    await generateKit(w.t.ctx, { caseId: started.caseId });
    const moved = await refusal(inRecruiting(w.t, ctx => recruitingHandover.amend(ctx, { offerId: 'offer-1', revision: 2, start: day('2026-12-09') })));
    expect(ruleOf(moved)).toBe('start_change_unavailable');
    await inRecruiting(w.t, ctx => recruitingHandover.amend(ctx, { offerId: 'offer-1', revision: 2, documentIds: [] }));
    const kit = (await hiringCase(w.t.ctx, { caseId: started.caseId })).kit;
    expect(kit).toHaveLength(1);
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.hiring_case.amended', 'journeys.kit_document.superseded']));

    const cancelled = await inRecruiting(w.t, ctx => recruitingHandover.cancel(ctx, { offerId: 'offer-1', reason: 'Oferta retirada.' }));
    expect(cancelled).toEqual(started);
    expect(await inRecruiting(w.t, ctx => recruitingHandover.cancel(ctx, { offerId: 'offer-1', reason: 'Oferta retirada.' }))).toEqual(started);
    expect((await hiringCase(w.t.ctx, { caseId: started.caseId })).state).toBe('cancelled');
    const unknown = await refusal(inRecruiting(w.t, ctx => recruitingHandover.cancel(ctx, { offerId: 'offer-9', reason: 'x' })));
    expect(ruleOf(unknown)).toBe('offer_not_handed_over');
  });
});

describe('Processing Registry', () => {
  it('declares Hiring Cases, their sections and kit', () => {
    const declared = privacyDeclarations.find(item => item.declaration.activity === 'journeys.hiring_cases');
    expect(declared).toMatchObject({ module: 'journeys', declaration: { dataClasses: ['employment', 'personal_identity'], legalBasis: 'contract' } });
  });
});

/** A case about the matrix's subject, with a section waiting for review (the subject lives in the fake people port). */
async function arrangeCase(t: TestContext, subject?: Pick<AccessSubject, 'personId' | 'relationshipId' | 'legalEntityId'>): Promise<Id> {
  const anchors = subject ?? await (async () => {
    const [le] = await testLegalEntities(t, 1);
    const made = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START });
    return { personId: made.personId, relationshipId: made.relationshipId, legalEntityId: le! };
  })();
  const [row] = await t.db.insert(journeysHiringCase).values({
    organizationId: t.organization.id, personId: anchors.personId, relationshipId: anchors.relationshipId, legalEntityId: anchors.legalEntityId, kind: 'employee', source: 'manual', state: 'collecting',
  }).returning();
  await t.db.insert(journeysCollectionSection).values({
    organizationId: t.organization.id, caseId: row!.id, personId: anchors.personId, relationshipId: anchors.relationshipId, legalEntityId: anchors.legalEntityId,
    sectionKey: 'people.contact', state: 'submitted', enteredBy: 'subject', draft: { personalEmail: 'rita@exemplo.pt', personalPhone: '+351 910 000 000' },
  });
  return row!.id;
}

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/hiring',
    route: casesRoute,
    arrange: async (t) => {
      await arrangeCase(t);
      return {};
    },
    anotherOrganization: response => expect(response.body).toEqual([]),
    population: {
      capability: 'huvela.hiring.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeCase(t, subject);
        return { request: {}, markers: [subject.personId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/hiring/[caseId]',
    route: caseRoute,
    arrange: async t => ({ params: { caseId: await arrangeCase(t) } }),
    population: { capability: 'huvela.hiring.view', arrange: async (t, subject) => ({ request: { params: { caseId: await arrangeCase(t, subject) } } }) },
    dataClasses: {
      capability: 'huvela.hiring.view',
      classes: ['personal_identity'],
      fields: ['personalEmail'],
      arrange: async (t, subject) => ({ request: { params: { caseId: await arrangeCase(t, subject) } } }),
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/hiring/mine',
    route: mineRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toMatchObject({ participant: null, sections: [] }),
    selfOnly: {
      capability: 'huvela.hiring.participate',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeCase(t, subject);
        return { request: {}, markers: ['rita@exemplo.pt'] };
      },
    },
  });
});
