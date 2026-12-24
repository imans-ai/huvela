/**
 * The fake people port answers the operations the `people` area adds to the declaration: manager
 * resolution with its source and substantive holder, the two population predicate builders, the
 * work setting with `unknown`, and the merge re-pointing registry. Pure: no database, no context.
 */
import type { SQL } from 'drizzle-orm';
import { PgDialect, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { type Id, newId } from '../../server/kernel/ids';
import { type MergeRepoint, mergeRepoints, registerMergeRepoint } from '../../server/kernel/people-port';
import type { OperationContext } from '../../server/kernel/http';
import { LocalDate } from '../../server/kernel/time';
import { fakePeople } from './people';

const ctx = {} as OperationContext;
const on = LocalDate.parse('2026-11-14');
const legalEntityId = newId();
const subjects = pgTable('subjects', { relationshipId: uuid('relationship_id') });
const dialect = new PgDialect();

/** The ids a predicate admits: the parameters of `relationship_id in (...)`, or none for `false`. */
function admitted(condition: SQL): Id[] {
  const query = dialect.sqlToQuery(condition);
  if (query.sql === 'false') return [];
  return query.params as Id[];
}

function team() {
  const people = fakePeople();
  const head = people.addRelationship({ name: 'Ana Head', legalEntityId, start: LocalDate.parse('2020-01-01') });
  const lead = people.addRelationship({ name: 'Bruno Lead', legalEntityId, start: LocalDate.parse('2021-01-01'), managerId: head.relationshipId });
  const member = people.addRelationship({ name: 'Carla Member', legalEntityId, start: LocalDate.parse('2022-01-01'), managerId: lead.relationshipId });
  return { people, head, lead, member };
}

describe('the fake people port: managers', () => {
  it('returns an explicit manager as its own substantive holder', async () => {
    const { people, lead, member } = team();
    expect(await people.managerOf(ctx, { relationshipId: member.relationshipId, on })).toEqual({
      relationshipId: lead.relationshipId, source: 'explicit', substantiveRelationshipId: lead.relationshipId,
    });
  });

  it('returns an Acting Manager with the manager it stands in for', async () => {
    const { people, lead, member } = team();
    const deputy = people.addRelationship({ name: 'Davi Deputy', legalEntityId, start: LocalDate.parse('2023-01-01') });
    people.setActing(lead.relationshipId, deputy.relationshipId);
    expect(await people.managerOf(ctx, { relationshipId: member.relationshipId, on })).toEqual({
      relationshipId: deputy.relationshipId, source: 'acting', substantiveRelationshipId: lead.relationshipId,
    });
    people.setActing(lead.relationshipId, null);
    expect((await people.managerOf(ctx, { relationshipId: member.relationshipId, on })).source).toBe('explicit');
  });

  it('walks up levels and answers none at the top', async () => {
    const { people, head, member } = team();
    expect((await people.managerOf(ctx, { relationshipId: member.relationshipId, on, level: 2 })).relationshipId).toBe(head.relationshipId);
    expect(await people.managerOf(ctx, { relationshipId: head.relationshipId, on })).toEqual({ relationshipId: null, source: 'none', substantiveRelationshipId: null });
  });
});

describe('the fake people port: population predicates', () => {
  it('builds the reporting line of several relationships, at every level unless a depth is given', async () => {
    const { people, head, lead, member } = team();
    const other = people.addRelationship({ name: 'Eva Other', legalEntityId, start: LocalDate.parse('2022-01-01') });
    const theirs = people.addRelationship({ name: 'Fábio Theirs', legalEntityId, start: LocalDate.parse('2022-01-01'), managerId: other.relationshipId });
    const all = await people.reportingLineWhere(ctx, { managerRelationshipIds: [head.relationshipId, other.relationshipId], on, column: subjects.relationshipId });
    expect(admitted(all).sort()).toEqual([lead.relationshipId, member.relationshipId, theirs.relationshipId].sort());
    const direct = await people.reportingLineWhere(ctx, { managerRelationshipIds: [head.relationshipId], on, depth: 1, column: subjects.relationshipId });
    expect(admitted(direct)).toEqual([lead.relationshipId]);
  });

  it('admits nobody for a manager with no reports, and leaves out relationships not in force', async () => {
    const { people, member } = team();
    people.addRelationship({ name: 'Gil Ended', legalEntityId, start: LocalDate.parse('2020-01-01'), end: LocalDate.parse('2025-12-31'), managerId: member.relationshipId });
    expect(admitted(await people.reportingLineWhere(ctx, { managerRelationshipIds: [member.relationshipId], on, column: subjects.relationshipId }))).toEqual([]);
  });

  it('builds "in units" with the units below them', async () => {
    const people = fakePeople();
    const [plant, production, sales] = [newId(), newId(), newId()];
    people.setUnitParent(production, plant);
    const operator = people.addRelationship({ name: 'Hugo Operator', legalEntityId, start: LocalDate.parse('2024-01-01'), unitIds: [production] });
    people.addRelationship({ name: 'Iris Seller', legalEntityId, start: LocalDate.parse('2024-01-01'), unitIds: [sales] });
    expect(admitted(await people.inUnitsWhere(ctx, { unitIds: [plant], on, column: subjects.relationshipId }))).toEqual([operator.relationshipId]);
    expect(admitted(await people.inUnitsWhere(ctx, { unitIds: [newId()], on, column: subjects.relationshipId }))).toEqual([]);
  });
});

describe('the fake people port: work setting', () => {
  it('answers the Establishment, Work Location and arrangement, unknown before the cutover, and null when not in force', async () => {
    const people = fakePeople();
    const establishmentId = newId();
    const imported = people.addRelationship({
      name: 'Joana Imported', legalEntityId, start: LocalDate.parse('2015-03-02'), establishmentId, arrangement: 'hybrid', workSettingFrom: LocalDate.parse('2026-01-01'),
    });
    expect(await people.workSetting(ctx, { relationshipId: imported.relationshipId, on })).toEqual({ establishmentId, workLocationId: null, arrangement: 'hybrid' });
    expect(await people.workSetting(ctx, { relationshipId: imported.relationshipId, on: LocalDate.parse('2025-06-01') })).toBe('unknown');
    expect(await people.workSetting(ctx, { relationshipId: imported.relationshipId, on: LocalDate.parse('2010-01-01') })).toBeNull();
  });
});

describe('the fake people port: Relationship Predicates', () => {
  it('answers the facts and the condition with the same evaluator the kernel offers', async () => {
    const people = fakePeople();
    const root = newId();
    const plant = newId();
    const establishmentId = newId();
    people.setUnitParent(plant, root);
    const head = people.addRelationship({ name: 'Ana Head', legalEntityId, start: LocalDate.parse('2020-01-01'), unitIds: [root], establishmentId });
    const operator = people.addRelationship({
      name: 'Bruno Operator', legalEntityId, start: LocalDate.parse('2026-10-01'), unitIds: [plant], establishmentId, managerId: head.relationshipId, kind: 'intern',
    });
    people.setUnitHead(root, head.relationshipId);
    const facts = await people.relationshipFacts(ctx, { on, relationshipIds: [head.relationshipId, operator.relationshipId, newId()] });
    expect(facts.find(item => item.relationshipId === operator.relationshipId)).toMatchObject({
      kind: 'intern', unitLine: [plant, root], managesPeople: false, workerCategory: 'unknown', establishmentId,
    });
    const where = async (predicates: Parameters<typeof people.relationshipWhere>[1]['predicates']) => admitted(await people.relationshipWhere(ctx, {
      predicates, on, column: subjects.relationshipId,
    }));
    expect(await where([{ kind: 'unit', values: [root], descendants: true }])).toEqual([head.relationshipId, operator.relationshipId].sort());
    expect(await where([{ kind: 'unit', values: [root], descendants: false }])).toEqual([head.relationshipId]);
    expect(await where([{ kind: 'manages_people' }])).toEqual([head.relationshipId]);
    expect(await where([{ kind: 'tenure', values: ['under_3_months'] }, { kind: 'relationship_kind', values: ['intern'] }])).toEqual([operator.relationshipId]);
    expect(await where([{ kind: 'worker_category', values: ['clt'] }])).toEqual([]);
  });
});

describe('merge re-pointing', () => {
  it('lists every registration once, refuses a second one for a module, and unregisters', () => {
    const tasks: MergeRepoint = { module: 'test-tasks', repoint: async () => {} };
    const unregister = registerMergeRepoint(tasks);
    expect(registerMergeRepoint(tasks)).toBeTypeOf('function');
    expect(mergeRepoints().filter(item => item.module === 'test-tasks')).toEqual([tasks]);
    expect(() => registerMergeRepoint({ module: 'test-tasks', repoint: async () => {} })).toThrow(/test-tasks/);
    unregister();
    expect(mergeRepoints().some(item => item.module === 'test-tasks')).toBe(false);
  });
});
