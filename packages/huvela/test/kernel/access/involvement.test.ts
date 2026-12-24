/**
 * The Involvement Rule (ADR 0174) through the access module's entry point: its roles, dates, refusals
 * at boot and access log; classes released on the self and reporting-line rules, no self read of
 * `performance`, `talent` and `compensation_planning` through a Grant, and `scopesOf` for records
 * that are not about a Person. The shared matrix runs the `involvement` case kind against the
 * sample's route.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PermissionCode } from '@imans/app-kit';
import { idColumn, tenantTable } from '../../../server/db/schema/columns';
import { saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { capabilityRegistrations, involvementRegistrations, registerCapability, registerInvolvementRule, scopesOf } from '../../../server/kernel/access';
import { accessLog } from '../../../server/kernel/audit/schema';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import {
  type TestContext, createFixtureTables, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities, testSubjectKind,
} from '../../support';
import {
  HR_VIEW, OWN_VIEW, PARTICIPANTS_RULE, PARTICIPANT_VIEW, accessSampleReview, accessSampleReviewMember, addMember, countReviews, createReview, getReviewRoute,
  listReviews, registerSample,
} from './involvement-sample';

/** A record that is not about a Person: a requisition of a Legal Entity and a unit. */
const accessSampleRequisition = tenantTable('access_sample_requisition', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unitId: idColumn('unit_id'),
});

let unregister: () => void = () => {};

registerDefaults('org', orgDefaults);

beforeAll(async () => {
  await createFixtureTables({ accessSampleReview, accessSampleReviewMember, accessSampleRequisition });
  unregister = registerSample();
});

afterAll(() => unregister());

const day = (text: string) => LocalDate.parse(text);
const START = day('2024-01-02');

/**
 * Maria manages João; Ana and Bia work beside them. João has a review with a field of every class
 * the sample holds. The arranging user holds a Grant over everyone.
 */
async function organization(options: { clock?: ReturnType<typeof manualClock> } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
  const [paulista, lisboa] = await testLegalEntities(t, 2);
  const legalEntityId = paulista!;
  const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start: START });
  const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start: START, managerId: maria.relationshipId });
  const ana = t.people.addRelationship({ name: 'Ana Prado', legalEntityId, start: START });
  const bia = t.people.addRelationship({ name: 'Bia Rocha', legalEntityId, start: START });
  const review = await createReview(t.ctx, {
    personId: joao.personId,
    relationshipId: joao.relationshipId,
    legalEntityId,
    title: 'Revisão 2026',
    rating: 'exceeds',
    growth: 'Liderar o turno da noite',
    potential: 'high',
    proposal: '7%',
  });
  const userOf = async (id: string, personId: Id) => {
    const user = await t.asUser({ id }, { permissions: 'all' });
    await linkFor(t, user, personId);
    return user;
  };
  return { t, legalEntityId, otherLegalEntityId: lisboa!, maria, joao, ana, bia, review, userOf };
}

const member = (t: TestContext, reviewId: Id, personId: Id, role: string, from: string, until: string | null = null) =>
  addMember(t.ctx, { reviewId, personId, role, from: day(from), until: until === null ? null : day(until) });

const reviews = async (user: TestContext, capability: PermissionCode = PARTICIPANT_VIEW) => listReviews(user.ctx, { capability });

describe('the Involvement Rule', () => {
  it('a member reaches the subject with the role\'s classes only, and says the rule and role', async () => {
    const { t, ana, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'observer', '2026-01-01');
    const user = await userOf('ana', ana.personId);
    const [row] = await reviews(user);
    expect(row).toMatchObject({ id: review.id, title: 'Revisão 2026', accessInvolvement: { rule: PARTICIPANTS_RULE, role: 'observer' } });
    expect(row!.accessHidden).toEqual(['rating', 'growth', 'potential', 'proposal']);
  });

  it('a member in two roles reads under the one that keeps the most, never the two added up', async () => {
    const { t, ana, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'observer', '2026-01-01');
    await member(t, review.id, ana.personId, 'reviewer', '2026-01-01');
    const user = await userOf('ana', ana.personId);
    const [row] = await reviews(user);
    expect(row).toMatchObject({ rating: 'exceeds', accessInvolvement: { role: 'reviewer' } });
    expect(row!.accessHidden).toEqual(['growth', 'potential', 'proposal']);
  });

  it('reaches from the membership\'s first day to the day before its end', async () => {
    const clock = manualClock(Instant.parse('2026-03-01T12:00:00.000Z'));
    const { t, ana, review, userOf } = await organization({ clock });
    await member(t, review.id, ana.personId, 'reviewer', '2026-03-02', '2026-03-04');
    const user = await userOf('ana', ana.personId);
    expect(await reviews(user)).toEqual([]);
    clock.set(Instant.parse('2026-03-02T00:00:00.000Z'));
    expect((await reviews(user)).map(row => row.id)).toEqual([review.id]);
    clock.set(Instant.parse('2026-03-03T23:59:59.000Z'));
    expect((await reviews(user)).map(row => row.id)).toEqual([review.id]);
    clock.set(Instant.parse('2026-03-04T00:00:00.000Z'));
    expect(await reviews(user)).toEqual([]);
  });

  it('a non-member, an unlinked user and a member under another capability reach nothing', async () => {
    const { t, ana, bia, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'calibrator', '2026-01-01');
    expect(await reviews(await userOf('bia', bia.personId))).toEqual([]);
    expect(await reviews(await t.asUser({ id: 'unlinked' }, { permissions: 'all' }))).toEqual([]);
    expect(await reviews(await userOf('ana', ana.personId), HR_VIEW)).toEqual([]);
  });

  it('is left out of an export, and counted by population when the count names the subject kind', async () => {
    const { t, ana, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'observer', '2026-01-01');
    const user = await userOf('ana', ana.personId);
    expect(await listReviews(user.ctx, { capability: PARTICIPANT_VIEW, purpose: 'export' })).toEqual([]);
    expect(await countReviews(user.ctx, { capability: PARTICIPANT_VIEW })).toBe(1);
  });

  it('names the rule in the access log', async () => {
    const { t, ana, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'calibrator', '2026-01-01');
    const user = await userOf('ana', ana.personId);
    const [row] = await reviews(user);
    expect(row).toMatchObject({ potential: 'high' });
    const logged = await t.db.select({ rule: accessLog.rule, grantId: accessLog.grantId, dataClass: accessLog.dataClass, subjectIds: accessLog.subjectIds })
      .from(accessLog)
      .where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'ana')));
    expect(logged).toEqual([{ rule: PARTICIPANTS_RULE, grantId: null, dataClass: 'talent', subjectIds: [review.id] }]);
  });

  it('is registered once, under its owner\'s id, for the boot test', () => {
    expect(involvementRegistrations().find(item => item.id === PARTICIPANTS_RULE)).toEqual({
      id: PARTICIPANTS_RULE,
      owner: 'sample',
      subjectKind: String(testSubjectKind),
      roles: { calibrator: ['directory', 'performance', 'talent'], observer: ['directory'], reviewer: ['directory', 'performance'] },
      capabilities: [PARTICIPANT_VIEW],
    });
  });
});

describe('registerInvolvementRule refuses at boot', () => {
  const rule = (overrides: Partial<Parameters<typeof registerInvolvementRule>[0]>) => () => registerInvolvementRule({
    id: 'sample.other_rule',
    subjectKind: 'test_subject',
    roles: { member: ['directory'] },
    capabilities: [PARTICIPANT_VIEW],
    members: () => { throw new Error('never evaluated at registration'); },
    ...overrides,
  });

  it('a code the area does not own, or did not register', () => {
    const other = registerCapability('huvela.elsewhere.view', { owner: 'elsewhere', self: 'none', manager: 'none' });
    try {
      expect(rule({ capabilities: ['huvela.elsewhere.view'] })).toThrow(/owned by elsewhere/);
    }
    finally {
      other();
    }
    expect(rule({ capabilities: ['huvela.sample_review.unregistered'] })).toThrow(/registerCapability before/);
    expect(rule({ capabilities: ['huvela.self.use'] })).toThrow(/belongs to access/);
    expect(rule({ capabilities: ['huvela.team.use'] })).toThrow(/belongs to access/);
    expect(rule({ capabilities: ['huvela.talent.read'] })).toThrow(/only through a Grant/);
    expect(rule({ capabilities: [] })).toThrow(/at least one capability/);
  });

  it('an id outside the grammar, a role or class that is not one, and another rule under a registered id', () => {
    expect(rule({ id: 'review_participants' })).toThrow(/<module folder>/);
    expect(rule({ id: 'access.participants' })).toThrow(/built in/);
    expect(rule({ subjectKind: 'Test Subject' })).toThrow(/snake_case/);
    expect(rule({ roles: {} })).toThrow(/at least one role/);
    expect(rule({ roles: { 'Hiring Manager': ['directory'] } })).toThrow(/snake_case/);
    expect(rule({ roles: { member: ['secrets' as never] } })).toThrow(/not a Data Class/);
    expect(rule({ id: PARTICIPANTS_RULE, roles: { member: ['directory'] } })).toThrow(/already registered/);
    expect(registerInvolvementRule({
      id: PARTICIPANTS_RULE,
      subjectKind: testSubjectKind,
      roles: { reviewer: ['performance', 'directory'], observer: ['directory'], calibrator: ['talent', 'performance', 'directory'] },
      capabilities: [PARTICIPANT_VIEW],
      members: () => { throw new Error('the first registration stays'); },
    })).toBeTypeOf('function');
  });
});

describe('classes released on the derived rules', () => {
  it('the person reads their own released performance field; the manager the released development field only', async () => {
    const { joao, maria, userOf } = await organization();
    const [own] = await reviews(await userOf('joao', joao.personId), OWN_VIEW);
    expect(own).toMatchObject({ title: 'Revisão 2026', rating: 'exceeds' });
    expect(own!.accessHidden).toEqual(['growth', 'potential', 'proposal']);
    const [report] = await reviews(await userOf('maria', maria.personId), OWN_VIEW);
    expect(report).toMatchObject({ title: 'Revisão 2026', growth: 'Liderar o turno da noite' });
    expect(report!.accessHidden).toEqual(['rating', 'potential', 'proposal']);
  });

  it('are registered with the capability, and refused for talent, other classes and a rule that does not reach', () => {
    expect(capabilityRegistrations().find(item => item.code === OWN_VIEW)?.release).toEqual({ self: ['performance'], manager: ['development'] });
    expect(capabilityRegistrations().find(item => item.code === PARTICIPANT_VIEW)).not.toHaveProperty('release');
    expect(() => registerCapability('huvela.sample_review.talent', { owner: 'sample', self: 'read', manager: 'read', release: { self: ['talent' as never] } })).toThrow(/cannot be released/);
    expect(() => registerCapability('huvela.sample_review.pay', { owner: 'sample', self: 'read', manager: 'read', release: { manager: ['compensation' as never] } })).toThrow(/cannot be released/);
    expect(() => registerCapability('huvela.sample_review.none', { owner: 'sample', self: 'none', manager: 'read', release: { self: ['performance'] } })).toThrow(/does not reach/);
    expect(() => registerCapability(OWN_VIEW, { owner: 'sample', self: 'read', manager: 'read', release: { self: ['performance'] } })).toThrow(/other derived rules/);
    expect(registerCapability(OWN_VIEW, { owner: 'sample', self: 'read', manager: 'read', release: { manager: ['development'], self: ['performance', 'performance'] } })).toBeTypeOf('function');
  });

  it('without a release, the self rule reads no performance field', async () => {
    const { joao, userOf } = await organization();
    const [own] = await reviews(await userOf('joao', joao.personId), 'huvela.sample_review.plain');
    expect(own!.accessHidden).toEqual(['rating', 'growth', 'potential', 'proposal']);
  });
});

describe('no self read through a Grant', () => {
  it('a Grant holder reads others\' performance, talent and planning fields, never their own', async () => {
    const { t, joao, ana, legalEntityId, userOf } = await organization();
    const anaReview = await createReview(t.ctx, {
      personId: ana.personId, relationshipId: ana.relationshipId, legalEntityId, title: 'Revisão de Ana', rating: 'meets', potential: 'medium', proposal: '3%',
    });
    const hr = await userOf('ana', ana.personId);
    await grantFor(t, hr, { capabilities: [HR_VIEW] });
    const rows = await reviews(hr, HR_VIEW);
    const other = rows.find(row => row.personId === joao.personId)!;
    expect(other).toMatchObject({ rating: 'exceeds', potential: 'high', proposal: '7%' });
    expect(other.accessHidden).toEqual([]);
    const own = rows.find(row => row.id === anaReview.id)!;
    expect(own).toMatchObject({ title: 'Revisão de Ana' });
    expect(own.accessHidden).toEqual(['rating', 'potential', 'proposal']);
  });

  it('nor through an Involvement Rule: one\'s own review is read under the self rule only', async () => {
    const { t, joao, review, userOf } = await organization();
    await member(t, review.id, joao.personId, 'calibrator', '2026-01-01');
    const [row] = await reviews(await userOf('joao', joao.personId));
    expect(row!.accessHidden).toEqual(['rating', 'growth', 'potential', 'proposal']);
  });
});

const requisitions = defineQuery('access-scopes-test.requisitions', async (ctx, _input: Record<string, never>) => {
  const scopes = await scopesOf(ctx, { capability: PARTICIPANT_VIEW });
  const rows = await ctx.tx.select({ id: accessSampleRequisition.id }).from(accessSampleRequisition)
    .where(and(eq(accessSampleRequisition.organizationId, ctx.organization.id), scopes.where({ legalEntity: accessSampleRequisition.legalEntityId, unit: accessSampleRequisition.unitId })));
  return { scopes: scopes.scopes, ids: rows.map(row => row.id).sort() };
});

describe('scopesOf', () => {
  it('returns the Legal Entities and unit subtrees of the actor\'s current Grants for one capability, and filters records by them', async () => {
    const { t, legalEntityId, otherLegalEntityId } = await organization();
    await ensureDefaults(t.ctx);
    const group = await saveUnit(t.ctx, { name: 'Grupo', parentId: null, typeCode: 'company', validFrom: day('2020-01-01') });
    const production = await saveUnit(t.ctx, { name: 'Produção', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
    const line = await saveUnit(t.ctx, { name: 'Linha 1', parentId: production.id, typeCode: 'department', validFrom: day('2020-01-01') });
    const sales = await saveUnit(t.ctx, { name: 'Vendas', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
    const insert = async (values: { legalEntityId: Id; unitId: Id | null }) => {
      const [row] = await t.db.insert(accessSampleRequisition).values({ id: newId(), organizationId: t.organization.id, ...values }).returning({ id: accessSampleRequisition.id });
      return row!.id;
    };
    const inLine = await insert({ legalEntityId, unitId: line.id });
    await insert({ legalEntityId, unitId: sales.id });
    const otherEntity = await insert({ legalEntityId: otherLegalEntityId, unitId: null });
    await insert({ legalEntityId, unitId: null });

    const viewer = await t.asUser({ id: 'recruiter' }, { permissions: 'all' });
    expect(await requisitions(viewer.ctx, {})).toEqual({ scopes: [], ids: [] });
    const byUnit = await grantFor(t, viewer, { capabilities: [PARTICIPANT_VIEW], legalEntityIds: [legalEntityId], unitIds: [production.id] });
    const byEntity = await grantFor(t, viewer, { capabilities: [PARTICIPANT_VIEW], legalEntityIds: [otherLegalEntityId], unitIds: null });
    await grantFor(t, viewer, { capabilities: [HR_VIEW] });
    await grantFor(t, viewer, { capabilities: [PARTICIPANT_VIEW], from: day('2027-01-04') });
    const found = await requisitions(viewer.ctx, {});
    expect(found.scopes).toEqual(expect.arrayContaining([
      { grantId: byUnit.id, legalEntityIds: [legalEntityId], unitIds: [line.id, production.id].sort() },
      { grantId: byEntity.id, legalEntityIds: [otherLegalEntityId], unitIds: null },
    ]));
    expect(found.scopes).toHaveLength(2);
    expect(found.ids).toEqual([inLine, otherEntity].sort());
  });

  it('gives nothing for reach through a derived rule', async () => {
    const { t, ana, maria, review, userOf } = await organization();
    await member(t, review.id, ana.personId, 'reviewer', '2026-01-01');
    expect(await requisitions((await userOf('ana', ana.personId)).ctx, {})).toEqual({ scopes: [], ids: [] });
    expect(await requisitions((await userOf('maria', maria.personId)).ctx, {})).toEqual({ scopes: [], ids: [] });
  });

  it('refuses a session without the capability', async () => {
    const t = await createTestContext({ permissions: [] });
    await expect(requisitions(t.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describeAccessCases({
  name: 'sample review read under an Involvement Rule',
  route: getReviewRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Matrix Review', legalEntityId: legalEntityId!, start: START });
    const review = await createReview(t.ctx, { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: legalEntityId!, title: 'Revisão' });
    return { params: { id: review.id } };
  },
  involvement: {
    arrange: async (t, subject) => {
      const review = await createReview(t.ctx, { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId, title: 'Revisão' });
      await addMember(t.ctx, { reviewId: review.id, personId: subject.member.personId, role: 'observer', from: subject.member.from, until: subject.member.until });
      return { request: { params: { id: review.id } }, markers: [review.id] };
    },
  },
});
