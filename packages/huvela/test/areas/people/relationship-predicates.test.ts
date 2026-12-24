/**
 * Relationship Predicates through the people port, answered by the people area: every
 * criterion over real hires, a person with two relationships of which one matches, the facts read
 * for the in-memory evaluator, and a property test that the SQL condition and `relationshipMatches`
 * agree on every date, for relationships that start or end on it and for facts the area does not
 * know.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appointHead, confirmRelationship, createPerson, draftRelationship, peoplePortAdapter,
} from '../../../server/areas/people';
import { RELATIONSHIP_KINDS as AREA_KINDS } from '../../../server/areas/people/relationships/core/domain/traits';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { peopleAssignment, peopleWorkSetting } from '../../../server/areas/people/relationships/placement/schema';
import { saveJob, saveUnit } from '../../../server/areas/org';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import {
  type PeoplePort, RELATIONSHIP_KINDS as PREDICATE_KINDS, type RelationshipFacts, type RelationshipPredicate, TENURE_BANDS, relationshipFacts, relationshipMatches, relationshipWhere,
} from '../../../server/kernel/people-port';
import { createWorkLocation } from '../../../server/kernel/structure';
import { LocalDate } from '../../../server/kernel/time';
import { TEST_NOW, createTestContext, grantFor, testLegalEntities } from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
let names = 0;

afterEach(() => {
  vi.restoreAllMocks();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

interface HireInput {
  readonly personId?: Id;
  readonly legalEntityId: Id;
  readonly unitId?: Id;
  readonly jobId?: Id;
  readonly establishmentId?: Id;
  readonly workLocationId?: Id;
  readonly arrangement?: 'on_site' | 'hybrid' | 'remote';
  readonly start?: string;
  readonly kind?: 'employee' | 'intern';
}

async function world() {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
  const [first, second] = await testLegalEntities(t, 2);
  const structure = await placementStructure(t);
  const production = (await saveUnit(t.ctx, { name: 'Produção', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
  const line = (await saveUnit(t.ctx, { name: 'Linha 1', parentId: production, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
  const quality = (await saveUnit(t.ctx, { name: 'Qualidade', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
  const welder = (await saveJob(t.ctx, { code: 'SOL-01', title: 'Soldador', validFrom: OPENED })).id;
  const place = await testEstablishment(t, first!);
  const floor = (await createWorkLocation(t.ctx, { establishmentId: place, kind: 'plant', name: 'Chão de fábrica' })).id;

  const hire = async (input: HireInput): Promise<Hired> => {
    names += 1;
    const personId = input.personId
      ?? (await createPerson(t.ctx, { civilIdentity: { legalName: `Bruna Teles ${names}`, givenNames: 'Bruna', familyNames: `Teles ${names}`, birthDate: day('1988-03-04') } })).id;
    const facts = await placementFacts(t, input.legalEntityId, {
      work_setting: {
        establishmentId: input.establishmentId ?? await testEstablishment(t, input.legalEntityId),
        ...(input.workLocationId ? { workLocationId: input.workLocationId } : {}),
        arrangement: input.arrangement ?? 'on_site',
      },
      assignment: { unitId: input.unitId ?? structure.unitId, jobId: input.jobId ?? structure.jobId },
    });
    const contractTerms = input.kind === 'intern' ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31') } : {};
    const drafted = await draftRelationship(t.ctx, {
      personId, legalEntityId: input.legalEntityId, kind: input.kind ?? 'employee', start: day(input.start ?? '2024-01-02'), contractTerms, facts,
    });
    expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    return { id: drafted.relationship.id, personId };
  };

  /** The relationship ids a list of predicates admits through the SQL condition. */
  const where = async (predicates: readonly RelationshipPredicate[], on = TODAY, subject?: 'person'): Promise<Id[]> => {
    const ask = defineQuery('test.relationshipWhere102', async (ctx) => {
      const column = subject === 'person' ? peopleRelationship.personId : peopleRelationship.id;
      const condition = await relationshipWhere(ctx, { predicates, on, column, ...(subject ? { subject } : {}) });
      const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship).where(condition);
      return rows.map(row => row.id).sort();
    });
    return ask(t.ctx, {});
  };
  /** The same answer from the facts and the in-memory evaluator. */
  const inMemory = async (predicates: readonly RelationshipPredicate[], on = TODAY): Promise<Id[]> => {
    const ask = defineQuery('test.relationshipFacts102', async (ctx) => {
      const all = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship);
      const facts = await relationshipFacts(ctx, { on, relationshipIds: all.map(row => row.id) });
      return facts.filter(item => relationshipMatches(predicates, item, on)).map(item => item.relationshipId).sort();
    });
    return ask(t.ctx, {});
  };
  /** The relationships whose facts are read by the predicates themselves (how `audience` lists members). */
  const byPredicates = async (predicates: readonly RelationshipPredicate[], on = TODAY): Promise<Id[]> => {
    const ask = defineQuery('test.relationshipFactsWhere103', async (ctx) => {
      const facts = await relationshipFacts(ctx, { on, predicates });
      return facts.map(item => item.relationshipId).sort();
    });
    return ask(t.ctx, {});
  };
  /** Both evaluators, which must agree, and the facts read by predicates. */
  const matching = async (predicates: readonly RelationshipPredicate[], on = TODAY): Promise<Id[]> => {
    const sql = await where(predicates, on);
    expect(await inMemory(predicates, on)).toEqual(sql);
    expect(await byPredicates(predicates, on)).toEqual(sql);
    return sql;
  };
  const factsOf = async (ids: readonly Id[], on = TODAY): Promise<readonly RelationshipFacts[]> => {
    const ask = defineQuery('test.relationshipFactsOf102', async ctx => relationshipFacts(ctx, { on, relationshipIds: ids }));
    return ask(t.ctx, {});
  };

  return {
    t, first: first!, second: second!, root: structure.unitId, production, line, quality, welder, job: structure.jobId, place, floor, hire, where, inMemory, matching, factsOf,
  };
}

const sorted = (...ids: Id[]) => [...ids].sort();

describe('Relationship Predicates over the people area', () => {
  it('answers Legal Entity, Establishment, Work Location, unit, Job, kind and arrangement, in SQL and in memory', async () => {
    const w = await world();
    const ana = await w.hire({ legalEntityId: w.first, unitId: w.production, workLocationId: w.floor, arrangement: 'hybrid' });
    const bia = await w.hire({ legalEntityId: w.first, unitId: w.line, jobId: w.welder, arrangement: 'remote' });
    const caio = await w.hire({ legalEntityId: w.second, unitId: w.quality, kind: 'intern' });

    expect(await w.matching([{ kind: 'legal_entity', values: [w.first] }])).toEqual(sorted(ana.id, bia.id));
    expect(await w.matching([{ kind: 'legal_entity', values: [w.second] }])).toEqual([caio.id]);
    expect(await w.matching([{ kind: 'establishment', values: [w.place] }])).toEqual(sorted(ana.id, bia.id));
    expect(await w.matching([{ kind: 'work_location', values: [w.floor] }])).toEqual([ana.id]);
    expect(await w.matching([{ kind: 'unit', values: [w.production], descendants: false }])).toEqual([ana.id]);
    expect(await w.matching([{ kind: 'unit', values: [w.production], descendants: true }])).toEqual(sorted(ana.id, bia.id));
    expect(await w.matching([{ kind: 'unit', values: [w.root], descendants: true }])).toEqual(sorted(ana.id, bia.id, caio.id));
    expect(await w.matching([{ kind: 'job', values: [w.welder] }])).toEqual([bia.id]);
    expect(await w.matching([{ kind: 'relationship_kind', values: ['intern'] }])).toEqual([caio.id]);
    expect(await w.matching([{ kind: 'relationship_kind', values: ['employee', 'intern'] }])).toEqual(sorted(ana.id, bia.id, caio.id));
    expect(await w.matching([{ kind: 'work_arrangement', values: ['hybrid', 'remote'] }])).toEqual(sorted(ana.id, bia.id));
    expect(await w.matching([{ kind: 'work_arrangement', values: ['on_site'] }])).toEqual([caio.id]);
    expect(await w.matching([])).toEqual(sorted(ana.id, bia.id, caio.id));
  });

  it('holds every predicate for the same relationship: a person with two relationships of which only one matches', async () => {
    const w = await world();
    const first = await w.hire({ legalEntityId: w.first, unitId: w.production, arrangement: 'remote' });
    const second = await w.hire({ personId: first.personId, legalEntityId: w.second, unitId: w.quality, arrangement: 'on_site', kind: 'intern' });
    // Each predicate alone matches one of the two relationships; together they match neither.
    expect(await w.matching([{ kind: 'unit', values: [w.production], descendants: false }])).toEqual([first.id]);
    expect(await w.matching([{ kind: 'work_arrangement', values: ['on_site'] }])).toEqual([second.id]);
    expect(await w.matching([{ kind: 'unit', values: [w.production], descendants: false }, { kind: 'work_arrangement', values: ['on_site'] }])).toEqual([]);
    expect(await w.matching([{ kind: 'unit', values: [w.quality], descendants: false }, { kind: 'work_arrangement', values: ['on_site'] }])).toEqual([second.id]);
    // A Person subject matches the Person when one of their relationships matches all predicates.
    expect(await w.where([{ kind: 'unit', values: [w.production], descendants: false }, { kind: 'work_arrangement', values: ['on_site'] }], TODAY, 'person')).toEqual([]);
    expect((await w.where([{ kind: 'work_arrangement', values: ['on_site'] }], TODAY, 'person')).length).toBeGreaterThan(0);
  });

  it('counts tenure from the start, or from recognised service when there is one', async () => {
    const w = await world();
    const day1 = await w.hire({ legalEntityId: w.first, start: '2026-10-01' });
    const months = await w.hire({ legalEntityId: w.first, start: '2026-02-01' });
    const years = await w.hire({ legalEntityId: w.first, start: '2024-01-02' });
    const long = await w.hire({ legalEntityId: w.first, start: '2022-01-02' });
    const old = await w.hire({ legalEntityId: w.first, start: '2024-01-02' });
    await w.t.db.update(peopleRelationship).set({ recognisedServiceFrom: day('2015-06-01') }).where(eq(peopleRelationship.id, old.id));
    const band = (value: (typeof TENURE_BANDS)[number]) => w.matching([{ kind: 'tenure', values: [value] }]);
    expect(await band('under_3_months')).toEqual([day1.id]);
    expect(await band('months_3_to_12')).toEqual([months.id]);
    expect(await band('years_1_to_3')).toEqual([years.id]);
    expect(await band('years_3_to_5')).toEqual([long.id]);
    expect(await band('over_5_years')).toEqual([old.id]);
    expect(await w.matching([{ kind: 'tenure', values: ['under_3_months', 'over_5_years'] }])).toEqual(sorted(day1.id, old.id));
  });

  it('answers Worker Category from the contract terms, and an unknown category matches nothing', async () => {
    const w = await world();
    const employee = await w.hire({ legalEntityId: w.first });
    const intern = await w.hire({ legalEntityId: w.first, kind: 'intern' });
    const [one, two] = await w.factsOf([employee.id, intern.id]);
    const categories = [one, two].map(item => item?.workerCategory);
    expect(categories.every(category => typeof category === 'string' && category !== 'unknown')).toBe(true);
    expect(categories[0]).not.toEqual(categories[1]);
    const category = (item: RelationshipFacts | undefined) => ({ kind: 'worker_category' as const, values: [item!.workerCategory as string] });
    expect(await w.matching([category(one)])).toEqual([one!.relationshipId]);
    expect(await w.matching([category(two)])).toEqual([two!.relationshipId]);
    expect(await w.matching([{ kind: 'worker_category', values: ['no-such-category'] }])).toEqual([]);
  });

  it('answers "is a Unit Head or has reports" from the appointment and the reporting line', async () => {
    const w = await world();
    const head = await w.hire({ legalEntityId: w.first, unitId: w.production });
    const member = await w.hire({ legalEntityId: w.first, unitId: w.production });
    await appointHead(w.t.ctx, { unitId: w.production, relationshipId: head.id, from: day('2024-01-02') });
    expect(await w.matching([{ kind: 'manages_people' }])).toContain(head.id);
    expect(await w.matching([{ kind: 'manages_people' }])).not.toContain(member.id);
    expect(await w.matching([{ kind: 'manages_people' }], day('2023-12-31'))).toEqual([]);
  });

  it('reads facts only for relationships in force, and not for a relationship that starts after the date', async () => {
    const w = await world();
    const early = await w.hire({ legalEntityId: w.first, start: '2024-01-02' });
    const late = await w.hire({ legalEntityId: w.first, start: '2026-12-01' });
    expect((await w.factsOf([early.id, late.id])).map(item => item.relationshipId)).toEqual([early.id]);
    expect(await w.factsOf([])).toEqual([]);
    const [facts] = await w.factsOf([early.id]);
    expect(facts).toMatchObject({ legalEntityId: w.first, kind: 'employee', unitId: w.root, jobId: w.job, arrangement: 'on_site', managesPeople: false, on: TODAY });
    expect(facts?.unitLine).toEqual([w.root]);
  });

  it('uses the same Relationship Kinds as the people area', () => {
    expect(PREDICATE_KINDS).toEqual(AREA_KINDS);
  });

  it('refuses a predicate outside the closed vocabulary', async () => {
    const w = await world();
    await expect(w.where([{ kind: 'salary', values: ['x'] } as never])).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('the SQL condition and the in-memory evaluator agree (property)', () => {
  it('on generated relationships and predicates, on every date, with unknown facts', async () => {
    const w = await world();
    const starts = ['2026-11-14', '2026-08-14', '2026-02-14', '2025-11-14', '2023-11-14', '2021-11-14', '2019-11-14', '2024-01-02'];
    const units = [w.root, w.production, w.line, w.quality];
    const hired: Hired[] = [];
    for (const [index, start] of starts.entries()) {
      const entity = index % 3 === 0 ? w.second : w.first;
      hired.push(await w.hire({
        legalEntityId: entity,
        unitId: units[index % units.length]!,
        jobId: index % 2 === 0 ? w.job : w.welder,
        arrangement: (['on_site', 'hybrid', 'remote'] as const)[index % 3]!,
        ...(index % 2 === 1 && entity === w.first ? { workLocationId: w.floor } : {}),
        start,
        kind: index % 4 === 3 ? 'intern' : 'employee',
      }));
    }
    // A relationship that ends on 2026-11-14, one whose service is recognised from earlier, and one
    // with no believed work setting or assignment (an imported relationship before its cutover).
    const [, , , , , ended, recognised, imported] = hired;
    await w.t.db.update(peopleRelationship).set({ endDate: day('2026-11-14') }).where(eq(peopleRelationship.id, ended!.id));
    await w.t.db.update(peopleRelationship).set({ recognisedServiceFrom: day('2018-03-31') }).where(eq(peopleRelationship.id, recognised!.id));
    await w.t.db.update(peopleWorkSetting).set({ supersededAt: TEST_NOW }).where(eq(peopleWorkSetting.subjectId, imported!.id));
    await w.t.db.update(peopleAssignment).set({ supersededAt: TEST_NOW }).where(eq(peopleAssignment.subjectId, imported!.id));
    await appointHead(w.t.ctx, { unitId: w.production, relationshipId: hired[1]!.id, from: day('2026-11-14') });

    // A small seeded generator keeps the run reproducible.
    let seed = 20261114;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const some = <T>(list: readonly T[]): T[] => {
      const chosen = list.filter(() => random() < 0.5);
      return chosen.length > 0 ? chosen : [pick(list)];
    };
    const predicate = (): RelationshipPredicate => {
      switch (Math.floor(random() * 10)) {
        case 0: return { kind: 'legal_entity', values: some([w.first, w.second]) };
        case 1: return { kind: 'establishment', values: [w.place] };
        case 2: return { kind: 'work_location', values: [w.floor] };
        case 3: return { kind: 'unit', values: some(units), descendants: random() < 0.5 };
        case 4: return { kind: 'job', values: some([w.job, w.welder]) };
        case 5: return { kind: 'relationship_kind', values: some(['employee', 'intern', 'officer'] as const) };
        case 6: return { kind: 'worker_category', values: ['103', '901', '101'] };
        case 7: return { kind: 'work_arrangement', values: some(['on_site', 'hybrid', 'remote'] as const) };
        case 8: return { kind: 'tenure', values: some(TENURE_BANDS) };
        default: return { kind: 'manages_people' };
      }
    };
    const dates = [
      '2023-12-31', '2024-01-02', '2025-01-01', '2026-01-01', '2026-02-13', '2026-02-14', '2026-05-14', '2026-08-13', '2026-08-14', '2026-11-13', '2026-11-14', '2026-11-15',
      '2027-02-14', '2029-11-14',
    ].map(day);

    let compared = 0;
    for (const on of dates) {
      for (let round = 0; round < 12; round += 1) {
        const predicates = Array.from({ length: 1 + Math.floor(random() * 3) }, predicate);
        const sql = await w.where(predicates, on);
        expect(await w.inMemory(predicates, on), `${JSON.stringify(predicates)} on ${on}`).toEqual(sql);
        compared += 1;
      }
    }
    expect(compared).toBe(dates.length * 12);
  });
});
