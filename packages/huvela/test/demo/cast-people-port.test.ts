/**
 * The development adapter of the people port answers every operation from the demo story's cast,
 * on the story's dates, and nothing outside a demo Organization.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { castPeoplePort as port } from '../../server/demo/cast-people-port';
import { bindStory } from '../../server/demo/domain/story';
import { loadDemo } from '../../server/demo/runner';
import { story } from '../../server/demo/story';
import { type OperationContext, defineQuery } from '../../server/kernel/http';
import type { Id } from '../../server/kernel/ids';
import { relationshipMatches } from '../../server/kernel/people-port';
import { LocalDate } from '../../server/kernel/time';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { seedingDemoMarker } from '../../server/kernel/seeding/schema';
import { type TestContext, createTestContext } from '../support';

/** Runs `body` inside a query, as a kernel module asks the port. */
const asking = defineQuery('fixture.askPeople', async (ctx, body: (ctx: OperationContext) => Promise<unknown>) => body(ctx));

let t: TestContext;
let s: ReturnType<typeof bindStory>;
const today = LocalDate.parse('2026-11-14');
const rel = (slug: string) => s.id(`relationship:${slug}`);
const ask = <T>(body: (ctx: OperationContext) => Promise<T>) => asking(t.ctx, body) as Promise<T>;

beforeAll(async () => {
  t = await createTestContext();
  await loadDemo(t.ctx, { seeds: [] });
  s = bindStory(story, { organizationId: t.organization.id, anchor: today });
});

describe('the cast adapter of the people port', () => {
  it('gives the facts of a relationship, and a person\'s two simultaneous relationships', async () => {
    const [employee, officer] = story.cases.twoRelationships.map(key => s.relationship(key));
    expect(await ask(ctx => port.employment(ctx, { relationshipId: officer!.id }))).toEqual({
      relationshipId: officer!.id, personId: employee!.personId, legalEntityId: s.legalEntity('legal-entity:taruvel-logistica').id, start: officer!.start, end: null,
    });
    const both = await ask(ctx => port.relationshipsOf(ctx, { personId: employee!.personId, on: today }));
    expect(both.map(item => item.relationshipId).sort()).toEqual([employee!.id, officer!.id].sort());
    expect(await ask(ctx => port.employment(ctx, { relationshipId: s.id('relationship:nobody') }))).toBeNull();
  });

  it('follows the story\'s dates: a pre-hire, a terminated worker, a rehire', async () => {
    const preHire = s.relationship(story.cases.preHire);
    expect(await ask(ctx => port.relationshipsOf(ctx, { personId: preHire.personId, on: today }))).toEqual([]);
    expect(await ask(ctx => port.relationshipsOf(ctx, { personId: preHire.personId, on: preHire.start }))).toHaveLength(1);
    const terminated = s.relationship(story.cases.terminated);
    expect(await ask(ctx => port.workSetting(ctx, { relationshipId: terminated.id, on: today }))).toBeNull();
    const [first, second] = story.cases.rehire.map(key => s.relationship(key));
    const now = await ask(ctx => port.relationshipsOf(ctx, { personId: first!.personId, on: today }));
    expect(now.map(item => item.relationshipId)).toEqual([second!.id]);
    expect((await ask(ctx => port.relationshipHistory(ctx, { personId: first!.personId }))).map(item => item.relationshipId)).toEqual([first!.id, second!.id]);
    expect((await ask(ctx => port.relationshipHistory(ctx, { personId: preHire.personId }))).map(item => item.relationshipId)).toEqual([preHire.id]);
  });

  it('knows a draft hire but does not count it as employment', async () => {
    const draft = s.relationship(story.cases.preHireOperator);
    const later = LocalDate.addDays(draft.start, 10);
    expect(await ask(ctx => port.employment(ctx, { relationshipId: draft.id }))).toMatchObject({ relationshipId: draft.id, start: draft.start });
    expect(await ask(ctx => port.relationshipsOf(ctx, { personId: draft.personId, on: later }))).toEqual([]);
    expect(await ask(ctx => port.relationshipHistory(ctx, { personId: draft.personId }))).toEqual([]);
    expect(await ask(ctx => port.workSetting(ctx, { relationshipId: draft.id, on: later }))).toBeNull();
    expect(await ask(ctx => port.managerOf(ctx, { relationshipId: draft.id, on: later }))).toMatchObject({ relationshipId: null });
    const coordinator = s.relationship('relationship:production-coordinator');
    expect(await ask(ctx => port.reports(ctx, { managerRelationshipId: coordinator.id, on: later, depth: 1 }))).not.toContain(draft.id);
    const confirmed = s.relationship(story.cases.recentHireOnTrial);
    expect(await ask(ctx => port.reports(ctx, { managerRelationshipId: coordinator.id, on: today, depth: 1 }))).toContain(confirmed.id);
  });

  it('applies a future transfer from its effective date', async () => {
    const jonas = rel('developer-moving-to-manaus');
    const before = await ask(ctx => port.workSetting(ctx, { relationshipId: jonas, on: today }));
    expect(before).toEqual({ establishmentId: s.id('establishment:sao-paulo'), workLocationId: s.id('work-location:sao-paulo-office'), arrangement: 'on_site' });
    const after = await ask(ctx => port.workSetting(ctx, { relationshipId: jonas, on: LocalDate.addDays(today, 30) }));
    expect(after).toEqual({ establishmentId: s.id('establishment:manaus'), workLocationId: s.id('work-location:manaus-office'), arrangement: 'on_site' });
  });

  it('resolves managers from units: head, level 2, vacancy, acting manager, explicit line, none', async () => {
    const managerOf = (slug: string, level?: number, on = today) => ask(ctx => port.managerOf(ctx, { relationshipId: rel(slug), on, ...(level ? { level } : {}) }));
    const found = (slug: string, source: string) => ({ relationshipId: rel(slug), source, substantiveRelationshipId: rel(slug) });
    const none = { relationshipId: null, source: 'none', substantiveRelationshipId: null };
    expect(await managerOf('operator')).toEqual(found('production-coordinator', 'unit_head'));
    expect(await managerOf('operator', 2)).toEqual(found('plant-manager', 'unit_head'));
    expect(await managerOf('operator', 4)).toEqual(found('ceo', 'unit_head'));
    expect(await managerOf('operator', 5)).toEqual(none);
    expect(await managerOf('quality-analyst')).toEqual(found('plant-manager', 'inherited'));
    // The Acting Manager stands in for the head on leave, who stays the substantive holder.
    expect(await managerOf('maintenance-technician')).toEqual({
      relationshipId: rel('maintenance-technician-acting'), source: 'acting', substantiveRelationshipId: rel('maintenance-coordinator'),
    });
    expect(await managerOf('maintenance-technician', 1, LocalDate.addDays(today, 60))).toEqual(found('maintenance-coordinator', 'unit_head'));
    expect(await managerOf('maintenance-technician-acting')).toEqual(found('plant-manager', 'unit_head'));
    expect(await managerOf('production-coordinator')).toEqual(found('plant-manager', 'unit_head'));
    expect(await managerOf('finance-manager-officer')).toEqual(found('operations-director', 'explicit'));
    expect(await managerOf('external-security')).toEqual(none);
    expect(await managerOf('contractor-developer')).toEqual(none);
    expect(await managerOf('ceo')).toEqual(none);
  });

  it('lists reports by depth, as ids and as a query condition', async () => {
    const direct = await ask(ctx => port.reports(ctx, { managerRelationshipId: rel('plant-manager'), on: today, depth: 1 }));
    expect(direct.sort()).toEqual([rel('production-coordinator'), rel('maintenance-coordinator'), rel('maintenance-technician-acting'),
      rel('quality-analyst'), rel('quality-analyst-2'), rel('plant-assistant')].sort());
    const deep = await ask(ctx => port.reports(ctx, { managerRelationshipId: rel('plant-manager'), on: today, depth: 3 }));
    expect(deep).toEqual(expect.arrayContaining([rel('operator'), rel('apprentice'), rel('maintenance-technician')]));
    expect(deep).not.toContain(rel('external-security'));
    expect(deep).not.toContain(rel('pre-hire-developer'));
  });

  it('builds the population predicates: the reporting line of the actor\'s relationships, and units with descendants', async () => {
    const render = (where: SQL) => new PgDialect().sqlToQuery(where);
    const column = seedingDemoMarker.id;
    const none = await ask(ctx => port.reportingLineWhere(ctx, { managerRelationshipIds: [rel('operator')], on: today, column }));
    expect(render(none).sql).toBe('false');
    const direct = await ask(ctx => port.reports(ctx, { managerRelationshipId: rel('plant-manager'), on: today, depth: 1 }));
    const team = await ask(ctx => port.reportingLineWhere(ctx, { managerRelationshipIds: [rel('plant-manager')], on: today, depth: 1, column }));
    expect(render(team).sql).toMatch(/"id" in \(/);
    expect([...render(team).params].sort()).toEqual([...direct].sort());
    const everyLevel = await ask(ctx => port.reportingLineWhere(ctx, { managerRelationshipIds: [rel('plant-manager'), rel('people-manager')], on: today, column }));
    expect(render(everyLevel).params).toEqual(expect.arrayContaining([rel('operator'), rel('maintenance-technician'), rel('payroll-analyst')]));
    const plant = await ask(ctx => port.inUnitsWhere(ctx, { unitIds: [s.id('unit:manaus-plant')], on: today, column }));
    expect(render(plant).params).toEqual(expect.arrayContaining([rel('plant-manager'), rel('operator'), rel('quality-analyst')]));
    expect(render(plant).params).not.toContain(rel('payroll-analyst'));
  });

  it('gives units and unit heads, vacant ones included', async () => {
    expect(await ask(ctx => port.unitsOf(ctx, { relationshipId: rel('payroll-analyst'), on: today }))).toEqual([s.id('unit:people')]);
    expect(await ask(ctx => port.unitHead(ctx, { unitId: s.id('unit:people'), on: today }))).toBe(rel('people-manager'));
    expect(await ask(ctx => port.unitHead(ctx, { unitId: s.id('unit:quality'), on: today }))).toBeNull();
  });

  it('names a person with a social name by it, except for the legal purpose', async () => {
    const id = s.id(story.cases.socialName);
    const names = (purpose: 'everyday' | 'formal' | 'legal' | 'sort' | 'initials') => ask(ctx => port.displayNames(ctx, { personIds: [id], purpose }));
    expect((await names('everyday')).get(id)).toBe('Rafaela Lins');
    expect((await names('formal')).get(id)).toBe('Rafaela Moreira Lins');
    expect((await names('legal')).get(id)).toBe('Rafael Moreira Lins');
    expect((await names('sort')).get(id)).toBe('Moreira Lins, Rafaela');
    expect((await names('initials')).get(id)).toBe('RL');
    const found = await ask(ctx => port.search(ctx, { text: 'rafael', on: today }));
    expect(found).toEqual([{ personId: id, relationshipId: rel('developer-social-name'), displayName: 'Rafaela Lins' }]);
    expect(await ask(ctx => port.search(ctx, { text: 'Rafael Moreira', on: today }))).toEqual([]);
  });

  it('searches without accents, and finds the candidate with no relationship', async () => {
    const found = await ask(ctx => port.search(ctx, { text: 'otavio', on: today }));
    expect(found).toEqual([{ personId: s.id(story.cases.candidate), relationshipId: null, displayName: 'Otávio Barreto' }]);
    expect(await ask(ctx => port.search(ctx, { text: 'a', on: today, limit: 3 }))).toHaveLength(3);
  });

  it('answers the Relationship Predicates over the cast, in SQL and from the facts', async () => {
    const render = (where: SQL) => new PgDialect().sqlToQuery(where);
    const column = seedingDemoMarker.id;
    const where = async (predicates: Parameters<typeof relationshipMatches>[0], subject?: 'person') => {
      const condition = await ask(ctx => port.relationshipWhere(ctx, { predicates, on: today, column, ...(subject ? { subject } : {}) }));
      return render(condition).params as Id[];
    };
    const manaus = [{ kind: 'unit' as const, values: [s.id('unit:manaus-plant')], descendants: true }];
    const inPlant = await where(manaus);
    expect(inPlant).toEqual(expect.arrayContaining([rel('plant-manager'), rel('operator')]));
    expect(inPlant).not.toContain(rel('payroll-analyst'));
    // The condition is the facts run through the in-memory evaluator.
    const facts = await ask(ctx => port.relationshipFacts(ctx, { on: today, relationshipIds: [rel('plant-manager'), rel('operator'), rel('payroll-analyst')] }));
    expect(facts.filter(item => relationshipMatches(manaus, item, today)).map(item => item.relationshipId).sort())
      .toEqual(inPlant.filter(id => [rel('plant-manager'), rel('operator'), rel('payroll-analyst')].includes(id)).sort());
    expect(facts.find(item => item.relationshipId === rel('operator'))).toMatchObject({ arrangement: 'on_site', workerCategory: 'unknown', managesPeople: false, kind: 'employee' });
    expect(await where([{ kind: 'manages_people' }])).toEqual(expect.arrayContaining([rel('plant-manager'), rel('people-manager')]));
    expect(await where([{ kind: 'manages_people' }])).not.toContain(rel('operator'));
    expect(await where([{ kind: 'relationship_kind', values: ['intern'] }])).toContain(s.id(story.cases.intern));
    expect(await where([{ kind: 'worker_category', values: ['103'] }])).toEqual([]);
    expect(await where([{ kind: 'work_arrangement', values: ['remote'] }])).toEqual([]);
    expect(await where([{ kind: 'tenure', values: ['over_5_years'] }])).toEqual(expect.arrayContaining([rel('plant-manager')]));
    // A person subject gives Person ids; a person with two relationships is found by the one that matches.
    const [employee, officer] = story.cases.twoRelationships.map(key => s.relationship(key));
    expect(await where([{ kind: 'relationship_kind', values: ['officer'] }], 'person')).toContain(officer!.personId);
    expect(officer!.personId).toBe(employee!.personId);
    expect(await ask(ctx => port.relationshipFacts(ctx, { on: today, personIds: [officer!.personId] }))).toHaveLength(2);
  });

  it('answers nothing outside a demo Organization', async () => {
    const other = await t.otherOrganization();
    const result = await asking(other.ctx, async ctx => [
      await port.employment(ctx, { relationshipId: rel('operator') }),
      await port.search(ctx, { text: 'Helena', on: today }),
      await port.managerOf(ctx, { relationshipId: rel('operator'), on: today }),
    ]);
    expect(result).toEqual([null, [], { relationshipId: null, source: 'none', substantiveRelationshipId: null }]);
  });
});
