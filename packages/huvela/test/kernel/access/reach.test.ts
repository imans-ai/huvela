/**
 * Reach sources (ADR 0071) through the access module's entry point: reach rows with their own
 * unit and their source (`unit_id`, `via`), and capabilities that declare the sources they travel
 * through. A recruiter's unit Grant reaches the candidates of that unit's Openings and none of its
 * employees; a people capability reaches the employees and no candidate; a capability that declares
 * nothing reaches exactly what it reached before. Then the people area's Person reach: a foreign
 * source's row never lists a candidate among the people.
 */
import { and, eq, sql } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PermissionCode } from '@imans/app-kit';
import { createPerson, listPeople } from '../../../server/areas/people';
import { registerPersonReach } from '../../../server/areas/people/ports';
import { saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import { PEOPLE_REACH_VIA, authorize, capabilityRegistrations, population, readWithAccess, registerCapability } from '../../../server/kernel/access';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createFixtureTables, createTestContext, grantFor, linkFor, testLegalEntities, testSubjectKind } from '../../support';

/** A stand-in for the Person reach: one row per source, with its own unit and its source. */
const accessSampleReach = tenantTable('access_sample_reach', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  unitId: idColumn('unit_id'),
  via: text('via').notNull(),
  name: classified(text('name').notNull(), 'directory'),
});

const CANDIDACY = 'sample.candidacy';
/** Travels through candidacies only, as a recruiting capability does. */
const CANDIDATES_VIEW = 'huvela.sample_candidacy.view' as PermissionCode;
/** Travels through both sources. */
const TALENT_VIEW = 'huvela.sample_talent.view' as PermissionCode;
/** Declares nothing: the people area's rows only, as before. */
const PLAIN_VIEW = 'huvela.sample_plain.view' as PermissionCode;

const undo: (() => void)[] = [];
registerDefaults('org', orgDefaults);

beforeAll(async () => {
  await createFixtureTables({ accessSampleReach });
  undo.push(
    registerCapability(CANDIDATES_VIEW, { owner: 'sample', self: 'read', manager: 'read', travelsVia: [CANDIDACY] }),
    registerCapability(TALENT_VIEW, { owner: 'sample', self: 'none', manager: 'none', travelsVia: [CANDIDACY, PEOPLE_REACH_VIA] }),
    registerCapability(PLAIN_VIEW, { owner: 'sample', self: 'read', manager: 'read' }),
  );
});

afterAll(() => {
  while (undo.length > 0) undo.pop()!();
});

const START = LocalDate.parse('2024-01-02');
const day = (text: string) => LocalDate.parse(text);

const subject = {
  person: accessSampleReach.personId,
  relationship: accessSampleReach.relationshipId,
  legalEntity: accessSampleReach.legalEntityId,
  unit: accessSampleReach.unitId,
  via: accessSampleReach.via,
};

/** The reach rows the actor reads, by name; `withSource: false` reads them as an area's own table that names no source. */
const reached = defineQuery('access-reach-test.reached', async (ctx, input: { capability: PermissionCode; withSource?: boolean; withUnit?: boolean }) => {
  const rows = await readWithAccess(ctx, {
    capability: input.capability,
    subjectKind: testSubjectKind,
    subject: {
      person: subject.person,
      relationship: subject.relationship,
      legalEntity: subject.legalEntity,
      ...(input.withUnit === false ? {} : { unit: subject.unit }),
      ...(input.withSource === false ? {} : { via: subject.via }),
    },
    tables: accessSampleReach,
    query: ({ where, select }) => ctx.tx.select({ id: accessSampleReach.id, name: accessSampleReach.name, ...select }).from(accessSampleReach)
      .where(and(eq(accessSampleReach.organizationId, ctx.organization.id), where)),
  });
  return rows.map(row => row.name ?? '').sort();
});

const counted = defineQuery('access-reach-test.counted', async (ctx, input: { capability: PermissionCode }) => {
  const where = await population(ctx, { capability: input.capability, subject });
  const rows = await ctx.tx.select({ id: accessSampleReach.id }).from(accessSampleReach).where(and(eq(accessSampleReach.organizationId, ctx.organization.id), where));
  return rows.length;
});

/** Whether the actor may write about one reach row, as `authorize` answers it. */
const mayWrite = defineQuery('access-reach-test.mayWrite', async (ctx, input: {
  capability: PermissionCode;
  personId: Id;
  relationshipId?: Id | null;
  legalEntityId: Id;
  unitId?: Id | null;
  via?: string;
}) => {
  try {
    await authorize(ctx, {
      capability: input.capability,
      subject: {
        personId: input.personId,
        relationshipId: input.relationshipId ?? null,
        legalEntityId: input.legalEntityId,
        ...(input.unitId === undefined ? {} : { unitId: input.unitId }),
        ...(input.via === undefined ? {} : { via: input.via }),
      },
      classes: ['directory'],
    });
    return 'allowed';
  }
  catch (error) {
    return (error as { details?: { rule?: string } }).details?.rule ?? String(error);
  }
});

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  readonly plant: Id;
  readonly line: Id;
  readonly office: Id;
  readonly employee: { readonly personId: Id; readonly relationshipId: Id };
  readonly candidatePersonId: Id;
  readonly userWith: (grant: { capabilities: readonly string[]; unitIds?: readonly Id[] | null; legalEntityIds?: readonly Id[] | null }) => Promise<TestContext>;
}

/**
 * A plant with a line under it and an office beside it. Rows: an employee placed on the line (the
 * people area's row), a candidate for an Opening of the line, and a candidate for an Opening of
 * the office (candidacy rows with the Opening's unit and no relationship).
 */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const group = await saveUnit(t.ctx, { name: 'Grupo', parentId: null, typeCode: 'company', validFrom: day('2020-01-01') });
  const plant = await saveUnit(t.ctx, { name: 'Fábrica de Manaus', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
  const line = await saveUnit(t.ctx, { name: 'Linha 1', parentId: plant.id, typeCode: 'department', validFrom: day('2020-01-01') });
  const office = await saveUnit(t.ctx, { name: 'Escritório', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
  t.people.setUnitParent(plant.id, group.id);
  t.people.setUnitParent(line.id, plant.id);
  t.people.setUnitParent(office.id, group.id);
  const employee = t.people.addRelationship({ name: 'Rafael Monteiro', legalEntityId: legalEntityId!, start: START, unitIds: [line.id] });
  const candidatePersonId = newId();
  const insert = (values: { personId: Id; relationshipId?: Id | null; unitId?: Id | null; via: string; name: string }) =>
    t.db.insert(accessSampleReach).values({ id: newId(), organizationId: t.organization.id, legalEntityId: legalEntityId!, relationshipId: null, unitId: null, ...values });
  await insert({ personId: employee.personId, relationshipId: employee.relationshipId, via: PEOPLE_REACH_VIA, name: 'employee' });
  await insert({ personId: candidatePersonId, unitId: line.id, via: CANDIDACY, name: 'line candidate' });
  await insert({ personId: newId(), unitId: office.id, via: CANDIDACY, name: 'office candidate' });
  let users = 0;
  const userWith: World['userWith'] = async (grant) => {
    users += 1;
    const user = await t.asUser({ id: `viewer-${users}` }, { permissions: 'all' });
    await grantFor(t, user, { capabilities: [...grant.capabilities], legalEntityIds: grant.legalEntityIds ?? null, unitIds: grant.unitIds ?? null });
    return user;
  };
  return { t, legalEntityId: legalEntityId!, plant: plant.id, line: line.id, office: office.id, employee, candidatePersonId, userWith };
}

describe('reach sources', () => {
  it('a unit Grant under a capability that travels through candidacies reaches the unit\'s candidates and none of its employees', async () => {
    const { plant, userWith } = await world();
    const recruiter = await userWith({ capabilities: [CANDIDATES_VIEW], unitIds: [plant] });
    expect(await reached(recruiter.ctx, { capability: CANDIDATES_VIEW })).toEqual(['line candidate']);
    expect(await counted(recruiter.ctx, { capability: CANDIDATES_VIEW })).toBe(1);
  });

  it('the same Grant under a capability that declares nothing reaches the employee and no candidate', async () => {
    const { plant, userWith } = await world();
    const generalist = await userWith({ capabilities: [PLAIN_VIEW, 'huvela.people.view'], unitIds: [plant] });
    expect(await reached(generalist.ctx, { capability: PLAIN_VIEW })).toEqual(['employee']);
    expect(await reached(generalist.ctx, { capability: 'huvela.people.view' as PermissionCode })).toEqual(['employee']);
  });

  it('a capability that lists both sources reaches both, without widening the others', async () => {
    const { plant, userWith } = await world();
    const viewer = await userWith({ capabilities: [TALENT_VIEW, CANDIDATES_VIEW, PLAIN_VIEW], unitIds: [plant] });
    expect(await reached(viewer.ctx, { capability: TALENT_VIEW })).toEqual(['employee', 'line candidate']);
    expect(await reached(viewer.ctx, { capability: CANDIDATES_VIEW })).toEqual(['line candidate']);
    expect(await reached(viewer.ctx, { capability: PLAIN_VIEW })).toEqual(['employee']);
  });

  it('an Organization-wide or Legal Entity Grant reaches every row of the sources its capability travels through', async () => {
    const { legalEntityId, userWith } = await world();
    const wide = await userWith({ capabilities: [CANDIDATES_VIEW, PLAIN_VIEW] });
    expect(await reached(wide.ctx, { capability: CANDIDATES_VIEW })).toEqual(['line candidate', 'office candidate']);
    expect(await reached(wide.ctx, { capability: PLAIN_VIEW })).toEqual(['employee']);
    const entity = await userWith({ capabilities: [CANDIDATES_VIEW], legalEntityIds: [legalEntityId] });
    expect(await reached(entity.ctx, { capability: CANDIDATES_VIEW })).toEqual(['line candidate', 'office candidate']);
  });

  it('a read that names no source is not filtered by source: an area\'s own table is about its own records', async () => {
    const { userWith } = await world();
    const wide = await userWith({ capabilities: [PLAIN_VIEW] });
    expect(await reached(wide.ctx, { capability: PLAIN_VIEW, withSource: false })).toEqual(['employee', 'line candidate', 'office candidate']);
  });

  it('the self rule reaches one\'s own row only through a source the capability travels through', async () => {
    const { t, employee } = await world();
    const self = await t.asUser({ id: 'employee' }, { permissions: 'all' });
    await linkFor(t, self, employee.personId);
    expect(await reached(self.ctx, { capability: PLAIN_VIEW })).toEqual(['employee']);
    expect(await reached(self.ctx, { capability: CANDIDATES_VIEW })).toEqual([]);
  });
});

describe('the unit predicate', () => {
  it('matches a row\'s own unit and every unit above it, as well as the relationship\'s placement', async () => {
    const { line, office, userWith } = await world();
    expect(await reached((await userWith({ capabilities: [TALENT_VIEW], unitIds: [line] })).ctx, { capability: TALENT_VIEW })).toEqual(['employee', 'line candidate']);
    expect(await reached((await userWith({ capabilities: [TALENT_VIEW], unitIds: [office] })).ctx, { capability: TALENT_VIEW })).toEqual(['office candidate']);
  });

  it('without the row\'s unit column, reaches through placement only, as before', async () => {
    const { plant, userWith } = await world();
    const viewer = await userWith({ capabilities: [TALENT_VIEW], unitIds: [plant] });
    expect(await reached(viewer.ctx, { capability: TALENT_VIEW, withUnit: false })).toEqual(['employee']);
  });
});

describe('a write about a reach row', () => {
  it('is authorised only through a source the capability travels through, and through the row\'s own unit', async () => {
    const { legalEntityId, plant, line, office, employee, candidatePersonId, userWith } = await world();
    const recruiter = await userWith({ capabilities: [CANDIDATES_VIEW, PLAIN_VIEW], unitIds: [plant] });
    const candidacy = { personId: candidatePersonId, legalEntityId, unitId: line, via: CANDIDACY };
    expect(await mayWrite(recruiter.ctx, { capability: CANDIDATES_VIEW, ...candidacy })).toBe('allowed');
    expect(await mayWrite(recruiter.ctx, { capability: PLAIN_VIEW, ...candidacy })).toBe('access.outside_population');
    expect(await mayWrite(recruiter.ctx, { capability: CANDIDATES_VIEW, ...candidacy, unitId: office })).toBe('access.outside_population');
    const employment = { personId: employee.personId, relationshipId: employee.relationshipId, legalEntityId };
    expect(await mayWrite(recruiter.ctx, { capability: CANDIDATES_VIEW, ...employment, unitId: null, via: PEOPLE_REACH_VIA })).toBe('access.outside_population');
    expect(await mayWrite(recruiter.ctx, { capability: PLAIN_VIEW, ...employment, unitId: null, via: PEOPLE_REACH_VIA })).toBe('allowed');
    expect(await mayWrite(recruiter.ctx, { capability: PLAIN_VIEW, ...employment })).toBe('allowed');
  });
});

describe('registerCapability with travelsVia', () => {
  it('keeps the sources sorted, refuses an empty list, a malformed code and other sources for a registered code', () => {
    expect(capabilityRegistrations().find(item => item.code === TALENT_VIEW)?.travelsVia).toEqual([PEOPLE_REACH_VIA, CANDIDACY]);
    expect(capabilityRegistrations().find(item => item.code === PLAIN_VIEW)).not.toHaveProperty('travelsVia');
    expect(() => registerCapability('huvela.sample_other.view', { owner: 'sample', self: 'none', manager: 'none', travelsVia: [] })).toThrow(/at least one/);
    expect(() => registerCapability('huvela.sample_other.view', { owner: 'sample', self: 'none', manager: 'none', travelsVia: ['Recruiting Candidacy'] })).toThrow(/<module folder>/);
    expect(() => registerCapability(CANDIDATES_VIEW, { owner: 'sample', self: 'read', manager: 'read', travelsVia: [PEOPLE_REACH_VIA] })).toThrow(/other reach sources/);
    expect(() => registerCapability(CANDIDATES_VIEW, { owner: 'sample', self: 'read', manager: 'read', travelsVia: [CANDIDACY, CANDIDACY] })).not.toThrow();
    expect(() => registerCapability(PLAIN_VIEW, { owner: 'sample', self: 'read', manager: 'read', travelsVia: [PEOPLE_REACH_VIA] })).not.toThrow();
  });
});

describe('the people area\'s Person reach', () => {
  it('lists no candidate among the people: a foreign source\'s row reaches only capabilities that travel through it', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Juliana Andrade Ribeiro' } });
    undo.push(registerPersonReach({
      id: 'sample.candidacy',
      via: CANDIDACY,
      source: () => sql`select ${person.id}::uuid as person_id, null::uuid as relationship_id, ${legalEntityId!}::uuid as legal_entity_id, null::uuid as unit_id`,
    }));
    try {
      const generalist = await t.asUser({ id: 'generalist' }, { permissions: 'all' });
      await grantFor(t, generalist, { capabilities: ['huvela.people.view'], legalEntityIds: [legalEntityId!] });
      expect((await listPeople(generalist.ctx, {})).total).toBe(0);
      expect((await listPeople(t.ctx, {})).items.map(row => row.id)).toEqual([person.id]);
    }
    finally {
      undo.pop()!();
    }
  });
});
