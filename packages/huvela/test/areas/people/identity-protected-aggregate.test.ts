/**
 * `protectedAggregate` through the people area's entry point (ADR 0161, ADR 0063): a Composition
 * Release of a closed quarter hides its small cells and never shows them as a number; a second
 * request for the period returns the stored release; a later quarter whose population differs by
 * fewer Persons than the minimum lets the earlier one stand, and a larger change hides the cells
 * whose own members changed little; a Legal Entity that differs too little from its Organization is
 * withheld; no Grant opens it row by row, only the diversity Aggregate Entitlement over the whole
 * scope; each read is an aggregate read of `protected` in the access log; a withdrawal of consent
 * clears the cells that counted the person.
 */
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { describe, expect, it } from 'vitest';
import {
  type CompositionReleaseView, type ProtectedAggregateInput, confirmRelationship, createPerson, draftRelationship, protectedAggregate, withdrawSelfIdentification,
} from '../../../server/areas/people';
import { peopleProtectedRelease, peopleSelfIdentification } from '../../../server/areas/people/identity/protected/schema';
import type { DataClass } from '../../../server/db/schema/columns';
import { createProfile, grantAccess, openBreakGlass } from '../../../server/kernel/access';
import { compositionRelease, discoverCompositionRelease } from '../../../server/kernel/analytics';
import { accessLog } from '../../../server/kernel/audit/schema';
import { type Id, newId } from '../../../server/kernel/ids';
import { runDue } from '../../../server/kernel/scheduler';
import { type Clock, Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { placementFacts } from './placement';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities } from '../../support';

const VIEW = 'huvela.insights.view';
const DIVERSITY = 'huvela.insights.diversity_view';
const ANALYST_PERMISSIONS: readonly PermissionCode[] = [VIEW, DIVERSITY];
const LONG_AGO = LocalDate.parse('2024-01-02');

interface World {
  readonly t: TestContext;
  readonly entities: { readonly a: Id; readonly b: Id };
  readonly analyst: TestContext;
}

async function world(clock?: Clock): Promise<World> {
  const t = await createTestContext({ permissions: 'all', ...(clock ? { clock } : {}) });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
  const [a, b] = await testLegalEntities(t, 2);
  const analyst = await t.asUser({ id: 'analyst', name: 'Analista de Diversidade' }, { permissions: ANALYST_PERMISSIONS });
  await seen(analyst);
  return { t, entities: { a: a!, b: b! }, analyst };
}

let profiles = 0;

/** A Grant of a profile made for `userId`: the engine's capability, with the diversity entitlement when asked. */
async function give(w: World, userId: string, grant: { dataClasses?: readonly DataClass[]; entitled?: boolean; legalEntityIds?: readonly Id[] | null; breakGlass?: boolean; user?: TestContext }) {
  const admin = await accessAdministrator(w.t);
  profiles += 1;
  const profile = await createProfile(admin.ctx, {
    name: `Diversity profile ${profiles}`,
    capabilities: [VIEW],
    dataClasses: grant.dataClasses ?? ['directory'],
    aggregateEntitlements: grant.entitled === false ? [] : [DIVERSITY],
  });
  if (grant.breakGlass) return openBreakGlass(grant.user!.ctx, { reason: 'Incidente em produção agora', profileId: profile.id });
  return grantAccess(admin.ctx, {
    userId,
    profileId: profile.id,
    legalEntityIds: grant.legalEntityIds ?? null,
    unitIds: null,
    justification: 'Test Grant across Legal Entities',
    reason: 'Test Grant',
  });
}

let names = 0;

/** Hires a fictional person at a Legal Entity and records their answer to the race question, as they would. */
async function hire(w: World, legalEntityId: Id, race: string | null, start: LocalDate = LONG_AGO, sex?: 'female' | 'male'): Promise<Id> {
  names += 1;
  const person = await createPerson(w.t.ctx, { civilIdentity: { legalName: `Pessoa Fictícia ${names}`, birthDate: LocalDate.parse('1990-03-04'), ...(sex ? { sex } : {}) } });
  const drafted = await draftRelationship(w.t.ctx, {
    personId: person.id,
    legalEntityId,
    kind: 'employee',
    start,
    contractTerms: { contractType: 'indefinite' },
    facts: await placementFacts(w.t, legalEntityId),
  });
  await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
  w.t.people.addPerson({ personId: person.id, name: `Pessoa Fictícia ${names}` });
  w.t.people.addRelationship({ relationshipId: drafted.relationship.id, personId: person.id, legalEntityId, start });
  if (race !== null) {
    await w.t.db.insert(peopleSelfIdentification).values({
      id: newId(),
      organizationId: w.t.organization.id,
      personId: person.id,
      question: 'race',
      answer: race === 'declined' ? 'declined' : 'value',
      value: race === 'declined' ? null : race,
      answeredAt: w.t.ctx.clock.now(),
    });
  }
  return person.id;
}

async function hireMany(w: World, legalEntityId: Id, counts: Readonly<Record<string, number>>, start?: LocalDate): Promise<Id[]> {
  const ids: Id[] = [];
  for (const [race, count] of Object.entries(counts)) {
    for (let index = 0; index < count; index += 1) ids.push(await hire(w, legalEntityId, race === 'not_asked' ? null : race, start));
  }
  return ids;
}

const composition = (period: string, scope: ProtectedAggregateInput['scope'] = { kind: 'organization' }): ProtectedAggregateInput => ({
  purpose: 'workforce_composition',
  scope,
  dimension: 'self_identification.race',
  period,
});

const cell = (release: CompositionReleaseView, category: string | null, by: string | null = null) => release.cells.find(item => item.category === category && item.by === by);

it('serves only the scheduled release, including standing quarters and withdrawal, never under break-glass', async () => {
  const clock = manualClock(Instant.parse('2026-04-05T00:00:00Z'));
  const w = await world(clock);
  const [first] = await hireMany(w, w.entities.a, { white: 7, brown: 5, declined: 2 });
  await give(w, 'analyst', {});
  const job = await w.t.asMachine({ id: 'job:huvela.scheduler.tick', label: 'Scheduler' });
  const publish = async () => {
    await discoverCompositionRelease(job.ctx, undefined);
    expect(await runDue(job.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  };
  expect(await compositionRelease(w.analyst.ctx, composition('2026-Q1'))).toBeNull();
  await publish();
  const q1 = await compositionRelease(w.analyst.ctx, composition('2026-Q1'));
  expect(q1).toMatchObject({ outcome: 'released', cells: expect.arrayContaining([
    { category: 'white', by: null, decision: 'shown', reason: null, count: 7 },
    { category: 'brown', by: null, decision: 'hidden', reason: 'complementary', count: null },
  ]) });
  await hireMany(w, w.entities.a, { white: 2 }, LocalDate.parse('2026-04-05'));
  clock.set(Instant.parse('2026-07-05T00:00:00Z'));
  await publish();
  const q2 = await compositionRelease(w.analyst.ctx, composition('2026-Q2'));
  expect(q2).toMatchObject({ outcome: 'stands', reason: 'small_change', standing: { id: q1?.id }, cells: q1?.cells });
  clock.set(Instant.parse('2026-10-05T00:00:00Z'));
  await hireMany(w, w.entities.a, { black: 6 }, LocalDate.parse('2026-08-03'));
  await publish();
  expect(await compositionRelease(w.analyst.ctx, composition('2026-Q3'))).toMatchObject({ outcome: 'released', cells: expect.arrayContaining([
    { category: 'white', by: null, decision: 'hidden', reason: 'membership_change', count: null },
    { category: 'black', by: null, decision: 'shown', reason: null, count: 6 },
  ]) });

  const emergency = await w.t.asUser({ id: 'emergency' }, { permissions: [VIEW, DIVERSITY, 'huvela.access.break_glass'] });
  await give(w, 'emergency', { breakGlass: true, user: emergency });
  await expect(compositionRelease(emergency.ctx, composition('2026-Q1'))).rejects.toMatchObject({ code: 'no_access' });

  const person = await w.t.asUser({ id: 'withdrawing-person' }, { permissions: ['huvela.self.use'] });
  await linkFor(w.t, person, first!);
  await withdrawSelfIdentification(person.ctx, {}, { expectedVersion: 1 });
  for (const period of ['2026-Q1', '2026-Q2', '2026-Q3']) {
    expect(await compositionRelease(w.analyst.ctx, composition(period))).toMatchObject({ erased: true, cells: [] });
  }
});

it('seals equity measures, logs aggregate access and rejects a neighbouring cut', async () => {
  const w = await world();
  const analyst = await w.t.asUser({ id: 'equity-analyst' }, { permissions: ['huvela.pay_equity.run', 'huvela.compensation.read'] });
  await grantFor(w.t, analyst, { capabilities: ['huvela.pay_equity.run'], dataClasses: ['compensation'], legalEntityIds: [w.entities.a] });
  const on = LocalDate.parse('2026-11-18');
  const rows = [];
  for (const sex of ['female', 'male'] as const) {
    for (let index = 0; index < 5; index += 1) {
      const personId = await hire(w, w.entities.a, null, LONG_AGO, sex);
      const [relationship] = await w.t.people.relationshipsOf(w.t.ctx, { personId, on });
      rows.push({ relationshipId: relationship!.relationshipId, cohortKey: 'analyst', factorKey: null, amount: sex === 'male' ? '1100' : '1000' });
    }
  }
  const input = { purpose: 'pay_equity', dimension: 'sex_in_documents', currency: 'EUR', reference: 'male', on, legalEntityId: w.entities.a, rows } as const;
  const first = await protectedAggregate(analyst.ctx, input);
  expect(first).toMatchObject({ count: 10, cells: expect.arrayContaining([expect.objectContaining({ group: 'analyst', state: 'shown', reference: { count: 5, mean: '1100.00', median: '1100.00' } })]) });
  expect(JSON.stringify(first)).not.toContain(rows[0]!.relationshipId);
  expect(await protectedAggregate(analyst.ctx, input)).toEqual(first);
  await expect(protectedAggregate(analyst.ctx, { ...input, rows: rows.slice(1) })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  expect(await w.t.db.select().from(accessLog).where(eq(accessLog.organizationId, w.t.organization.id)))
    .toEqual(expect.arrayContaining([expect.objectContaining({ access: 'aggregate' })]));
});

describe('protectedAggregate: a Composition Release', () => {
  it('releases the stock of a closed quarter with its small cells hidden, never as a number, logged as an aggregate read', async () => {
    const w = await world();
    const ids = await hireMany(w, w.entities.a, { white: 7, brown: 5, declined: 2 });
    await give(w, 'analyst', {});
    const release = await expectAuditEvent(w.analyst, { action: 'people.protected_release.stored', subject: { kind: 'people_protected_release' } },
      () => protectedAggregate(w.analyst.ctx, composition('2026-Q3')));
    expect(release).toMatchObject({ purpose: 'workforce_composition', period: '2026-Q3', referenceOn: '2026-09-30', outcome: 'released', minimum: 5, standing: null, erased: false });
    expect(cell(release, null)).toEqual({ category: null, by: null, decision: 'shown', reason: null, count: 14 });
    expect(cell(release, 'white')).toMatchObject({ decision: 'shown', count: 7 });
    expect(cell(release, 'declined')).toMatchObject({ decision: 'hidden', reason: 'below_minimum', count: null });
    // The two who declined would be the total less the others: the smallest shown cell goes too.
    expect(cell(release, 'brown')).toMatchObject({ decision: 'hidden', reason: 'complementary', count: null });
    // Every category is listed; an empty one is hidden like the others and never shown as zero.
    expect(cell(release, 'indigenous')).toMatchObject({ decision: 'hidden', count: null });
    expect(release.cells.filter(item => item.decision === 'hidden').every(item => item.count === null)).toBe(true);
    // No Person and no answer of anyone comes back.
    const text = JSON.stringify(release);
    for (const id of ids) expect(text).not.toContain(id);

    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.actorId, 'analyst')));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      access: 'aggregate',
      dataClass: 'protected',
      subjectKind: 'person',
      subjectIds: [],
      subjectCount: 0,
      query: { capability: VIEW, entitlement: DIVERSITY, basis: 'aggregate', purpose: 'workforce_composition', scope: 'organization', dimension: 'self_identification.race', period: '2026-Q3' },
    });

    // The Release Ledger holds the Persons it counted and no protected value.
    const [stored] = await w.t.db.select().from(peopleProtectedRelease).where(eq(peopleProtectedRelease.id, release.id));
    expect(stored!.members).toEqual([...ids].sort());
    expect(stored!.memberCount).toBe(14);
    expect(stored!.populationHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('is the same for every reader and never recomputed: asking again returns the stored release', async () => {
    const w = await world();
    await hireMany(w, w.entities.a, { white: 7, brown: 6 });
    await give(w, 'analyst', {});
    const first = await protectedAggregate(w.analyst.ctx, composition('2026-Q3'));
    await hireMany(w, w.entities.a, { black: 6 });
    const colleague = await w.t.asUser({ id: 'colleague', name: 'Colega Analista' }, { permissions: ANALYST_PERMISSIONS });
    await seen(colleague);
    await give(w, 'colleague', {});
    const again = await expectAuditEvent(colleague, { action: 'people.protected_release.read' }, () => protectedAggregate(colleague.ctx, composition('2026-Q3')));
    expect(again).toEqual(first);
    expect(cell(again, 'black')).toMatchObject({ decision: 'hidden', count: null });
  });

  it('lets an earlier release stand when the population changed by fewer than the minimum, and hides the cells that changed little after a larger change', async () => {
    const w = await world();
    await hireMany(w, w.entities.a, { white: 7, brown: 5, declined: 2 });
    await hireMany(w, w.entities.a, { white: 2 }, LocalDate.parse('2026-04-06'));
    await hireMany(w, w.entities.a, { black: 6 }, LocalDate.parse('2026-08-03'));
    await give(w, 'analyst', {});
    const q1 = await protectedAggregate(w.analyst.ctx, composition('2026-Q1'));
    expect(q1).toMatchObject({ outcome: 'released' });
    expect(cell(q1, null)).toMatchObject({ count: 14 });

    // Two more people since the first quarter: the release of 2026-Q1 stands.
    const q2 = await protectedAggregate(w.analyst.ctx, composition('2026-Q2'));
    expect(q2).toMatchObject({ outcome: 'stands', reason: 'small_change', standing: { id: q1.id, period: '2026-Q1' } });
    expect(q2.cells).toEqual(q1.cells);

    // Eight more than in the last release with its own population: a new release, in which the
    // white cell, whose own members changed by two, is hidden.
    const q3 = await protectedAggregate(w.analyst.ctx, composition('2026-Q3'));
    expect(q3).toMatchObject({ outcome: 'released', standing: null });
    expect(cell(q3, null)).toMatchObject({ decision: 'shown', count: 22 });
    expect(cell(q3, 'white')).toMatchObject({ decision: 'hidden', reason: 'membership_change', count: null });
    expect(cell(q3, 'black')).toMatchObject({ decision: 'shown', count: 6 });
    expect(cell(q3, 'brown')).toMatchObject({ decision: 'shown', count: 5 });

    // A request for the quarter that stood still answers that it stands.
    expect(await protectedAggregate(w.analyst.ctx, composition('2026-Q2'))).toEqual(q2);
  });

  it('withholds a Legal Entity whose Organization has between one and four Persons more, and releases one that differs by more', async () => {
    const w = await world();
    await hireMany(w, w.entities.a, { white: 6, brown: 6 });
    await hireMany(w, w.entities.b, { white: 2 });
    await give(w, 'analyst', {});
    const withheld = await protectedAggregate(w.analyst.ctx, composition('2026-Q3', { kind: 'legal_entity', legalEntityId: w.entities.a }));
    expect(withheld).toMatchObject({ outcome: 'withheld', reason: 'parent_difference', cells: [] });

    const other = await world();
    await hireMany(other, other.entities.a, { white: 6, brown: 6 });
    await hireMany(other, other.entities.b, { white: 5, brown: 5 });
    await give(other, 'analyst', {});
    const released = await protectedAggregate(other.analyst.ctx, composition('2026-Q3', { kind: 'legal_entity', legalEntityId: other.entities.a }));
    expect(released).toMatchObject({ outcome: 'released', scope: { kind: 'legal_entity', legalEntityId: other.entities.a } });
    expect(cell(released, 'white')).toMatchObject({ decision: 'shown', count: 6 });
  });

  it('crosses the protected dimension with one open dimension and keeps every pair a cell', async () => {
    const w = await world();
    await hireMany(w, w.entities.a, { white: 5, brown: 5 });
    await hireMany(w, w.entities.b, { white: 5, brown: 5 });
    await give(w, 'analyst', {});
    const release = await protectedAggregate(w.analyst.ctx, { ...composition('2026-Q3'), by: 'legal_entity' });
    expect(cell(release, null, w.entities.a)).toMatchObject({ decision: 'shown', count: 10 });
    expect(cell(release, 'brown', w.entities.b)).toMatchObject({ decision: 'shown', count: 5 });
    expect(cell(release, 'asian', w.entities.b)).toMatchObject({ decision: 'hidden', count: null });
  });

  it('counts the hires of a closed year for workforce_flows', async () => {
    const w = await world();
    await hireMany(w, w.entities.a, { white: 9 });
    await hireMany(w, w.entities.a, { white: 3, brown: 3 }, LocalDate.parse('2025-05-05'));
    await give(w, 'analyst', {});
    const release = await protectedAggregate(w.analyst.ctx, { purpose: 'workforce_flows', flow: 'hires', scope: { kind: 'organization' }, dimension: 'self_identification.race', period: '2025' });
    expect(release).toMatchObject({ purpose: 'workforce_flows', flow: 'hires', period: '2025', referenceOn: '2025-12-31', outcome: 'released' });
    expect(cell(release, null)).toMatchObject({ decision: 'shown', count: 6 });
    expect(cell(release, 'white')).toMatchObject({ decision: 'hidden', count: null });
  });

  it('clears the cells of the releases that counted a person who withdraws consent; the ledger keeps them', async () => {
    const w = await world();
    const [first] = await hireMany(w, w.entities.a, { white: 7, brown: 6 });
    await give(w, 'analyst', {});
    const release = await protectedAggregate(w.analyst.ctx, composition('2026-Q3'));
    expect(release.cells.length).toBeGreaterThan(0);
    const person = await w.t.asUser({ id: 'person', name: 'Pessoa Fictícia' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, person, first!);
    await expectAuditEvent(person, { action: 'people.protected_release.erased', subject: { id: release.id } },
      () => withdrawSelfIdentification(person.ctx, {}, { expectedVersion: 1 }));
    const after = await protectedAggregate(w.analyst.ctx, composition('2026-Q3'));
    expect(after).toMatchObject({ id: release.id, erased: true, cells: [] });
    const [stored] = await w.t.db.select().from(peopleProtectedRelease).where(eq(peopleProtectedRelease.id, release.id));
    expect(stored!.members).toContain(first);
  });
});

/** Who may read a Composition Release, by the Grant they hold (access cases as data). */
const ACCESS_CASES: readonly {
  readonly name: string;
  readonly grant: { readonly dataClasses?: readonly DataClass[]; readonly entitled?: boolean; readonly over?: 'a' | 'everyone'; readonly breakGlass?: boolean } | null;
  readonly permissions?: readonly PermissionCode[];
  readonly scope: 'organization' | 'a';
  readonly reads: 'released' | { readonly code: string; readonly rule?: string };
}[] = [
  { name: 'the entitlement over everyone opens the Organization', grant: { over: 'everyone' }, scope: 'organization', reads: 'released' },
  { name: 'the entitlement over one Legal Entity opens that Legal Entity', grant: { over: 'a' }, scope: 'a', reads: 'released' },
  { name: 'the entitlement over one Legal Entity does not open the Organization', grant: { over: 'a' }, scope: 'organization', reads: { code: 'no_access' } },
  {
    name: 'a Grant carrying protected row by row opens nothing',
    grant: { over: 'everyone', entitled: false, dataClasses: ['directory', 'employment', 'protected'] },
    permissions: [VIEW, DIVERSITY, 'huvela.protected.read'],
    scope: 'organization',
    reads: { code: 'no_access', rule: 'aggregate_only' },
  },
  { name: 'without the diversity Permission the entitlement is not carried', grant: { over: 'everyone' }, permissions: [VIEW], scope: 'organization', reads: { code: 'no_access' } },
  { name: 'without any Grant nothing opens', grant: null, scope: 'organization', reads: { code: 'no_access' } },
  { name: 'without the engine\'s capability it is refused', grant: { over: 'everyone' }, permissions: [DIVERSITY], scope: 'organization', reads: { code: 'no_permission' } },
  { name: 'break-glass carries no entitlement', grant: { over: 'everyone', breakGlass: true }, permissions: [VIEW, DIVERSITY, 'huvela.access.break_glass'], scope: 'organization', reads: { code: 'no_access' } },
];

describe('access cases: protectedAggregate', () => {
  for (const item of ACCESS_CASES) {
    it(item.name, async () => {
      const w = await world();
      await hireMany(w, w.entities.a, { white: 6, brown: 6 });
      await hireMany(w, w.entities.b, { white: 6, brown: 6 });
      const reader = await w.t.asUser({ id: 'analyst' }, { permissions: item.permissions ?? ANALYST_PERMISSIONS });
      if (item.grant) {
        await give(w, 'analyst', {
          ...(item.grant.dataClasses ? { dataClasses: item.grant.dataClasses } : {}),
          ...(item.grant.entitled === false ? { entitled: false } : {}),
          legalEntityIds: item.grant.over === 'a' ? [w.entities.a] : null,
          ...(item.grant.breakGlass ? { breakGlass: true, user: reader } : {}),
        });
      }
      const read = protectedAggregate(reader.ctx, composition('2026-Q3', item.scope === 'a' ? { kind: 'legal_entity', legalEntityId: w.entities.a } : { kind: 'organization' }));
      if (item.reads === 'released') {
        expect(await read).toMatchObject({ outcome: 'released' });
        return;
      }
      await expect(read).rejects.toMatchObject({ code: item.reads.code, ...(item.reads.rule ? { details: { rule: item.reads.rule } } : {}) });
      // A refusal stores nothing.
      expect(await w.t.db.select().from(peopleProtectedRelease).where(eq(peopleProtectedRelease.organizationId, w.t.organization.id))).toEqual([]);
    });
  }
});

describe('protectedAggregate: typed errors', () => {
  it('refuses unknown dimensions, open dimensions and periods, a period not closed, and voluntary exits', async () => {
    const w = await world();
    await give(w, 'analyst', {});
    const ask = (input: Partial<ProtectedAggregateInput> & Record<string, unknown>) => protectedAggregate(w.analyst.ctx, { ...composition('2026-Q3'), ...input } as ProtectedAggregateInput);
    await expect(ask({ dimension: 'self_identification.religion' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_dimension' } });
    await expect(ask({ dimension: 'personal_identity.sex' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_dimension' } });
    // The generic pack asks for no statutory declarations.
    await expect(ask({ dimension: 'statutory_declaration.race' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_dimension' } });
    await expect(ask({ by: 'unit' as never })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_open_dimension' } });
    await expect(ask({ period: '2026-09' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_period' } });
    await expect(ask({ period: '2026-Q4' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'period_not_closed' } });
    await expect(protectedAggregate(w.analyst.ctx, { purpose: 'workforce_flows', flow: 'exits', scope: { kind: 'organization' }, dimension: 'self_identification.race', period: '2025' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'exits_statutory_only' } });
    await expect(protectedAggregate(w.analyst.ctx, { purpose: 'workforce_flows', flow: 'hires', scope: { kind: 'organization' }, dimension: 'self_identification.race', period: '2026' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'period_not_closed' } });
    expect((await auditEventsOf(w.analyst)).filter(event => event.action.startsWith('people.protected_release.'))).toEqual([]);
  });
});
