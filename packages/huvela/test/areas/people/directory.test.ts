/**
 * Operation group `directory` of the `people` area through its entry point: search by name and by
 * Job, a social name that hides the civil one, one card per Person, the incoming card for the
 * future manager only, a Visibility Restriction that removes a person from every read and leaves a
 * placeholder in the chart, the restriction commands' audit events, typed errors and a version
 * conflict, the access cases as data, the Processing Registry declaration and the demo share.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import {
  appointHead, changePeopleSetting, confirmRelationship, createPerson, directory, directoryCard, directoryTypeahead, draftRelationship,
  incomingColleagues, liftVisibilityRestriction, orgChart, peoplePortAdapter, personNames, setVisibilityRestriction, visibilityRestrictions,
} from '../../../server/areas/people';
import type { ChartSlot, ChartUnit } from '../../../server/areas/people';
import { privacy } from '../../../server/areas/people/directory/privacy';
import { peopleVisibilityRestriction } from '../../../server/areas/people/directory/schema';
import { demo as directoryDemo } from '../../../server/areas/people/directory/demo';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { saveJob, saveUnit } from '../../../server/areas/org';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { bindStory } from '../../../server/demo/domain/story';
import { story } from '../../../server/demo/story';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import directoryRoute from '../../../server/api/huvela/ui/people/directory/index.get';
import cardRoute from '../../../server/api/huvela/ui/people/directory/cards/[personId].get';
import chartRoute from '../../../server/api/huvela/ui/people/directory/chart.get';
import typeaheadRoute from '../../../server/api/huvela/ui/people/directory/typeahead.get';
import incomingRoute from '../../../server/api/huvela/ui/people/directory/incoming.get';
import restrictionsRoute from '../../../server/api/huvela/ui/people/directory/restrictions.get';
import setRestrictionRoute from '../../../server/api/huvela/ui/people/directory/restrictions.post';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import {
  type TestContext, type TestGrant, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent,
  testLegalEntities,
} from '../../support';
import { OPENED, placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.visibility.restrict'];
let names = 0;

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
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

interface HireInput {
  readonly legalEntityId: Id;
  readonly personId?: Id;
  readonly given?: string;
  readonly family?: string;
  readonly socialName?: string;
  readonly unitId?: Id;
  readonly jobId?: Id;
  readonly start?: string;
  readonly kind?: 'employee' | 'intern' | 'officer';
  readonly workEmail?: string;
  readonly dottedLineIds?: Id[];
}

async function person(t: TestContext, input: { given?: string; family?: string; socialName?: string }): Promise<Id> {
  names += 1;
  const given = input.given ?? 'Bruna';
  const family = input.family ?? `Teles ${names}`;
  return (await createPerson(t.ctx, {
    civilIdentity: {
      legalName: `${given} ${family}`,
      givenNames: given,
      familyNames: family,
      birthDate: day('1988-03-04'),
      ...(input.socialName ? { socialName: input.socialName } : {}),
    },
  })).id;
}

/** Drafts and confirms a relationship in a unit (default: the test root) under the unit head rule. */
async function hire(t: TestContext, input: HireInput): Promise<Hired> {
  const personId = input.personId ?? await person(t, input);
  const structure = await placementStructure(t);
  const facts = await placementFacts(t, input.legalEntityId, {
    assignment: { unitId: input.unitId ?? structure.unitId, jobId: input.jobId ?? structure.jobId },
    reporting_line: { mode: 'unit_head', dottedLineIds: input.dottedLineIds ?? [] },
  });
  const contractTerms = input.kind === 'intern' ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31') } : {};
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind ?? 'employee',
    start: day(input.start ?? '2024-01-02'),
    contractTerms,
    facts,
    ...(input.workEmail ? { workEmail: input.workEmail } : {}),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

async function settle(t: TestContext): Promise<void> {
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

/** A later Movement through the Movement core. */
const moveRelationship = defineCommand('test.directoryMove37', async (ctx, input: { relationship: Hired; type: MovementType; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const subject = { id: input.relationship.id, personId: input.relationship.personId, legalEntityId: input.relationship.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) {
    await recordTestAuditEvent(ctx);
    return { errors };
  }
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  await applyMovement(ctx, movement, subject);
  return { errors: [] };
});

async function unit(t: TestContext, name: string, parentId?: Id): Promise<Id> {
  const structure = await placementStructure(t);
  return (await saveUnit(t.ctx, { name, parentId: parentId ?? structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
}

/** HR (every Host Permission, a Grant over everyone with the restriction Permission) and two Legal Entities. */
async function organization(): Promise<{ t: TestContext; first: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  return { t, first: first!, second: second! };
}

/** A colleague who holds only `huvela.directory.view`, linked to a Person of their own. */
async function colleague(t: TestContext, legalEntityId: Id, userId = 'colleague'): Promise<{ user: TestContext; self: Hired }> {
  const self = await hire(t, { legalEntityId, given: 'Caio', family: `Rezende ${userId}` });
  const user = await t.asUser({ id: userId }, { permissions: ['huvela.directory.view'] });
  await linkFor(t, user, self.personId);
  return { user, self };
}

const slotName = (slot: ChartSlot | null): string | null => (slot === null ? null : slot.kind === 'person' ? slot.name : 'restricted');
const unitNamed = (units: readonly ChartUnit[], name: string): ChartUnit => units.find(item => item.name === name)!;

describe('search and browse', () => {
  it('finds colleagues by everyday name and by Job, one card per Person listing each relationship', async () => {
    const { t, first, second } = await organization();
    const welder = await saveJob(t.ctx, { code: 'SOL-01', title: 'Soldadora', validFrom: OPENED });
    const marta = await hire(t, { legalEntityId: first, given: 'Marta', family: 'Quintela', jobId: welder.id, workEmail: 'marta@example.test' });
    await hire(t, { legalEntityId: second, personId: marta.personId, kind: 'officer' });
    await hire(t, { legalEntityId: first, given: 'Otávio', family: 'Brandão' });
    const { user } = await colleague(t, first);

    const byName = await directory(user.ctx, { text: 'marta' });
    expect(byName.items).toHaveLength(1);
    const card = byName.items[0]!;
    expect(card).toMatchObject({ personId: marta.personId, name: 'Marta Quintela' });
    expect(card.relationships).toHaveLength(2);
    expect(card.relationships.map(item => item.badge).sort()).toEqual([null, 'officer'].sort());
    expect(card.relationships.find(item => item.badge === null)).toMatchObject({ jobTitle: 'Soldadora', workEmail: 'marta@example.test' });

    expect((await directory(user.ctx, { text: 'soldadora' })).items.map(item => item.personId)).toEqual([marta.personId]);
    expect((await directory(user.ctx, { text: 'otavio' })).items.map(item => item.name)).toEqual(['Otávio Brandão']);
    expect((await directory(user.ctx, {})).total).toBe(3);
    expect(await directoryCard(user.ctx, { personId: marta.personId })).toMatchObject({ personId: marta.personId, relationships: [{}, {}] });
  });

  it('never finds or shows a person with a social name by the civil name', async () => {
    const { t, first } = await organization();
    const social = await hire(t, { legalEntityId: first, given: 'Roberto', family: 'Camargo', socialName: 'Renata Camargo' });
    const { user } = await colleague(t, first);
    const all = await directory(user.ctx, {});
    expect(JSON.stringify(all)).not.toContain('Roberto');
    expect((await directory(user.ctx, { text: 'roberto' })).items).toEqual([]);
    expect((await directoryTypeahead(user.ctx, { text: 'roberto' })).items).toEqual([]);
    expect((await directoryTypeahead(user.ctx, { text: 'renata' })).items.map(item => item.personId)).toEqual([social.personId]);
    expect(JSON.stringify(await directoryCard(user.ctx, { personId: social.personId }))).not.toContain('Roberto');
  });

  it('lists nobody before the first day and nobody after the last; a draft is never listed', async () => {
    const { t, first } = await organization();
    const future = await hire(t, { legalEntityId: first, given: 'Paula', family: 'Futura', start: '2026-12-01' });
    const structure = await placementStructure(t);
    const drafted = await draftRelationship(t.ctx, {
      personId: await person(t, { given: 'Diana', family: 'Rascunho' }),
      legalEntityId: first,
      kind: 'employee',
      start: day('2026-01-05'),
      facts: await placementFacts(t, first, { assignment: { unitId: structure.unitId, jobId: structure.jobId } }),
    });
    const { user } = await colleague(t, first);
    const listed = (await directory(user.ctx, {})).items.map(item => item.personId);
    expect(listed).not.toContain(future.personId);
    expect(listed).not.toContain(drafted.relationship.personId);
    await expect(directoryCard(user.ctx, { personId: future.personId })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the incoming card', () => {
  it('shows an applied hire and an applied transfer to the future manager only: name, Job and start date', async () => {
    const { t, first } = await organization();
    const team = await unit(t, 'Expedição');
    const other = await unit(t, 'Almoxarifado');
    const { user: manager, self: lead } = await colleague(t, first, 'future-manager');
    await moveRelationship(t.ctx, { relationship: lead, type: 'transfer', effectiveDate: day('2025-01-02'), changes: { assignment: { unitId: team, jobId: (await placementStructure(t)).jobId } } });
    await appointHead(t.ctx, { unitId: team, relationshipId: lead.id, from: day('2025-01-02') });
    const newcomer = await hire(t, { legalEntityId: first, given: 'Nina', family: 'Chegada', unitId: team, start: '2026-12-07' });
    const mover = await hire(t, { legalEntityId: first, given: 'Igor', family: 'Mudança', unitId: other });
    await moveRelationship(t.ctx, { relationship: mover, type: 'transfer', effectiveDate: day('2027-01-04'), changes: { assignment: { unitId: team, jobId: (await placementStructure(t)).jobId } } });
    await settle(t);

    const incoming = await incomingColleagues(manager.ctx, {});
    expect(incoming.items.map(item => [item.name, item.startDate, item.kind])).toEqual([
      ['Nina Chegada', '2026-12-07', 'hire'],
      ['Igor Mudança', '2027-01-04', 'transfer'],
    ]);
    expect(Object.keys(incoming.items[0]!).sort()).toEqual(['initials', 'jobTitle', 'kind', 'name', 'personId', 'startDate']);
    expect(incoming.items[0]!.jobTitle).toBe('Analista');

    const { user: bystander } = await colleague(t, first, 'bystander');
    expect((await incomingColleagues(bystander.ctx, {})).items).toEqual([]);
    expect((await incomingColleagues(t.ctx, {})).items).toEqual([]);
    expect((await directory(manager.ctx, {})).items.map(item => item.personId)).not.toContain(newcomer.personId);
  });
});

describe('Visibility Restrictions', () => {
  it('removes a person from the directory, search and typeahead, veils chips and leaves a placeholder in the chart', async () => {
    const { t, first } = await organization();
    const sales = await unit(t, 'Vendas');
    const hidden = await hire(t, { legalEntityId: first, given: 'Juliana', family: 'Escondida', unitId: sales });
    const seller = await hire(t, { legalEntityId: first, given: 'Sérgio', family: 'Visível', unitId: sales });
    await appointHead(t.ctx, { unitId: sales, relationshipId: hidden.id, from: day('2024-01-02') });
    const { user } = await colleague(t, first);
    await settle(t);
    expect((await directoryCard(user.ctx, { personId: seller.personId })).relationships[0]!.manager).toMatchObject({ kind: 'person', name: 'Juliana Escondida' });

    const set = await expectAuditEvent(t, { action: 'people.visibility_restriction.set', subject: { kind: 'visibility_restriction', personId: hidden.personId } },
      () => setVisibilityRestriction(t.ctx, { personId: hidden.personId, reason: 'Medida de proteção' }));
    expect(set).toMatchObject({ state: 'in_force', validFrom: TODAY, validTo: null });

    const listed = await directory(user.ctx, {});
    expect(listed.items.map(item => item.personId)).not.toContain(hidden.personId);
    expect((await directory(user.ctx, { text: 'juliana' })).items).toEqual([]);
    expect((await directoryTypeahead(user.ctx, { text: 'juliana' })).items).toEqual([]);
    await expect(directoryCard(user.ctx, { personId: hidden.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect((await directoryCard(user.ctx, { personId: seller.personId })).relationships[0]!.manager).toEqual({ kind: 'restricted' });

    const chart = await orgChart(user.ctx, { rootUnitId: sales });
    const salesUnit = unitNamed(chart.units, 'Vendas');
    expect(slotName(salesUnit.head)).toBe('restricted');
    expect(salesUnit.vacant).toBe(false);
    expect(salesUnit.members.map(slotName)).toEqual(['Sérgio Visível']);
    expect(JSON.stringify(chart)).not.toMatch(new RegExp(`Juliana|${hidden.personId}|${hidden.id}`));

    const chips = await personNames(user.ctx, { ids: [hidden.personId, seller.personId], purpose: 'everyday' });
    expect(chips).toEqual({ names: { [seller.personId]: 'Sérgio Visível' }, restricted: [hidden.personId] });
    // HR reaches the person under `huvela.people.view` and keeps the name in its screens.
    expect((await personNames(t.ctx, { ids: [hidden.personId], purpose: 'everyday' })).names[hidden.personId]).toBe('Juliana Escondida');

    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.visibilityRestriction.changed.v1')));
    expect(events.map(event => event.data)).toEqual([expect.objectContaining({ personId: hidden.personId, change: 'set', validFrom: TODAY })]);
    expect(JSON.stringify(events)).not.toContain('Medida');

    const lifted = await expectAuditEvent(t, { action: 'people.visibility_restriction.lifted', subject: { kind: 'visibility_restriction', id: set.id } },
      () => liftVisibilityRestriction(t.ctx, { restrictionId: set.id, reason: 'Caso encerrado' }, { expectedVersion: set.version }));
    expect(lifted).toMatchObject({ state: 'lifted', liftedOn: TODAY, version: set.version + 1 });
    expect((await directory(user.ctx, { text: 'juliana' })).items.map(item => item.personId)).toEqual([hidden.personId]);
    expect((await visibilityRestrictions(t.ctx, { personId: hidden.personId })).items).toEqual([expect.objectContaining({ id: set.id, state: 'lifted', reason: 'Medida de proteção' })]);
  });

  it('refuses with typed errors, checks the version and is never about oneself', async () => {
    const { t, first } = await organization();
    const target = await hire(t, { legalEntityId: first });
    await expect(setVisibilityRestriction(t.ctx, { personId: target.personId, reason: '  ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required', issues: [{ path: ['reason'] }] } });
    await expect(setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'x', validFrom: day('2026-11-13') })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'starts_in_past' } });
    await expect(setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'x', validFrom: day('2026-12-10'), validTo: day('2026-12-01') })).rejects.toMatchObject({ details: { rule: 'period_invalid' } });
    await expect(setVisibilityRestriction(t.ctx, { personId: '00000000-0000-4000-8000-000000000000' as Id, reason: 'x' })).rejects.toMatchObject({ code: 'not_found' });

    const scheduled = await setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'Proteção', validFrom: day('2026-12-01'), validTo: day('2026-12-31') });
    expect(scheduled.state).toBe('scheduled');
    await expect(setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'Outra', validFrom: day('2026-12-31') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'restriction_overlaps' } });
    await expect(liftVisibilityRestriction(t.ctx, { restrictionId: scheduled.id }, { expectedVersion: scheduled.version + 5 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(liftVisibilityRestriction(t.ctx, { restrictionId: scheduled.id, on: day('2026-11-01') }, { expectedVersion: scheduled.version })).rejects.toMatchObject({ details: { rule: 'lift_in_past' } });
    // Lifted before it starts: it never applies.
    const lifted = await liftVisibilityRestriction(t.ctx, { restrictionId: scheduled.id }, { expectedVersion: scheduled.version });
    expect(lifted).toMatchObject({ liftedOn: '2026-12-01', state: 'lifted' });
    await expect(liftVisibilityRestriction(t.ctx, { restrictionId: scheduled.id }, { expectedVersion: lifted.version })).rejects.toMatchObject({ details: { rule: 'already_lifted' } });

    // Never about oneself, even with a Grant over everyone.
    const officer = await t.asUser({ id: 'privacy-officer' }, { permissions: 'all' });
    await grantFor(t, officer, { capabilities: ['huvela.visibility.restrict', 'huvela.people.view'] });
    await linkFor(t, officer, target.personId);
    await expect(setVisibilityRestriction(officer.ctx, { personId: target.personId, reason: 'x' })).rejects.toMatchObject({ code: 'no_access' });
    // The Permission alone is not enough: it works only through a Grant.
    const hostOnly = await t.asUser({ id: 'host-only' }, { permissions: 'all' });
    await expect(setVisibilityRestriction(hostOnly.ctx, { personId: target.personId, reason: 'x' })).rejects.toMatchObject({ code: 'no_access' });
    expect((await auditEventsOf(t)).filter(event => event.action.startsWith('people.visibility_restriction.'))).toHaveLength(2);
  });
});

describe('the org chart as of a date', () => {
  it('draws the structure, the heads and the people of a past date, and lists the dates the structure changes on', async () => {
    const { t, first } = await organization();
    const structure = await placementStructure(t);
    const sales = await unit(t, 'Vendas');
    const veteran = await hire(t, { legalEntityId: first, given: 'Vera', family: 'Antiga', unitId: sales, start: '2024-01-02' });
    await hire(t, { legalEntityId: first, given: 'Nando', family: 'Recente', unitId: sales, start: '2026-06-01' });
    await appointHead(t.ctx, { unitId: sales, relationshipId: veteran.id, from: day('2024-01-02') });
    await saveUnit(t.ctx, { id: sales, name: 'Comercial', parentId: structure.unitId, typeCode: 'department', validFrom: day('2026-01-01') }, { expectedVersion: 1 });
    const { user } = await colleague(t, first);
    await settle(t);

    const now = await orgChart(user.ctx, { rootUnitId: sales });
    expect(now.on).toBe(TODAY);
    expect(unitNamed(now.units, 'Comercial').members.map(slotName)).toEqual(['Nando Recente']);

    const past = await orgChart(user.ctx, { rootUnitId: sales, date: day('2025-03-01') });
    expect(past.on).toBe('2025-03-01');
    expect(past.today).toBe(TODAY);
    const before = unitNamed(past.units, 'Vendas');
    expect(slotName(before.head)).toBe('Vera Antiga');
    expect(before.members).toEqual([]);
    expect(past.units.map(item => item.name)).not.toContain('Comercial');

    expect(past.changes.map(item => item.on)).toEqual(['2000-01-01', '2026-01-01']);
    expect((await orgChart(user.ctx, { rootUnitId: sales, date: day('2027-01-01') })).changes).toEqual(past.changes);
  });

  it('keeps hidden today whoever a Visibility Restriction hides today, on a chart of a past date', async () => {
    const { t, first } = await organization();
    const sales = await unit(t, 'Vendas');
    const hidden = await hire(t, { legalEntityId: first, given: 'Juliana', family: 'Escondida', unitId: sales, start: '2024-01-02' });
    await hire(t, { legalEntityId: first, given: 'Sérgio', family: 'Visível', unitId: sales, start: '2024-01-02' });
    const { user } = await colleague(t, first);
    await setVisibilityRestriction(t.ctx, { personId: hidden.personId, reason: 'Medida de proteção' });
    const past = await orgChart(user.ctx, { rootUnitId: sales, date: day('2025-03-01') });
    expect(unitNamed(past.units, 'Vendas').members.map(slotName).sort()).toEqual(['Sérgio Visível', 'restricted']);
    expect(JSON.stringify(past)).not.toMatch(new RegExp(`Juliana|${hidden.personId}|${hidden.id}`));
  });
});

describe('the org chart as people', () => {
  /** boss heads the root unit; lead heads Vendas; Marta, Nilo and the hidden one work there; Nilo has boss as a dotted-line manager. */
  async function reporting() {
    const { t, first, second } = await organization();
    const structure = await placementStructure(t);
    const sales = await unit(t, 'Vendas');
    const boss = await hire(t, { legalEntityId: first, given: 'Bento', family: 'Chefe', unitId: structure.unitId });
    const lead = await hire(t, { legalEntityId: first, given: 'Lia', family: 'Líder', unitId: sales });
    const marta = await hire(t, { legalEntityId: first, given: 'Marta', family: 'Analista', unitId: sales });
    const nilo = await hire(t, { legalEntityId: first, given: 'Nilo', family: 'Pontilhado', unitId: sales, dottedLineIds: [boss.id] });
    const hidden = await hire(t, { legalEntityId: first, given: 'Hugo', family: 'Escondido', unitId: sales });
    await appointHead(t.ctx, { unitId: structure.unitId, relationshipId: boss.id, from: day('2024-01-02') });
    await appointHead(t.ctx, { unitId: sales, relationshipId: lead.id, from: day('2024-01-02') });
    const { user } = await colleague(t, first);
    await settle(t);
    return { t, first, second, user, sales, boss, lead, marta, nilo, hidden };
  }

  const nameOf = (slot: ChartSlot): string => (slot.kind === 'person' ? slot.name : 'restricted');

  it('draws reporting lines from the top, a person centred with the chain above and the reports below', async () => {
    const { user, boss, lead, marta } = await reporting();
    const top = await orgChart(user.ctx, { view: 'people', depth: 2 });
    expect(top).toMatchObject({ view: 'people', units: [], rootUnitId: null, dottedLines: null });
    const chain = top.reports!.nodes.filter(node => node.level < 2).map(node => nameOf(node.slot));
    expect(chain).toContain('Bento Chefe');
    expect(top.reports!.nodes.find(node => node.id === lead.id)).toMatchObject({ parentId: boss.id, level: 1 });
    expect(top.reports!.nodes.find(node => node.id === marta.id)).toMatchObject({ parentId: lead.id, level: 2 });

    const focused = await orgChart(user.ctx, { view: 'people', personId: marta.personId, depth: 1 });
    expect(focused.reports!.focusId).toBe(marta.id);
    expect(focused.focusPersonId).toBe(marta.personId);
    expect(focused.reports!.nodes.map(node => node.id)).toEqual([boss.id, lead.id, marta.id]);
    expect(focused.reports!.nodes.find(node => node.id === lead.id)!.childCount).toBeGreaterThan(1);

    const unfolded = await orgChart(user.ctx, { view: 'people', relationshipId: lead.id, depth: 1 });
    expect(unfolded.reports!.nodes.filter(node => node.parentId === lead.id).map(node => nameOf(node.slot)).sort()).toEqual(['Hugo Escondido', 'Marta Analista', 'Nilo Pontilhado']);
  });

  it('draws a restricted person as a ghost with an opaque id, and nothing about them', async () => {
    const { t, user, hidden, lead } = await reporting();
    await setVisibilityRestriction(t.ctx, { personId: hidden.personId, reason: 'Medida de proteção' });
    const chart = await orgChart(user.ctx, { view: 'people', depth: 3 });
    const ghosts = chart.reports!.nodes.filter(node => node.slot.kind === 'restricted');
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0]).toMatchObject({ parentId: lead.id, unitName: null, slot: { kind: 'restricted' } });
    expect(JSON.stringify(chart)).not.toMatch(new RegExp(`Hugo|Escondido|${hidden.personId}|${hidden.id}`));
    // Nobody can centre the chart on the ghost's relationship.
    const asked = await orgChart(user.ctx, { view: 'people', relationshipId: hidden.id, depth: 1 });
    expect(asked.reports!.focusId).toBeNull();
  });

  it('draws dotted-line managers only when asked, and only between people the viewer may see', async () => {
    const { t, user, boss, nilo } = await reporting();
    expect((await orgChart(user.ctx, { view: 'people', depth: 3 })).dottedLines).toBeNull();
    const asked = await orgChart(user.ctx, { view: 'people', depth: 3, dottedLines: true });
    expect(asked.dottedLines!.map(edge => [edge.from.relationshipId, edge.to.relationshipId])).toEqual([[nilo.id, boss.id]]);
    await setVisibilityRestriction(t.ctx, { personId: boss.personId, reason: 'Medida de proteção' });
    expect((await orgChart(user.ctx, { view: 'people', depth: 3, dottedLines: true })).dottedLines).toEqual([]);
  });

  it('stays within the viewer\'s cover: another Legal Entity under the scope setting, and nobody for a viewer linked to no Person', async () => {
    const { t, first, second, user, sales } = await reporting();
    const there = await hire(t, { legalEntityId: second, given: 'Lia', family: 'Dali', unitId: sales });
    expect(JSON.stringify((await orgChart(user.ctx, { view: 'people', depth: 5 })).reports)).toContain('Lia Dali');
    await changePeopleSetting(t.ctx, { key: 'directory.scope', value: 'legal_entity' });
    const scoped = await orgChart(user.ctx, { view: 'people', depth: 5 });
    expect(JSON.stringify(scoped)).not.toContain('Lia Dali');
    expect(scoped.reports!.nodes.map(node => node.id)).not.toContain(there.id);
    expect(scoped.reports!.nodes.length).toBeGreaterThan(0);
    expect(first).toBeDefined();

    const unlinked = await t.asUser({ id: 'unlinked-viewer' }, { permissions: ['huvela.directory.view'] });
    expect(await orgChart(unlinked.ctx, { view: 'people', depth: 5 })).toMatchObject({ viewerLinked: false, reports: { nodes: [] } });
  });

  it('reads reporting lines as of a past date', async () => {
    const { user, marta, lead } = await reporting();
    const past = await orgChart(user.ctx, { view: 'people', personId: marta.personId, date: day('2025-03-01') });
    expect(past.on).toBe('2025-03-01');
    expect(past.reports!.nodes.map(node => node.id)).toEqual(expect.arrayContaining([lead.id]));
    const before = await orgChart(user.ctx, { view: 'people', date: day('2023-01-01') });
    expect(before.reports!.nodes).toEqual([]);
  });
});

describe('scope and listed kinds', () => {
  it('under the Legal Entity scope a viewer sees only the entities they work for, in the directory and the chart', async () => {
    const { t, first, second } = await organization();
    const here = await hire(t, { legalEntityId: first, given: 'Hélio', family: 'Daqui' });
    const there = await hire(t, { legalEntityId: second, given: 'Lia', family: 'Dali' });
    const { user } = await colleague(t, first);
    expect((await directory(user.ctx, {})).items.map(item => item.personId)).toEqual(expect.arrayContaining([here.personId, there.personId]));

    await changePeopleSetting(t.ctx, { key: 'directory.scope', value: 'legal_entity' });
    const scoped = (await directory(user.ctx, {})).items.map(item => item.personId);
    expect(scoped).toContain(here.personId);
    expect(scoped).not.toContain(there.personId);
    await expect(directoryCard(user.ctx, { personId: there.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect(JSON.stringify(await orgChart(user.ctx, { depth: 5 }))).not.toContain('Lia Dali');

    // A viewer with no linked Person sees nobody under that scope.
    const unlinked = await t.asUser({ id: 'unlinked' }, { permissions: ['huvela.directory.view'] });
    expect((await directory(unlinked.ctx, {})).items).toEqual([]);
  });

  it('lists external workers by default and contractors only when the Organization chooses', async () => {
    const { t, first } = await organization();
    const intern = await hire(t, { legalEntityId: first, kind: 'intern', given: 'Ivo', family: 'Estagiário' });
    const { user } = await colleague(t, first);
    expect((await directory(user.ctx, { text: 'ivo' })).items[0]!.relationships[0]!.badge).toBe('intern');
    expect((await directory(user.ctx, { kind: 'intern' })).items.map(item => item.personId)).toEqual([intern.personId]);
    await changePeopleSetting(t.ctx, { key: 'directory.listed_kinds', value: { external_worker: false, contractor: true } });
    expect((await directory(user.ctx, { text: 'ivo' })).items).toHaveLength(1);
  });
});

describe('access cases', () => {
  it('a viewer with only huvela.directory.view gets the default card and nothing else', async () => {
    const { t, first } = await organization();
    const target = await hire(t, { legalEntityId: first, given: 'Selma', family: 'Padrão', socialName: 'Selma Padrão', workEmail: 'selma@example.test' });
    const { user } = await colleague(t, first);
    const response = await user.request(cardRoute, { method: 'GET', params: { personId: target.personId } });
    expect(response.status).toBe(200);
    const body = response.body as Record<string, unknown> & { relationships: Record<string, unknown>[] };
    expect(Object.keys(body).sort()).toEqual(['initials', 'name', 'on', 'personId', 'published', 'relationships']);
    expect(Object.keys(body.relationships[0]!).sort()).toEqual(['badge', 'externalPartyName', 'jobTitle', 'legalEntityName', 'manager', 'relationshipId', 'unitId', 'unitName', 'workCity', 'workEmail', 'workPhone']);
    expect(body.published).toEqual({});
    expect(JSON.stringify(body)).not.toMatch(/1988|Bruna/);
    // The restriction records need their own Permission.
    expect((await user.request(restrictionsRoute, { method: 'GET', query: { personId: target.personId } })).status).toBe(403);
    expect((await user.request(setRestrictionRoute, { method: 'POST', body: { personId: target.personId, reason: 'x' } })).status).toBe(403);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory/cards/[personId]',
  route: cardRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'GET', params: { personId: (await hire(t, { legalEntityId: legalEntityId! })).personId } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory',
  route: directoryRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    await hire(t, { legalEntityId: legalEntityId!, given: 'Rita', family: 'Outra' });
    return { method: 'GET', query: { text: 'rita' } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [], total: 0 }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory/typeahead',
  route: typeaheadRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    await hire(t, { legalEntityId: legalEntityId!, given: 'Rita', family: 'Outra' });
    return { method: 'GET', query: { text: 'rita' } };
  },
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory/chart',
  route: chartRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    await hire(t, { legalEntityId: legalEntityId!, given: 'Rita', family: 'Outra' });
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(JSON.stringify(response.body)).not.toContain('Rita'),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory/incoming',
  route: incomingRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/directory/restrictions',
  route: restrictionsRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const target = await hire(t, { legalEntityId: legalEntityId! });
    await setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'Proteção' });
    return { method: 'GET', query: { personId: target.personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
});

/** The Organization a Host User linked to no Person looks at. */
interface UnlinkedWorld {
  readonly t: TestContext;
  readonly second: Id;
  readonly foundry: Id;
  /** In the foundry unit of the first Legal Entity. */
  readonly melter: Hired;
  /** At the top unit of the first Legal Entity. */
  readonly clerk: Hired;
  /** In the second Legal Entity. */
  readonly seller: Hired;
}

async function unlinkedWorld(): Promise<UnlinkedWorld> {
  const { t, first, second } = await organization();
  const foundry = await unit(t, 'Fundição');
  const melter = await hire(t, { legalEntityId: first, given: 'Amanda', family: 'Fundida', unitId: foundry });
  const clerk = await hire(t, { legalEntityId: first, given: 'Beto', family: 'Raiz' });
  const seller = await hire(t, { legalEntityId: second, given: 'Célia', family: 'Segunda' });
  await settle(t);
  return { t, second, foundry, melter, clerk, seller };
}

const NAMES = ['Amanda Fundida', 'Beto Raiz', 'Célia Segunda'] as const;

interface UnlinkedCase {
  readonly viewer: string;
  /** The viewer's Grant, if any; the viewer is linked to no Person unless `linked`. */
  readonly grant?: (world: UnlinkedWorld) => TestGrant;
  readonly linked?: boolean;
  /** The names the viewer finds in the directory, the search and the chart. */
  readonly sees: readonly (typeof NAMES)[number][];
}

/** Access cases as data: who a Host User sees in the Directory, the search and the chart. */
const UNLINKED_CASES: readonly UnlinkedCase[] = [
  { viewer: 'linked to no Person and holding no Grant', sees: [] },
  { viewer: 'linked to no Person, with a Grant over one unit', grant: world => ({ capabilities: ['huvela.directory.view'], unitIds: [world.foundry] }), sees: ['Amanda Fundida'] },
  { viewer: 'linked to no Person, with a Grant over one Legal Entity', grant: world => ({ capabilities: ['huvela.directory.view'], legalEntityIds: [world.second] }), sees: ['Célia Segunda'] },
  { viewer: 'linked to no Person, with a Grant over everyone', grant: () => ({ capabilities: ['huvela.directory.view'] }), sees: [...NAMES] },
  { viewer: 'linked to no Person, with a Grant that does not carry huvela.directory.view', grant: () => ({ capabilities: ['huvela.people.view'] }), sees: [] },
  { viewer: 'linked to no Person, with a Grant without the directory Data Class', grant: () => ({ capabilities: ['huvela.directory.view'], dataClasses: ['employment'] }), sees: [] },
  { viewer: 'a linked worker holding no Grant', linked: true, sees: [...NAMES] },
];

describe('a Host User linked to no Person', () => {
  for (const item of UNLINKED_CASES) {
    it(`${item.viewer} sees ${item.sees.length === 0 ? 'nobody' : item.sees.join(', ')}`, async () => {
      const world = await unlinkedWorld();
      const { t } = world;
      let viewer: TestContext;
      if (item.linked) viewer = (await colleague(t, world.melter.legalEntityId)).user;
      else viewer = await t.asUser({ id: 'external-contact' }, { permissions: ['huvela.directory.view'] });
      if (item.grant) await grantFor(t, viewer, item.grant(world));
      // The linked worker's own card (Caio) is not part of the case.
      const others = (names: readonly string[]) => names.filter(name => !name.startsWith('Caio'));

      const page = await directory(viewer.ctx, { pageSize: 100 });
      expect(others(page.items.map(card => card.name)).sort()).toEqual([...item.sees].sort());
      expect(page.viewerLinked).toBe(item.linked === true);
      const response = await viewer.request(directoryRoute, { method: 'GET' });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ viewerLinked: item.linked === true });

      for (const name of NAMES) {
        const shown = item.sees.includes(name);
        const typed = await directoryTypeahead(viewer.ctx, { text: name.split(' ')[0]! });
        expect(typed.items.map(found => found.name), name).toEqual(shown ? [name] : []);
        expect((await directory(viewer.ctx, { text: name })).items.map(card => card.name), name).toEqual(shown ? [name] : []);
      }
      const card = directoryCard(viewer.ctx, { personId: world.melter.personId });
      if (item.sees.includes('Amanda Fundida')) await expect(card).resolves.toMatchObject({ name: 'Amanda Fundida' });
      else await expect(card).rejects.toMatchObject({ code: 'not_found' });

      const chart = await orgChart(viewer.ctx, { depth: 5 });
      expect(chart.viewerLinked).toBe(item.linked === true);
      const charted = others(chart.units.flatMap(slots => [slots.head, slots.acting, ...slots.members]).flatMap(slot => (slot?.kind === 'person' ? [slot.name] : [])));
      expect(charted.sort()).toEqual([...item.sees].sort());
      if (item.sees.length === 0) expect(chart.units).toEqual([]);
      if (item.viewer.includes('one unit')) expect(chart.units.map(slots => slots.name)).toContain('Fundição');
    });
  }

  it('a Visibility Restriction still hides a person from a Grant holder, and leaves the placeholder in their chart', async () => {
    const world = await unlinkedWorld();
    const { t } = world;
    await setVisibilityRestriction(t.ctx, { personId: world.melter.personId, reason: 'Medida de proteção' });
    const viewer = await t.asUser({ id: 'external-contact' }, { permissions: ['huvela.directory.view'] });
    await grantFor(t, viewer, { capabilities: ['huvela.directory.view'], unitIds: [world.foundry] });
    expect((await directory(viewer.ctx, {})).items).toEqual([]);
    const chart = await orgChart(viewer.ctx, { depth: 5 });
    const foundry = unitNamed(chart.units, 'Fundição');
    expect(foundry.members.map(slotName)).toEqual(['restricted']);
    expect(JSON.stringify(chart)).not.toMatch(/Amanda|Beto|Célia/);
  });
});

describe('the Processing Registry', () => {
  it('declares directory publication under legitimate interest, with export and erase handlers', async () => {
    expect(privacy).toEqual([expect.objectContaining({
      activity: 'people.directory_publication',
      dataClasses: ['directory', 'personal_identity'],
      legalBasis: 'legitimate_interest',
      tables: [peopleVisibilityRestriction],
    })]);
    const { t, first } = await organization();
    const target = await hire(t, { legalEntityId: first });
    await setVisibilityRestriction(t.ctx, { personId: target.personId, reason: 'Proteção' });
    const [declaration] = privacy;
    const exported = await defineQuery('test.exportDirectory37', async ctx => declaration.export(ctx, target.personId))(t.ctx, {});
    expect(exported).toEqual([expect.objectContaining({ reason: 'Proteção', validFrom: TODAY })]);
    expect(JSON.stringify(exported)).not.toContain(t.session.user.id);
  });
});

describe('the demo', () => {
  it('makes the cast browsable, with the vacant Quality headship, the acting holder in Maintenance, the dotted line from Europe Sales and one placeholder', async () => {
    const t = await createTestContext({ permissions: 'all' });
    realPeople(t);
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
        { module: 'people-directory', demo: { dependsOn: ['people-management'], seed: directoryDemo.seed } },
        { module: 'access', demo: { dependsOn: ['people-directory'], seed: accessDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    const restricted = bound.relationship(story.cases.visibilityRestriction);
    // The employee persona is linked to their Person, so they browse every colleague.
    const employee = await t.asUser({ id: `demo-persona:${bound.persona('employee').key}` }, { permissions: ['huvela.directory.view'] });

    const browsed = await directory(employee.ctx, { pageSize: 100 });
    expect(browsed.total).toBeGreaterThanOrEqual(50);
    expect(browsed.items.map(item => item.personId)).not.toContain(restricted.personId);

    const chart = await orgChart(employee.ctx, { depth: 10, dottedLines: true });
    const quality = chart.units.find(item => item.id === bound.unit(story.cases.vacantHeadship).id)!;
    expect(quality).toMatchObject({ vacant: true, head: null });
    expect(quality.inheritedManager).toMatchObject({ kind: 'person' });
    const maintenance = chart.units.find(item => item.id === bound.unit('unit:maintenance').id)!;
    expect(maintenance.acting).toMatchObject({ kind: 'person' });
    expect(maintenance.head).toMatchObject({ kind: 'person' });
    const europeManager = bound.relationship('relationship:europe-manager');
    expect(chart.dottedLines!.some(edge => edge.from.relationshipId === europeManager.id)).toBe(true);
    const placeholders = chart.units.flatMap(item => [item.head, item.acting, ...item.members]).filter(slot => slot?.kind === 'restricted');
    expect(placeholders).toHaveLength(1);
    expect(JSON.stringify(chart)).not.toContain(restricted.personId);

    // The people view draws the same story: reporting lines with one ghost, and the dotted line from Europe Sales.
    const reporting = await orgChart(employee.ctx, { view: 'people', depth: 10, dottedLines: true });
    expect(reporting.reports!.nodes.filter(node => node.slot.kind === 'restricted')).toHaveLength(1);
    expect(reporting.reports!.nodes.some(node => node.level >= 3)).toBe(true);
    expect(reporting.dottedLines!.some(edge => edge.from.relationshipId === europeManager.id)).toBe(true);
    expect(JSON.stringify(reporting)).not.toContain(restricted.personId);
    // Past the reorganization two months ahead, the chart shows the units that exist then.
    const later = await orgChart(employee.ctx, { depth: 10, date: LocalDate.addDays(chart.on, 90) });
    expect(later.units.map(item => item.name)).toContain('Engenharia de Processos');
    expect(chart.units.map(item => item.name)).not.toContain('Engenharia de Processos');
    expect(later.changes.some(item => item.on > chart.on)).toBe(true);

    // The external processor's contact is nobody in the cast and holds no Grant: everything is
    // empty, and the screens explain why.
    const processor = await t.asUser({ id: `demo-persona:${bound.unlinkedPersona('processor').key}` }, { permissions: ['huvela.directory.view'] });
    expect(await directory(processor.ctx, {})).toMatchObject({ items: [], total: 0, viewerLinked: false });
    expect((await directoryTypeahead(processor.ctx, { text: browsed.items[0]!.name.split(' ')[0]! })).items).toEqual([]);
    expect(await orgChart(processor.ctx, { depth: 10 })).toMatchObject({ units: [], viewerLinked: false });
  }, 240_000);
});
