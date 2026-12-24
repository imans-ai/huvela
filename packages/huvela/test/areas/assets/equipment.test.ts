/**
 * Operation group `equipment` of the `assets` area through the area's entry point: Asset Types and
 * Assets with the import sheet, Kits resolved for a relationship, Deliveries with a Term of
 * Responsibility the worker accepts, Returns with a receipt, the carry-over between relationships,
 * Asset Requests with and without approval, Asset Occurrences, Charge Referrals (immutable, an
 * event only), the Custodian queue, My equipment, typed errors and audit events; access cases as
 * data and direct; the reference profiles; the Processing Registry; the demo share.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addProvision, asset, assetTypes, carryOver, queueCounts, custodiesOf, inventory, kitFor, myEquipment, queue, reconcileKit, recordDelivery, recordDispatch, recordReturn, referCharge,
  reportOccurrence, requestItem, requestReturn, reserve, resolveOccurrence, retireAsset, saveAsset, saveAssetType, saveEquipmentSettings, saveKit,
  storeSignedTerm, waiveProvision, withdrawRequest,
} from '../../../server/areas/assets';
import { holdings, journey, openJourney, publishTemplate, saveTemplateDraft } from '../../../server/areas/journeys';
import { ceremony, confirm, dueFor, pending, perform, received } from '../../../server/areas/issuance';
import { saveItem, saveRule } from '../../../server/areas/safety';
import { defaults as assetsDefaults } from '../../../server/areas/assets/defaults';
import { assetsChargeReferral, assetsRequest, assetsReturn } from '../../../server/areas/assets/schema';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { privacyDeclarations } from '../../../server/composition';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { decideCase } from '../../../server/kernel/approvals';
import { acceptDocument, acceptanceEvidence, acceptanceStatus, acceptanceToShow, getDocument, readLink } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { listLegalEntities } from '../../../server/kernel/structure';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { LocalDate, type ManualClock, manualClock } from '../../../server/kernel/time';
import assetRoute from '../../../server/api/huvela/ui/assets/inventory/[id].get';
import queueRoute from '../../../server/api/huvela/ui/assets/queue.get';
import mineRoute from '../../../server/api/huvela/ui/assets/mine.get';
import reconcileRoute from '../../../server/api/huvela/ui/assets/reconcile.get';
import holdingsRoute from '../../../server/api/huvela/ui/journeys/holdings.get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectImmutable, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { placementFacts, placementStructure } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const CUSTODIAN = ['huvela.people.view', 'huvela.people.manage', 'huvela.assets.request', 'huvela.assets.view', 'huvela.assets.manage', 'huvela.assets.configure', 'huvela.assets.charge_refer', 'huvela.documents.manage', 'huvela.documents.view', 'huvela.issuance.perform', 'huvela.issuance.pending_view', 'huvela.safety.equipment_issue'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
if (peopleDefaults) registerDefaults('people', peopleDefaults);
if (assetsDefaults) registerDefaults('assets', assetsDefaults);

afterEach(() => {
  vi.restoreAllMocks();
});

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** Drafts and confirms a relationship placed in the test structure. */
async function hire(t: TestContext, input: { legalEntityId: Id; start?: LocalDate; managerId?: Id; personId?: Id }): Promise<Hired> {
  names += 1;
  const personId = input.personId ?? (await createPerson(t.ctx, {
    civilIdentity: { legalName: `Lucas Ferraz ${names}`, givenNames: 'Lucas', familyNames: `Ferraz ${names}`, birthDate: day('1993-03-08'), nationalities: ['PT'] },
  })).id;
  const facts = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: 'employee', start: input.start ?? day('2025-02-03'), contractTerms: {}, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

interface World {
  readonly t: TestContext;
  readonly entity: Id;
  readonly other: Id;
  readonly types: Readonly<Record<'notebook' | 'monitor' | 'badge' | 'uniform' | 'headset', Id>>;
}

/** A Custodian with an Organization-wide Grant, two Legal Entities and the starter Asset Types. */
async function custodian(options: { clock?: ManualClock } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  realPeople(t);
  await grantFor(t, t, { capabilities: CUSTODIAN });
  const [entity, other] = await testLegalEntities(t, 2);
  await placementStructure(t);
  await ensureDefaults(t.ctx);
  const byCode = new Map((await assetTypes(t.ctx, {})).map(type => [type.code, type.id]));
  const type = (code: string) => {
    const found = byCode.get(code);
    if (!found) throw new TypeError(`no starter type ${code}`);
    return found;
  };
  return {
    t,
    entity: entity!,
    other: other!,
    types: { notebook: type('notebook'), monitor: type('monitor'), badge: type('badge'), uniform: type('uniform'), headset: type('headset') },
  };
}

let tags = 0;
async function notebook(w: World, legalEntityId = w.entity): Promise<Id> {
  tags += 1;
  return (await saveAsset(w.t.ctx, { assetTypeId: w.types.notebook, tag: `NB-${String(tags).padStart(4, '0')}`, serialNumber: `SN${tags}X`, legalEntityId })).id;
}

async function equipmentJourney(w: World, relationshipId: Id, kind: 'onboarding' | 'offboarding' | 'move', action: string, date: LocalDate) {
  await grantFor(w.t, w.t, { capabilities: ['huvela.journeys.view', 'huvela.journeys.manage', 'huvela.journeys.configure'] });
  const reference = { onboarding: 'start_date', offboarding: 'last_day_worked', move: 'effective_date' }[kind];
  const draft = await saveTemplateDraft(w.t.ctx, {
    kind,
    name: 'Equipamentos',
    selection: [],
    definition: {
      phases: [{ key: 'equipment', title: 'Equipamentos' }],
      items: [{
        key: 'equipment', title: 'Equipamentos', phase: 'equipment', class: 'operational', required: true,
        owner: { kind: 'role', role: 'subject' },
        due: { kind: 'reference', reference, offset: 0, unit: 'calendar', direction: 'after' },
        dependsOn: [], conditions: [], completion: { kind: 'action', action, params: {} },
      }],
    },
  });
  const published = await publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
  const input = { kind, relationshipId, trigger: { kind: 'manual' as const, ref: action }, referenceDates: { [reference]: date }, templateVersionId: published.current!.id };
  const opened = await openJourney(w.t.ctx, input);
  return { input, opened, status: async () => (await journey(w.t.ctx, { id: opened.journeyId })).items[0]?.actionStatus };
}

describe('equipment in a Journey', () => {
  it('opens one Provision per Kit line and waits for the original term to be accepted on paper', async () => {
    const w = await custodian();
    const worker = await hire(w.t, { legalEntityId: w.entity });
    await saveKit(w.t.ctx, { name: 'Kit', lines: [
      { kind: 'asset_type', assetTypeId: w.types.notebook, quantity: 1 },
      { kind: 'asset_type', assetTypeId: w.types.badge, quantity: 1 },
    ] });
    const run = await equipmentJourney(w, worker.id, 'onboarding', 'assets.provide_equipment', TODAY);
    expect(await openJourney(w.t.ctx, run.input)).toMatchObject({ journeyId: run.opened.journeyId, created: false });
    const lines = (await queue(w.t.ctx, {})).provide;
    expect(lines).toHaveLength(2);
    const provision = lines.find(line => line.assetTypeId === w.types.notebook)!;
    const badge = lines.find(line => line.assetTypeId === w.types.badge)!;
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: worker.id }, lines: [
      { provisionId: provision.id, assetId: await notebook(w), conditionOut: 'good' },
    ] });
    await waiveProvision(w.t.ctx, { provisionId: badge.id, reason: 'Já tem crachá' });
    expect(await run.status()).toBe('open');
    const term = (await queue(w.t.ctx, {})).terms[0]!;
    const outsider = await w.t.asUser({ id: 'term-outsider', name: 'Outside Reader' }, { permissions: ['huvela.assets.view', 'huvela.self.use'] });
    await expect(readLink(outsider.ctx, { versionId: term.termVersionId })).rejects.toMatchObject({ code: 'not_found' });
    const printer = await w.t.asUser({ id: 'term-printer', name: 'Term Custodian' }, { permissions: ['huvela.assets.view', 'huvela.self.use'] });
    await grantFor(w.t, printer, { capabilities: ['huvela.assets.view'], legalEntityIds: [w.entity] });
    expect(await readLink(printer.ctx, { versionId: term.termVersionId })).toMatchObject({ disposition: 'attachment' });
    const scan = { deliveryId: delivered.deliveryId, file: { name: 'termo-assinado.pdf', bytes: new TextEncoder().encode('%PDF-1.4\nTermo assinado') } };
    await expect(storeSignedTerm(w.t.ctx, scan, { expectedVersion: term.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await storeSignedTerm(w.t.ctx, scan, { expectedVersion: term.version });
    const request = await acceptanceStatus(w.t.ctx, { requestId: delivered.termRequestId! });
    expect(request.state).toBe('accepted');
    expect(await acceptanceEvidence(w.t.ctx, { acceptanceId: request.acceptanceId! })).toMatchObject({
      requestId: delivered.termRequestId, authenticationMethod: 'recorded_on_behalf', hostUserId: w.t.session.user.id, personId: worker.personId,
    });
    expect((await queue(w.t.ctx, {})).terms).toEqual([]);
    expect(await run.status()).toBe('done');
  });

  it('lists held Custodies and keeps offboarding open until each return is received or referred', async () => {
    const w = await custodian();
    const worker = await hire(w.t, { legalEntityId: w.entity });
    const due = LocalDate.addDays(TODAY, 5);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: worker.id }, lines: [
      { assetId: await notebook(w), conditionOut: 'good' }, { assetId: await notebook(w), conditionOut: 'good' },
    ] });
    const [returned, missing] = delivered.custodyIds;
    await requestReturn(w.t.ctx, { relationshipId: worker.id, custodyIds: [returned!], dueOn: due });
    const run = await equipmentJourney(w, worker.id, 'offboarding', 'assets.collect_returns', due);
    expect((await holdings(w.t.ctx, { relationshipId: worker.id, date: due })).holdings).toEqual(expect.arrayContaining(
      delivered.custodyIds.map(id => expect.objectContaining({ ref: id, source: 'assets.custody', proposedAction: 'return' })),
    ));
    expect((await queue(w.t.ctx, {})).returns).toHaveLength(2);
    const reported = await reportOccurrence(w.t.ctx, { custodyId: missing!, kind: 'not_returned', occurredOn: TODAY, description: 'Item não devolvido' });
    await referCharge(w.t.ctx, { occurrenceId: reported.id, reason: 'Item não devolvido' });
    expect(await run.status()).toBe('open');
    await recordReturn(w.t.ctx, { custodyId: returned!, condition: 'good', reason: 'returned' });
    expect(await run.status()).toBe('done');
  });

  it('uses the move effective date and proposes changes without transferring Custody', async () => {
    const w = await custodian();
    const effective = LocalDate.addDays(TODAY, 5);
    const worker = await hire(w.t, { legalEntityId: w.entity });
    const delivery = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: worker.id }, lines: [
      { assetId: await notebook(w), conditionOut: 'good' },
    ] });
    const structure = await placementStructure(w.t);
    await saveKit(w.t.ctx, { name: 'Kit do cargo', predicates: { jobIds: [structure.jobId] }, lines: [
      { kind: 'asset_type', assetTypeId: w.types.monitor, quantity: 1 },
    ] });
    const run = await equipmentJourney(w, worker.id, 'move', 'assets.reconcile_kit', effective);
    expect(await reconcileKit(w.t.ctx, { relationshipId: worker.id, date: effective })).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'add', assetTypeId: w.types.monitor, quantity: 1 }),
      expect.objectContaining({ action: 'return', custodyId: delivery.custodyIds[0] }),
    ]));
    const view = await queue(w.t.ctx, {});
    expect(view.provide).toMatchObject([{ assetTypeId: w.types.monitor, state: 'planned' }]);
    expect(view.returns).toMatchObject([{ custodyId: delivery.custodyIds[0], dueOn: effective }]);
    expect(await custodiesOf(w.t.ctx, { relationshipId: worker.id })).toHaveLength(1);
    expect(await run.status()).toBe('open');
  });
});

/** The person's own session, linked to the Person. */
async function self(t: TestContext, personId: Id, id: string, permissions: string[] = ['huvela.self.use', 'huvela.assets.request']): Promise<TestContext> {
  const user = await t.asUser({ id }, { permissions: permissions as never });
  await linkFor(t, user, personId);
  realPeople(user);
  return user;
}

async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: Id[] | null = null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key);
  if (!profile) throw new TypeError(`no profile ${key}`);
  await grantAccess(admin.ctx, {
    userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant', reason: 'Test',
  });
}

const eventsOf = async (t: TestContext, type: string) => (await t.db.select().from(outboxEvent)
  .where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type))));

const auditActions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);

describe('Assets at the Issuance counter', () => {
  it('hands over a Kit uniform and a reserved notebook alongside PPE under separate statements in one ceremony', async () => {
    const w = await custodian();
    const worker = await hire(w.t, { legalEntityId: w.entity });
    const employee = await self(w.t, worker.personId, 'mixed-receipt');
    await saveAssetType(w.t.ctx, { id: w.types.uniform, code: 'uniform', name: 'Uniforme', tracking: 'quantity', termRequired: true }, { expectedVersion: 1 });
    await saveKit(w.t.ctx, { name: 'Produção', lines: [{ kind: 'asset_type', assetTypeId: w.types.uniform, quantity: 3 }] });
    const provision = await addProvision(w.t.ctx, { relationshipId: worker.id, assetTypeId: w.types.notebook, quantity: 1 });
    const assetId = await notebook(w);
    await reserve(w.t.ctx, { provisionId: provision.ids[0]!, assetId });
    await saveRule(w.t.ctx, { code: 'fixture-boots', kind: 'equipment', target: 'boots', from: TODAY });
    const boots = await saveItem(w.t.ctx, { legalEntityId: w.entity, type: 'boots', details: { manufacturer: 'Fictional', model: 'Boots', durable: false, sizes: [], certificate: null, serial: null } });
    const due = await dueFor(w.t.ctx, { relationshipId: worker.id });
    const limited = await w.t.asUser({ id: 'mixed-cover' }, { permissions: ['huvela.issuance.perform', 'huvela.assets.manage'] });
    realPeople(limited);
    await grantFor(w.t, limited, { capabilities: ['huvela.issuance.perform'] });
    await grantFor(w.t, limited, { capabilities: ['huvela.assets.manage'], legalEntityIds: [w.other] });
    const hidden = await dueFor(limited.ctx, { relationshipId: worker.id });
    expect(hidden.lines).toEqual([]);
    expect(hidden.elsewhere).toBe(3);
    const uniform = due.lines.find(line => line.source === 'assets' && line.reason === 'kit');
    const notebookLine = due.lines.find(line => line.source === 'assets' && line.key === provision.ids[0]);
    expect(uniform?.label).toBe('Uniforme');
    expect(notebookLine?.options.map(option => option.id)).toEqual([assetId]);
    const sitting = await perform(w.t.ctx, { relationshipId: worker.id, place: 'Almoxarifado', selections: [
      { source: 'assets', key: uniform!.key, quantity: 3, condition: 'good' },
      { source: 'assets', key: notebookLine!.key, optionId: assetId, quantity: 1, condition: 'worn' },
      { source: 'safety', key: 'boots', optionId: boots.id, quantity: 1, guidance: 'Check the fit', exceptionReason: 'Fictional catalogue' },
    ] });
    expect((await dueFor(w.t.ctx, { relationshipId: worker.id })).lines.filter(line => line.source === 'assets')).toEqual([]);
    const show = await ceremony(employee.ctx, { issuanceIds: [sitting.id] });
    expect(show.items).toHaveLength(2);
    expect(show.items[0]?.contentHash).not.toBe(show.items[1]?.contentHash);
    expect(await confirm(employee.ctx, { issuanceIds: [sitting.id], hash: show.hash, locale: show.locale, confirmed: true })).toMatchObject({ confirmed: 3 });
    expect(await received(employee.ctx)).toMatchObject({ sittings: [{ id: sitting.id, state: 'confirmed' }], direct: [] });
    expect((await custodiesOf(w.t.ctx, { relationshipId: worker.id })).map(row => row.quantity).sort()).toEqual([1, 3]);
    expect(await auditActions(w.t)).toContain('assets.delivery.recorded');
  });

  it('routes nonreceipt to the Assets queue and reflects a recatalogued holding without a physical receipt', async () => {
    const w = await custodian();
    const worker = await hire(w.t, { legalEntityId: w.entity });
    const employee = await self(w.t, worker.personId, 'disputed-assets');
    const assetId = await notebook(w);
    const provision = await addProvision(w.t.ctx, { relationshipId: worker.id, assetTypeId: w.types.notebook, quantity: 1 });
    const direct = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: worker.id }, lines: [{ assetTypeId: w.types.uniform, quantity: 2, conditionOut: 'good' }] });
    expect((await received(employee.ctx)).direct).toMatchObject([{ source: 'assets', ownerRef: direct.custodyIds[0], quantity: 2 }]);
    const sitting = await perform(w.t.ctx, { relationshipId: worker.id, place: 'Almoxarifado', selections: [{ source: 'assets', key: provision.ids[0]!, optionId: assetId, quantity: 1, condition: 'good' }] });
    const line = (await received(employee.ctx)).sittings[0]!.lines[0]!;
    const account = 'Não recebi este notebook.';
    await confirm(employee.ctx, { issuanceIds: [sitting.id], disputedLines: [{ lineId: line.id, account }], confirmed: true });
    expect(await pending(w.t.ctx, { scope: 'counter', olderThanDays: 0 })).toMatchObject([{ id: sitting.id, disputed: [{ id: line.id }] }]);
    const dispute = (await queue(w.t.ctx, {})).occurrences[0]!;
    expect(dispute).toMatchObject({ kind: 'not_received', description: account });
    await requestReturn(w.t.ctx, { relationshipId: worker.id, custodyIds: [dispute.custodyId], dueOn: TODAY });
    const recatalogued = await recordReturn(w.t.ctx, { custodyId: dispute.custodyId, reason: 'recatalogued' });
    expect(recatalogued).toMatchObject({ receiptDocumentId: null, custodyClosed: true, originalDeliveredAt: expect.any(String) });
    expect(await asset(w.t.ctx, { id: assetId })).toMatchObject({ state: 'retired' });
    expect((await myEquipment(employee.ctx, {})).returned).toMatchObject([{ reason: 'recatalogued', condition: null }]);
    expect((await received(employee.ctx)).sittings).toMatchObject([{ id: sitting.id, state: 'withdrawn' }]);
  });

  it('refuses a protective type with the Safety pointer', async () => {
    const w = await custodian();
    await expect(saveAssetType(w.t.ctx, { code: 'harness', name: 'Harness', tracking: 'individual', classification: 'protective' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.protective_type' });
    await saveRule(w.t.ctx, { code: 'fixture-outerwear', kind: 'equipment', target: 'protective_outerwear', from: TODAY });
    await expect(saveAssetType(w.t.ctx, { code: 'uniform', name: 'Protective outerwear', tracking: 'quantity', classification: 'ordinary' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.protective_type' });
  });
});

// ---------------------------------------------------------------------------------------------

describe('Asset Types and Assets', () => {
  it('ships the starter types over the Catalog and keeps a code once, refusing an unknown one', async () => {
    const w = await custodian();
    const types = await assetTypes(w.t.ctx, {});
    expect(types.map(type => [type.code, type.tracking]).sort()).toEqual([
      ['badge', 'individual'], ['headset', 'quantity'], ['mobile_phone', 'individual'], ['monitor', 'individual'], ['notebook', 'individual'], ['uniform', 'quantity'],
    ]);
    await expect(saveAssetType(w.t.ctx, { code: 'notebook', name: 'Outro', tracking: 'individual' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.asset_type_code_taken' });
    await expect(saveAssetType(w.t.ctx, { code: 'forklift', name: 'Empilhadeira', tracking: 'individual' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.assets.equipment.errors.asset_type_code_unknown' });
    const notebookType = types.find(type => type.code === 'notebook')!;
    const renamed = await saveAssetType(w.t.ctx, { id: notebookType.id, code: 'notebook', name: 'Notebook corporativo', tracking: 'individual', requiresApproval: true }, { expectedVersion: notebookType.version });
    expect(renamed).toMatchObject({ name: 'Notebook corporativo', requiresApproval: true, version: 2 });
    expect(await auditActions(w.t)).toContain('assets.asset_type.changed');
  });

  it('keeps a tag unique, refuses an Asset of a type tracked by quantity and retires only what nobody holds', async () => {
    const w = await custodian();
    const id = await notebook(w);
    const saved = await asset(w.t.ctx, { id });
    expect(saved).toMatchObject({ state: 'available', holder: null, history: [] });
    await expect(saveAsset(w.t.ctx, { assetTypeId: w.types.notebook, tag: saved.tag, legalEntityId: w.entity }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.tag_taken' });
    await expect(saveAsset(w.t.ctx, { assetTypeId: w.types.uniform, tag: 'UN-1', legalEntityId: w.entity }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.assets.equipment.errors.asset_type_by_quantity' });
    const person = await hire(w.t, { legalEntityId: w.entity });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    await expect(retireAsset(w.t.ctx, { id, reason: 'Venda' })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.asset_held' });
    const spare = await notebook(w);
    const retired = await retireAsset(w.t.ctx, { id: spare, reason: 'Descartado' });
    expect(retired.state).toBe('retired');
    expect((await inventory(w.t.ctx, { state: 'retired' })).map(item => item.id)).toEqual([spare]);
    expect(await auditEventsOf(w.t)).toContainEqual(expect.objectContaining({ action: 'assets.asset.retired', reason: 'Descartado' }));
  });

  it('loads Assets from the import sheet by tag and updates them on a second run', async () => {
    const w = await custodian();
    registerImportJobs({ clock: w.t.clock });
    await grantFor(w.t, w.t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
    const entities = await listLegalEntities(w.t.ctx, {});
    const taxId = entities.find(item => item.id === w.entity)!.taxId;
    const header = 'Tag [tag],Type [asset_type],Serial [serial_number],Model [model],Owner [legal_entity_tax_id],Notes [notes]';
    const run = async (lines: string[]) => {
      const started = await startRun(w.t.ctx, {
        files: [{ name: 'assets.assets.csv', content: Buffer.from([header, ...lines].join('\n'), 'utf8').toString('base64') }],
        mode: 'initial_load',
        cutoverDate: TODAY,
      });
      await validateRun(w.t.ctx, { runId: started.id }, { expectedVersion: started.version });
      await w.t.jobs.run({ name: VALIDATE_JOB });
      const validated = await getRun(w.t.ctx, { runId: started.id });
      await commitRun(w.t.ctx, { runId: validated.id }, { expectedVersion: validated.version });
      await w.t.jobs.run({ name: COMMIT_JOB });
      return getRun(w.t.ctx, { runId: started.id });
    };
    const first = await run([`NB-9001,notebook,SN9001,Notebook 14,${taxId},`, `MN-9001,monitor,SN9101,Monitor 24,${taxId},Sala 3`]);
    expect(first, JSON.stringify(first.failure)).toMatchObject({ state: 'committed', createdRecords: 2 });
    expect((await inventory(w.t.ctx, { search: '900' })).map(item => [item.tag, item.assetTypeName]).sort()).toEqual([['MN-9001', 'Monitor'], ['NB-9001', 'Notebook']]);
    const second = await run([`NB-9001,notebook,SN9001,Notebook 15,${taxId},`, `MN-9001,monitor,SN9101,Monitor 24,${taxId},Sala 3`]);
    expect(second.state).toBe('committed');
    expect((await inventory(w.t.ctx, { search: 'NB-9001' }))[0]?.model).toBe('Notebook 15');
  });
});

describe('Kits', () => {
  it('resolves every matching Kit for a relationship, with the higher quantity and its provenance', async () => {
    const w = await custodian();
    const structure = await placementStructure(w.t);
    const person = await hire(w.t, { legalEntityId: w.entity });
    const everyone = await saveKit(w.t.ctx, { name: 'Todos', lines: [{ kind: 'asset_type', assetTypeId: w.types.badge, quantity: 1 }] });
    const analysts = await saveKit(w.t.ctx, {
      name: 'Analistas',
      predicates: { jobIds: [structure.jobId] },
      lines: [{ kind: 'asset_type', assetTypeId: w.types.notebook, quantity: 1 }, { kind: 'asset_type', assetTypeId: w.types.uniform, quantity: 2 }],
    });
    await saveKit(w.t.ctx, { name: 'Matriz', predicates: { unitIds: [structure.unitId] }, lines: [{ kind: 'asset_type', assetTypeId: w.types.uniform, quantity: 3 }] });
    await saveKit(w.t.ctx, { name: 'Outra empresa', predicates: { legalEntityIds: [w.other] }, lines: [{ kind: 'asset_type', assetTypeId: w.types.headset, quantity: 1 }] });
    const resolution = await kitFor(w.t.ctx, { relationshipId: person.id, date: TODAY });
    expect(resolution.kits.map(item => [item.name, item.match])).toEqual([['Analistas', 'match'], ['Matriz', 'match'], ['Outra empresa', 'no_match'], ['Todos', 'match']]);
    const uniform = resolution.lines.find(line => line.kind === 'asset_type' && line.assetTypeId === w.types.uniform);
    expect(uniform).toMatchObject({ quantity: 3, unresolved: false });
    expect(uniform?.kitIds).toHaveLength(2);
    expect(resolution.lines.find(line => line.kind === 'asset_type' && line.assetTypeId === w.types.badge)?.kitIds).toEqual([everyone.id]);
    expect(analysts.lines).toHaveLength(2);
  });

  it('refuses a Kit without lines, a repeated line and a Work Resource line before work access exists', async () => {
    const w = await custodian();
    await expect(saveKit(w.t.ctx, { name: 'Vazio', lines: [] })).rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.kit_lines_required' });
    await expect(saveKit(w.t.ctx, { name: 'Repetido', lines: [{ kind: 'asset_type', assetTypeId: w.types.badge, quantity: 1 }, { kind: 'asset_type', assetTypeId: w.types.badge, quantity: 2 }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.kit_line_repeated', details: { issues: [{ path: ['lines', '1'] }] } });
    await expect(saveKit(w.t.ctx, { name: 'ERP', lines: [{ kind: 'work_resource', workResourceId: w.types.badge, level: 'admin' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.work_resource_unavailable' });
  });
});

describe('Deliveries and the Term of Responsibility', () => {
  it('opens one Custody per item, issues one term and asks the holder to accept it; the queue waits for it', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, {
      holder: { kind: 'relationship', relationshipId: person.id },
      lines: [
        { assetId: id, conditionOut: 'good', accessories: 'Carregador' },
        { assetTypeId: w.types.uniform, quantity: 2, conditionOut: 'good' },
      ],
      place: 'Recepção',
    });
    expect(delivered.custodyIds).toHaveLength(2);
    expect(delivered.termDocumentId).not.toBeNull();
    expect(delivered.termRequestId).not.toBeNull();
    expect((await asset(w.t.ctx, { id })).state).toBe('in_custody');
    const term = await getDocument(w.t.ctx, { id: delivered.termDocumentId! });
    expect(term).toMatchObject({ type: 'assets_responsibility_term', subject: { kind: 'assets_delivery', id: delivered.deliveryId } });
    expect((await queue(w.t.ctx, {})).terms.map(line => line.deliveryId)).toEqual([delivered.deliveryId]);
    expect(await eventsOf(w.t, 'assets.delivery.recorded.v1')).toHaveLength(1);
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['assets.delivery.recorded', 'assets.custody.opened', 'documents.acceptance.requested']));

    const worker = await self(w.t, person.personId, 'worker-term');
    const shown = await acceptanceToShow(worker.ctx, { requestId: delivered.termRequestId! });
    await acceptDocument(worker.ctx, { requestId: delivered.termRequestId!, contentHash: shown.contentHash, confirmed: true });
    expect((await queue(w.t.ctx, {})).terms).toEqual([]);
    const mine = await myEquipment(worker.ctx, {});
    expect(mine.holding.map(item => [item.assetTypeName, item.quantity, item.term.state])).toEqual(expect.arrayContaining([['Notebook', 1, 'settled'], ['Uniforme', 2, 'settled']]));
  });

  it('refuses an Asset someone holds, an individual type without an Asset and a delivery in the future', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const holder = { kind: 'relationship' as const, relationshipId: person.id };
    await recordDelivery(w.t.ctx, { holder, lines: [{ assetId: id, conditionOut: 'good' }] });
    await expect(recordDelivery(w.t.ctx, { holder, lines: [{ assetId: id, conditionOut: 'good' }] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.asset_not_available' });
    await expect(recordDelivery(w.t.ctx, { holder, lines: [{ assetTypeId: w.types.monitor, conditionOut: 'good' }] }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.assets.equipment.errors.asset_required_for_type' });
    await expect(recordDelivery(w.t.ctx, { holder, lines: [{ assetTypeId: w.types.uniform, conditionOut: 'good' }], deliveredAt: '2027-01-01T00:00:00Z' as never }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.assets.equipment.errors.delivered_in_future' });
  });

  it('delivers a reserved Asset only to the line it is reserved for', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const other = await hire(w.t, { legalEntityId: w.entity });
    const requested = await requestItem(w.t.ctx, { relationshipId: person.id, assetTypeId: w.types.notebook, justification: 'Começa na segunda' });
    expect(requested.state).toBe('approved');
    const line = (await queue(w.t.ctx, {})).provide.find(item => item.relationshipId === person.id)!;
    const id = await notebook(w);
    await reserve(w.t.ctx, { provisionId: line.id, assetId: id });
    expect((await asset(w.t.ctx, { id })).state).toBe('reserved');
    await expect(recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: other.id }, lines: [{ assetId: id, conditionOut: 'good' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.asset_not_available' });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ provisionId: line.id, conditionOut: 'good' }] });
    expect((await queue(w.t.ctx, {})).provide.filter(item => item.relationshipId === person.id)).toEqual([]);
    expect((await asset(w.t.ctx, { id })).state).toBe('in_custody');
  });
});

describe('Returns', () => {
  it('closes the Custody with the condition it came back in, gives a receipt and moves the Asset; the row is immutable', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    const equipmentOnly = await w.t.asUser({ id: 'equipment-only' }, { permissions: ['huvela.assets.manage', 'huvela.people.view'] });
    await grantFor(w.t, equipmentOnly, { capabilities: ['huvela.assets.manage', 'huvela.people.view'] });
    await expect(recordReturn(equipmentOnly.ctx, { custodyId: delivered.custodyIds[0]!, condition: 'damaged' }))
      .rejects.toMatchObject({ code: 'no_permission', params: { permission: 'huvela.documents.manage' } });
    const returned = await recordReturn(w.t.ctx, { custodyId: delivered.custodyIds[0]!, condition: 'damaged', notes: 'Tela trincada' });
    expect(returned).toMatchObject({ custodyClosed: true });
    expect(returned.receiptDocumentId).not.toBeNull();
    expect((await asset(w.t.ctx, { id }))).toMatchObject({ state: 'in_repair', holder: null, history: [{ state: 'closed', conditionIn: 'damaged', reason: 'returned' }] });
    expect(await eventsOf(w.t, 'assets.return.recorded.v1')).toHaveLength(1);
    await expect(recordReturn(w.t.ctx, { custodyId: delivered.custodyIds[0]!, condition: 'good' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.assets.equipment.errors.custody_closed' });
    await expectImmutable(w.t, assetsReturn);
    const worker = await self(w.t, person.personId, 'worker-receipt');
    const mine = await myEquipment(worker.ctx, {});
    expect(mine.holding).toEqual([]);
    expect(mine.returned).toEqual([expect.objectContaining({ assetTypeName: 'Notebook', condition: 'damaged', receiptDocumentId: returned.receiptDocumentId })]);
  });

  it('returns part of a quantity and keeps the rest held', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetTypeId: w.types.uniform, quantity: 3, conditionOut: 'good' }] });
    const custodyId = delivered.custodyIds[0]!;
    expect(await recordReturn(w.t.ctx, { custodyId, condition: 'worn', quantity: 2 })).toMatchObject({ custodyClosed: false });
    expect((await custodiesOf(w.t.ctx, { relationshipId: person.id })).map(item => [item.quantity, item.state])).toEqual([[1, 'open']]);
    await expect(recordReturn(w.t.ctx, { custodyId, condition: 'good', quantity: 2 })).rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.quantity_invalid' });
  });

  it('opens returns due, shows them to the holder and lets a remote worker record the dispatch; past the date they are overdue', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    await saveEquipmentSettings(w.t.ctx, { graceDays: 5, shippingInstructions: 'Use a caixa original.' }, { expectedVersion: 0 });
    const opened = await requestReturn(w.t.ctx, { relationshipId: person.id, custodyIds: delivered.custodyIds, dueOn: day('2026-11-10') });
    expect(opened.ids).toHaveLength(1);
    const line = (await queue(w.t.ctx, {})).returns[0]!;
    expect(line).toMatchObject({ custodyId: delivered.custodyIds[0], dueOn: '2026-11-10', overdueDays: 4, state: 'open' });
    const worker = await self(w.t, person.personId, 'worker-dispatch');
    const mine = await myEquipment(worker.ctx, {});
    expect(mine.shippingInstructions).toBe('Use a caixa original.');
    expect(mine.holding[0]?.returnDue).toMatchObject({ dueOn: '2026-11-10', state: 'open' });
    await recordDispatch(worker.ctx, { returnDueId: line.id, trackingReference: 'BR123456789' }, { expectedVersion: line.version });
    expect((await queue(w.t.ctx, {})).returns[0]).toMatchObject({ state: 'dispatched', trackingReference: 'BR123456789', overdueDays: null });
    await recordReturn(w.t.ctx, { custodyId: delivered.custodyIds[0]!, condition: 'good' });
    expect((await queue(w.t.ctx, {})).returns).toEqual([]);
  });

  it('carries a Custody over to the same Person\'s relationship in another Legal Entity, never silently', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const second = await hire(w.t, { legalEntityId: w.other, personId: person.personId, start: day('2026-11-01') });
    const stranger = await hire(w.t, { legalEntityId: w.other });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'worn' }] });
    await expect(carryOver(w.t.ctx, { custodyId: delivered.custodyIds[0]!, toRelationshipId: stranger.id }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.carry_over_other_person' });
    const carried = await carryOver(w.t.ctx, { custodyId: delivered.custodyIds[0]!, toRelationshipId: second.id });
    expect((await custodiesOf(w.t.ctx, { relationshipId: person.id, includeClosed: true })).map(item => item.state)).toEqual(['closed']);
    expect((await custodiesOf(w.t.ctx, { relationshipId: second.id })).map(item => [item.id, item.conditionOut, item.term.state])).toEqual([[carried.custodyId, 'worn', 'pending']]);
    expect((await asset(w.t.ctx, { id })).history.map(entry => entry.reason)).toEqual([null, 'transferred']);
  });
});

describe('due work and the queue counts', () => {
  it('opens one not_returned occurrence after the grace period, and frees a reservation past its date', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await custodian({ clock });
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    await saveEquipmentSettings(w.t.ctx, { graceDays: 3 }, { expectedVersion: 0 });
    await requestReturn(w.t.ctx, { relationshipId: person.id, custodyIds: delivered.custodyIds, dueOn: day('2026-11-16') });
    await requestItem(w.t.ctx, { relationshipId: person.id, assetTypeId: w.types.monitor, justification: 'Segundo monitor' });
    const line = (await queue(w.t.ctx, {})).provide[0]!;
    const monitor = (await saveAsset(w.t.ctx, { assetTypeId: w.types.monitor, tag: 'MN-GRACE', legalEntityId: w.entity })).id;
    await reserve(w.t.ctx, { provisionId: line.id, assetId: monitor, until: day('2026-11-15') });
    expect(await queueCounts(w.t.ctx, {})).toEqual({ provide: 1, returns: 1, occurrences: 0 });

    clock.advance(Duration.hours(24 * 3));
    await runDue(w.t.ctx);
    expect((await asset(w.t.ctx, { id: monitor })).state).toBe('available');
    expect((await queue(w.t.ctx, {})).provide[0]).toMatchObject({ id: line.id, state: 'planned', assetId: null });
    expect((await queue(w.t.ctx, {})).occurrences).toEqual([]);

    clock.advance(Duration.hours(24 * 3));
    await runDue(w.t.ctx);
    await runDue(w.t.ctx);
    const occurrences = (await queue(w.t.ctx, {})).occurrences;
    expect(occurrences.map(item => [item.custodyId, item.kind])).toEqual([[delivered.custodyIds[0], 'not_returned']]);
    expect(await queueCounts(w.t.ctx, {})).toEqual({ provide: 1, returns: 1, occurrences: 1 });
    expect(await eventsOf(w.t, 'assets.occurrence.opened.v1')).toHaveLength(1);
  });
});

describe('Asset Requests', () => {
  it('sends a request for a type that needs approval to the line manager, and the approval opens a Provision line', async () => {
    const w = await custodian();
    const manager = await hire(w.t, { legalEntityId: w.entity });
    const person = await hire(w.t, { legalEntityId: w.entity, managerId: manager.id });
    const notebookType = (await assetTypes(w.t.ctx, {})).find(type => type.code === 'notebook')!;
    await saveAssetType(w.t.ctx, { id: notebookType.id, code: 'notebook', name: notebookType.name, tracking: 'individual', requiresApproval: true }, { expectedVersion: notebookType.version });
    const worker = await self(w.t, person.personId, 'worker-request');
    const asked = await requestItem(worker.ctx, { relationshipId: person.id, assetTypeId: w.types.notebook, justification: 'O meu está lento' });
    expect(asked.state).toBe('pending');
    expect((await queue(w.t.ctx, {})).requests).toEqual([expect.objectContaining({ id: asked.id, awaitingApproval: true })]);
    const managerUser = await self(w.t, manager.personId, 'manager-request', ['huvela.self.use', 'huvela.team.use', 'huvela.assets.request']);
    const caseId = (await w.t.db.select().from(assetsRequest).where(eq(assetsRequest.id, asked.id)))[0]!.approvalCaseId!;
    await decideCase(managerUser.ctx, { caseId, outcome: 'approved' });
    expect((await myEquipment(worker.ctx, {})).requests).toEqual([expect.objectContaining({ id: asked.id, state: 'approved' })]);
    expect((await queue(w.t.ctx, {})).provide.map(line => [line.relationshipId, line.origin])).toEqual([[person.id, 'request']]);
  });

  it('lets the requester withdraw a pending request, and refuses another person\'s', async () => {
    const w = await custodian();
    const manager = await hire(w.t, { legalEntityId: w.entity });
    const person = await hire(w.t, { legalEntityId: w.entity, managerId: manager.id });
    const someone = await hire(w.t, { legalEntityId: w.entity });
    const headset = (await assetTypes(w.t.ctx, {})).find(type => type.code === 'headset')!;
    await saveAssetType(w.t.ctx, { id: headset.id, code: 'headset', name: headset.name, tracking: 'quantity', requiresApproval: true }, { expectedVersion: headset.version });
    const worker = await self(w.t, person.personId, 'worker-withdraw');
    await expect(requestItem(worker.ctx, { relationshipId: someone.id, assetTypeId: headset.id, justification: 'Para um colega' })).rejects.toMatchObject({ code: 'no_access' });
    const asked = await requestItem(worker.ctx, { relationshipId: person.id, assetTypeId: headset.id, justification: 'Reuniões' });
    const withdrawn = await withdrawRequest(worker.ctx, { requestId: asked.id }, { expectedVersion: 1 });
    expect(withdrawn.state).toBe('withdrawn');
    expect((await queue(w.t.ctx, {})).requests).toEqual([]);
  });
});

describe('Asset Occurrences and Charge Referrals', () => {
  it('sets a lost Asset missing, and a replacement closes the Custody and opens a new line', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    const worker = await self(w.t, person.personId, 'worker-loss');
    const reported = await reportOccurrence(worker.ctx, { custodyId: delivered.custodyIds[0]!, kind: 'loss', occurredOn: day('2026-11-12'), description: 'Perdido no ônibus' });
    expect((await asset(w.t.ctx, { id })).state).toBe('missing');
    expect((await queue(w.t.ctx, {})).occurrences.map(line => [line.id, line.kind])).toEqual([[reported.id, 'loss']]);
    expect(await eventsOf(w.t, 'assets.occurrence.opened.v1')).toHaveLength(1);
    await resolveOccurrence(w.t.ctx, { occurrenceId: reported.id, outcome: 'replace', note: 'Novo notebook' }, { expectedVersion: reported.version });
    expect((await custodiesOf(w.t.ctx, { relationshipId: person.id, includeClosed: true })).map(item => item.state)).toEqual(['closed']);
    expect((await queue(w.t.ctx, {})).provide.map(line => [line.relationshipId, line.assetTypeId])).toEqual([[person.id, w.types.notebook]]);
    expect((await queue(w.t.ctx, {})).occurrences).toEqual([]);
    expect((await asset(w.t.ctx, { id })).state).toBe('missing');
    await expect(reportOccurrence(w.t.ctx, { custodyId: delivered.custodyIds[0]!, kind: 'loss', occurredOn: TODAY, description: 'De novo' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.custody_closed' });
    await expect(reportOccurrence(w.t.ctx, { custodyId: delivered.custodyIds[0]!, kind: 'damage', occurredOn: day('2026-12-01'), description: 'Futuro' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.occurred_in_future' });
  });

  it('refers a charge as an immutable record and an event, once, with no amount', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const id = await notebook(w);
    const delivered = await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: id, conditionOut: 'good' }] });
    const reported = await reportOccurrence(w.t.ctx, { custodyId: delivered.custodyIds[0]!, kind: 'damage', occurredOn: TODAY, description: 'Queda' });
    const referred = await referCharge(w.t.ctx, { occurrenceId: reported.id, reason: 'Dano por queda', workerAccount: 'Caiu da mesa durante a reunião.' });
    const events = await eventsOf(w.t, 'assets.charge.referred.v1');
    expect(events.map(event => event.data)).toEqual([{ referralId: referred.id, occurrenceId: reported.id, relationshipId: person.id, legalEntityId: w.entity }]);
    await expect(referCharge(w.t.ctx, { occurrenceId: reported.id, reason: 'De novo' })).rejects.toMatchObject({ i18nKey: 'huvela.assets.equipment.errors.charge_already_referred' });
    await expectImmutable(w.t, assetsChargeReferral);
    const viewer = await w.t.asUser({ id: 'no-charge' }, { permissions: ['huvela.assets.manage'] });
    await expect(referCharge(viewer.ctx, { occurrenceId: reported.id, reason: 'Sem permissão' })).rejects.toMatchObject({ code: 'no_permission' });
    expect(await auditActions(w.t)).toContain('assets.charge.referred');
  });
});

describe('access', () => {
  it('shows a Custodian scoped to one Legal Entity only the lines of that entity, and the HR generalist as fallback', async () => {
    const w = await custodian();
    const here = await hire(w.t, { legalEntityId: w.entity });
    const there = await hire(w.t, { legalEntityId: w.other });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: here.id }, lines: [{ assetId: await notebook(w), conditionOut: 'good', expectedReturn: day('2026-11-01') }] });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: there.id }, lines: [{ assetId: await notebook(w, w.other), conditionOut: 'good', expectedReturn: day('2026-11-01') }] });
    const scoped = await w.t.asUser({ id: 'scoped-custodian' }, { permissions: ['huvela.assets.view', 'huvela.assets.manage', 'huvela.documents.manage'] });
    await grantProfile(w.t, scoped, 'assets.asset_custodian', [w.entity]);
    realPeople(scoped);
    const seenByScoped = await queue(scoped.ctx, {});
    expect(seenByScoped.overdue.map(item => item.relationshipId)).toEqual([here.id]);
    expect(seenByScoped.terms.map(line => line.holder?.relationshipId)).toEqual([here.id]);
    const hr = await w.t.asUser({ id: 'hr-fallback' }, { permissions: ['huvela.assets.view', 'huvela.assets.manage'] });
    await grantProfile(w.t, hr, 'hr_generalist');
    realPeople(hr);
    expect((await queue(hr.ctx, {})).overdue.map(item => item.relationshipId).sort()).toEqual([here.id, there.id].sort());
    const outsider = await w.t.asUser({ id: 'no-grant' }, { permissions: ['huvela.assets.view'] });
    realPeople(outsider);
    expect((await queue(outsider.ctx, {})).overdue).toEqual([]);
  });

  it('lets a worker read only their own Custodies, and a former worker still sees what is due', async () => {
    const w = await custodian();
    const person = await hire(w.t, { legalEntityId: w.entity });
    const colleague = await hire(w.t, { legalEntityId: w.entity });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: person.id }, lines: [{ assetId: await notebook(w), conditionOut: 'good' }] });
    await recordDelivery(w.t.ctx, { holder: { kind: 'relationship', relationshipId: colleague.id }, lines: [{ assetId: await notebook(w), conditionOut: 'good' }] });
    const worker = await self(w.t, person.personId, 'worker-own');
    const mine = await myEquipment(worker.ctx, {});
    expect(mine).toMatchObject({ linked: true, mayRequest: true });
    expect(mine.holding.map(item => item.relationshipId)).toEqual([person.id]);
    await expect(custodiesOf(worker.ctx, { relationshipId: colleague.id })).rejects.toMatchObject({ code: 'no_permission' });
    const unlinked = await w.t.asUser({ id: 'unlinked' }, { permissions: ['huvela.self.use'] });
    expect(await myEquipment(unlinked.ctx, {})).toMatchObject({ linked: false, holding: [] });
  });

  it('ships the Custodian profile and adds the equipment capabilities to the HR generalist and the administrator', async () => {
    const w = await custodian();
    const admin = await accessAdministrator(w.t);
    const profiles = await listProfiles(admin.ctx, {});
    const custodianProfile = profiles.find(item => item.key === 'assets.asset_custodian');
    expect(custodianProfile).toMatchObject({ labelKey: 'huvela.assets.equipment.profiles.asset_custodian' });
    expect(custodianProfile?.current.capabilities).toEqual(expect.arrayContaining(['huvela.assets.view', 'huvela.assets.manage']));
    for (const key of ['assets.asset_custodian', 'assets.access_custodian']) {
      expect(profiles.find(item => item.key === key)?.current.capabilities).toContain('huvela.issuance.perform');
    }
    expect(profiles.find(item => item.key === 'hr_generalist')?.current.capabilities).toEqual(expect.arrayContaining(['huvela.assets.view', 'huvela.assets.manage']));
    expect(profiles.find(item => item.key === 'administrator')?.current.capabilities).toEqual(expect.arrayContaining(['huvela.assets.configure', 'huvela.assets.charge_refer']));
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/assets/inventory/[id]',
    route: assetRoute,
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      const [entity] = await testLegalEntities(t, 1);
      const type = (await assetTypes(t.ctx, {})).find(item => item.code === 'monitor')!;
      const saved = await saveAsset(t.ctx, { assetTypeId: type.id, tag: 'MN-ACCESS', legalEntityId: entity! });
      return { params: { id: saved.id } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/assets/queue',
    route: queueRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toMatchObject({ provide: [], returns: [], overdue: [], terms: [], requests: [], occurrences: [] }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/assets/mine',
    route: mineRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toMatchObject({ linked: false, holding: [] }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/assets/reconcile',
    route: reconcileRoute,
    arrange: async (t) => {
      const [entity] = await testLegalEntities(t, 1);
      const worker = await hire(t, { legalEntityId: entity! });
      return { query: { relationshipId: worker.id, date: TODAY } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/holdings (equipment source)',
    route: holdingsRoute,
    arrange: async (t) => {
      const [entity] = await testLegalEntities(t, 1);
      const worker = t.people.addRelationship({ name: 'Worker with equipment', legalEntityId: entity!, start: TODAY });
      return { query: { relationshipId: worker.relationshipId, date: TODAY } };
    },
    population: {
      capability: 'huvela.journeys.view',
      arrange: async (_t, subject) => ({
        request: { query: { relationshipId: subject.relationshipId, date: TODAY } },
        markers: [subject.relationshipId],
      }),
    },
  });
});

describe('Processing Registry', () => {
  it('declares Custody under the assets.custody retention code', () => {
    const declared = privacyDeclarations.find(item => item.declaration.activity === 'assets.custody');
    expect(declared).toMatchObject({ module: 'assets', declaration: { dataClasses: ['employment'], legalBasis: 'contract', retention: 'assets.custody' } });
  });
});
