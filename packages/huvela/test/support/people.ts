/**
 * An in-memory people port for tests: the test adds the Persons and Employment Relationships it
 * needs, and kernel code reads them through `people(ctx)` exactly as it will read the people area.
 *
 * It keeps one version of each fact: a relationship is in force from `start` to `end`, and its
 * manager, Establishment, Work Location, arrangement and units do not change over time. Managers
 * are explicit lines only (no Unit Head walk); an Acting Manager stands in for a manager
 * (`setActing`). The work setting reads `unknown` before `workSettingFrom` (an imported
 * relationship's cutover) or when no Establishment was given.
 *
 * ```ts
 * const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start: LocalDate.parse('2024-01-02') });
 * const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start: …, managerId: maria.relationshipId });
 * await people(ctx).reports(ctx, { managerRelationshipId: maria.relationshipId, on, depth: 1 }); // [joao.relationshipId]
 * ```
 */
import { type SQL, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type Id, newId } from '../../server/kernel/ids';
import {
  type DisplayNamePurpose, type EmploymentFacts, type ManagerFacts, type PeoplePort, type RelationshipFacts, type RelationshipKind, UNKNOWN,
  type WorkArrangement, relationshipMatches,
} from '../../server/kernel/people-port';
import { LocalDate } from '../../server/kernel/time';

export interface FakeRelationship extends EmploymentFacts {
  readonly managerId: Id | null;
  readonly establishmentId: Id | null;
  readonly workLocationId: Id | null;
  readonly arrangement: WorkArrangement;
  /** Before this date the work setting reads `unknown`; `null` when it is known from the start. */
  readonly workSettingFrom: LocalDate | null;
  readonly unitIds: readonly Id[];
  /** Stored, never a manager: no population, no approval. */
  readonly contractCoordinatorId: Id | null;
  /** Stored, never a manager (ADR 0016): a dotted line produces no population. */
  readonly dottedLineManagerId: Id | null;
  readonly kind: RelationshipKind;
  /** Where tenure counts from (`recognised_service_from`); `null`: the start. */
  readonly recognisedServiceFrom: LocalDate | null;
  /** `null`: no Job. */
  readonly jobId: Id | null;
  /** `null`: the Worker Category reads `unknown`. */
  readonly workerCategory: string | null;
}

export interface FakePeople extends PeoplePort {
  /** Adds a Person; `name` is every purpose's name unless `names` overrides one. Returns its id. */
  addPerson(input: { personId?: Id; name: string; names?: Partial<Record<DisplayNamePurpose, string>> }): Id;
  /** Adds a relationship, and its Person when `personId` is not given (then `name` is required). */
  addRelationship(input: {
    relationshipId?: Id;
    personId?: Id;
    name?: string;
    legalEntityId: Id;
    start: LocalDate;
    end?: LocalDate | null;
    managerId?: Id | null;
    establishmentId?: Id | null;
    workLocationId?: Id | null;
    /** Default `on_site`. */
    arrangement?: WorkArrangement;
    workSettingFrom?: LocalDate | null;
    unitIds?: readonly Id[];
    contractCoordinatorId?: Id | null;
    dottedLineManagerId?: Id | null;
    /** Default `employee`. */
    kind?: RelationshipKind;
    recognisedServiceFrom?: LocalDate | null;
    jobId?: Id | null;
    workerCategory?: string | null;
  }): FakeRelationship;
  /** Sets (or, with `null`, vacates) the head of a unit. */
  setUnitHead(unitId: Id, relationshipId: Id | null): void;
  /** Places a unit under another (`null`: a root), for `inUnitsWhere`. */
  setUnitParent(unitId: Id, parentId: Id | null): void;
  /**
   * Makes `actingRelationshipId` stand in for a manager (`null` ends it), for a period when given:
   * inside it the Acting Manager is the manager and has the manager's reporting line.
   */
  setActing(managerRelationshipId: Id, actingRelationshipId: Id | null, period?: { from: LocalDate; to: LocalDate }): void;
}

const inForce = (relationship: EmploymentFacts, on: LocalDate) => relationship.start <= on && (relationship.end === null || on <= relationship.end);

export function fakePeople(): FakePeople {
  const names = new Map<Id, Record<DisplayNamePurpose, string>>();
  const relationships = new Map<Id, FakeRelationship>();
  const heads = new Map<Id, Id | null>();
  const parents = new Map<Id, Id | null>();
  const acting = new Map<Id, { relationshipId: Id; from: LocalDate | null; to: LocalDate | null }>();
  /** The relationship standing in for a manager on a date, if any. */
  const actingFor = (managerId: Id, on: LocalDate): Id | null => {
    const stand = acting.get(managerId);
    if (!stand || (stand.from !== null && on < stand.from) || (stand.to !== null && stand.to < on)) return null;
    return stand.relationshipId;
  };

  const relationship = (id: Id, on: LocalDate) => {
    const found = relationships.get(id);
    return found && inForce(found, on) ? found : null;
  };
  /** Reports of any of `managerIds`, level by level down to `depth`, each once (a cycle stops the walk). */
  const reportsOf = (managerIds: readonly Id[], on: LocalDate, depth: number): Id[] => {
    const found: Id[] = [];
    const seen = new Set<Id>(managerIds);
    let level = [...managerIds];
    for (let step = 0; step < depth && level.length > 0; step += 1) {
      level = [...relationships.values()]
        .filter(item => item.managerId !== null && level.includes(item.managerId) && inForce(item, on) && !seen.has(item.relationshipId))
        .map(item => item.relationshipId);
      for (const id of level) seen.add(id);
      found.push(...level);
    }
    return found;
  };
  /** `unitIds` and every unit below them. */
  const withDescendants = (unitIds: readonly Id[]): Set<Id> => {
    const units = new Set(unitIds);
    for (let grew = true; grew;) {
      grew = false;
      for (const [unit, parent] of parents) {
        if (parent && units.has(parent) && !units.has(unit)) {
          units.add(unit);
          grew = true;
        }
      }
    }
    return units;
  };
  const condition = (ids: readonly Id[], column: AnyPgColumn): SQL =>
    ids.length > 0 ? inArray(column, [...ids]) : sql`false`;
  /** The explicit manager of a relationship on a date, through an Acting Manager if one stands in. */
  const managerStep = (relationshipId: Id, on: LocalDate): ManagerFacts => {
    const managerId = relationship(relationshipId, on)?.managerId ?? null;
    if (!managerId || !relationship(managerId, on)) return { relationshipId: null, source: 'none', substantiveRelationshipId: null };
    const stand = actingFor(managerId, on);
    if (stand && relationship(stand, on)) return { relationshipId: stand, source: 'acting', substantiveRelationshipId: managerId };
    return { relationshipId: managerId, source: 'explicit', substantiveRelationshipId: managerId };
  };
  const facts = (item: FakeRelationship): EmploymentFacts => ({
    relationshipId: item.relationshipId, personId: item.personId, legalEntityId: item.legalEntityId, start: item.start, end: item.end,
  });

  /** The unit and every unit above it, nearest first. */
  const unitLine = (unitId: Id): Id[] => {
    const line: Id[] = [];
    for (let unit: Id | null | undefined = unitId; unit && !line.includes(unit); unit = parents.get(unit)) line.push(unit);
    return line;
  };
  const factsOn = (item: FakeRelationship, on: LocalDate): RelationshipFacts => {
    const setting = item.establishmentId === null || (item.workSettingFrom !== null && on < item.workSettingFrom) ? null : item;
    const [unitId] = item.unitIds;
    return {
      relationshipId: item.relationshipId,
      personId: item.personId,
      on,
      legalEntityId: item.legalEntityId,
      kind: item.kind,
      start: item.start,
      end: item.end,
      serviceFrom: item.recognisedServiceFrom ?? item.start,
      establishmentId: setting?.establishmentId ?? UNKNOWN,
      workLocationId: setting ? setting.workLocationId : UNKNOWN,
      arrangement: setting?.arrangement ?? UNKNOWN,
      unitId: unitId ?? UNKNOWN,
      unitLine: unitId ? unitLine(unitId) : UNKNOWN,
      jobId: item.jobId,
      workerCategory: item.workerCategory ?? UNKNOWN,
      managesPeople: [...heads.values()].includes(item.relationshipId) || reportsOf([item.relationshipId], on, 1).length > 0,
    };
  };

  const port: FakePeople = {
    addPerson({ personId = newId(), name, names: overrides = {} }) {
      const initials = name.split(/\s+/).filter(Boolean).map(part => part[0]!.toUpperCase()).join('');
      names.set(personId, { everyday: name, formal: name, legal: name, sort: name, initials, ...overrides });
      return personId;
    },
    addRelationship(input) {
      const personId = input.personId ?? port.addPerson({ name: input.name ?? 'Unnamed Person' });
      const item: FakeRelationship = {
        relationshipId: input.relationshipId ?? newId(),
        personId,
        legalEntityId: input.legalEntityId,
        start: input.start,
        end: input.end ?? null,
        managerId: input.managerId ?? null,
        establishmentId: input.establishmentId ?? null,
        workLocationId: input.workLocationId ?? null,
        arrangement: input.arrangement ?? 'on_site',
        workSettingFrom: input.workSettingFrom ?? null,
        unitIds: [...(input.unitIds ?? [])],
        contractCoordinatorId: input.contractCoordinatorId ?? null,
        dottedLineManagerId: input.dottedLineManagerId ?? null,
        kind: input.kind ?? 'employee',
        recognisedServiceFrom: input.recognisedServiceFrom ?? null,
        jobId: input.jobId ?? null,
        workerCategory: input.workerCategory ?? null,
      };
      relationships.set(item.relationshipId, item);
      return item;
    },
    setUnitHead(unitId, relationshipId) {
      heads.set(unitId, relationshipId);
    },
    setUnitParent(unitId, parentId) {
      parents.set(unitId, parentId);
    },
    setActing(managerRelationshipId, actingRelationshipId, period) {
      if (actingRelationshipId) acting.set(managerRelationshipId, { relationshipId: actingRelationshipId, from: period?.from ?? null, to: period?.to ?? null });
      else acting.delete(managerRelationshipId);
    },

    async employment(_ctx, { relationshipId }) {
      const found = relationships.get(relationshipId);
      return found ? facts(found) : null;
    },
    async relationshipsOf(_ctx, { personId, on }) {
      return [...relationships.values()].filter(item => item.personId === personId && inForce(item, on)).map(facts);
    },
    async relationshipHistory(_ctx, { personId }) {
      return [...relationships.values()].filter(item => item.personId === personId).sort((a, b) => LocalDate.compare(a.start, b.start)).map(facts);
    },
    async workSetting(_ctx, { relationshipId, on }) {
      const found = relationship(relationshipId, on);
      if (!found) return null;
      if (!found.establishmentId || (found.workSettingFrom !== null && on < found.workSettingFrom)) return UNKNOWN;
      return { establishmentId: found.establishmentId, workLocationId: found.workLocationId, arrangement: found.arrangement };
    },
    async managerOf(_ctx, { relationshipId, on, level = 1 }) {
      let facts: ManagerFacts = { relationshipId, source: 'explicit', substantiveRelationshipId: relationshipId };
      for (let step = 0; step < level && facts.relationshipId; step += 1) facts = managerStep(facts.relationshipId, on);
      return facts.relationshipId ? facts : { relationshipId: null, source: 'none', substantiveRelationshipId: null };
    },
    async reports(_ctx, { managerRelationshipId, on, depth }) {
      return reportsOf([managerRelationshipId], on, depth);
    },
    async reportingLineWhere(_ctx, { managerRelationshipIds, on, depth = Number.POSITIVE_INFINITY, column }) {
      // An Acting Manager has the reporting line of the manager they stand in for, on the dates they do.
      const stoodFor = [...acting.keys()].filter((managerId) => {
        const stand = actingFor(managerId, on);
        return stand !== null && managerRelationshipIds.includes(stand) && relationship(stand, on) !== null;
      });
      const managers = managerRelationshipIds.filter(id => relationship(id, on) !== null);
      return condition(reportsOf([...managers, ...stoodFor], on, depth), column);
    },
    async inUnitsWhere(_ctx, { unitIds, on, column }) {
      const units = withDescendants(unitIds);
      const ids = [...relationships.values()].filter(item => inForce(item, on) && item.unitIds.some(unit => units.has(unit))).map(item => item.relationshipId);
      return condition(ids, column);
    },
    async relationshipWhere(_ctx, { predicates, on, column, subject = 'relationship' }) {
      const matching = [...relationships.values()].filter(item => relationshipMatches(predicates, factsOn(item, on), on));
      return condition(matching.map(item => (subject === 'person' ? item.personId : item.relationshipId)), column);
    },
    async relationshipFacts(_ctx, input) {
      const inForceOn = [...relationships.values()].filter(item => inForce(item, input.on)).map(item => factsOn(item, input.on));
      if ('predicates' in input) return inForceOn.filter(item => relationshipMatches(input.predicates, item, input.on));
      const asked = 'relationshipIds' in input ? input.relationshipIds : input.personIds;
      return inForceOn.filter(item => asked.includes('relationshipIds' in input ? item.relationshipId : item.personId));
    },
    async unitsOf(_ctx, { relationshipId, on }) {
      return relationship(relationshipId, on)?.unitIds ?? [];
    },
    async unitHead(_ctx, { unitId, on }) {
      const head = heads.get(unitId) ?? null;
      return head && relationship(head, on) ? head : null;
    },
    async displayNames(_ctx, { personIds, purpose }) {
      return new Map(personIds.flatMap(id => (names.has(id) ? [[id, names.get(id)![purpose]] as const] : [])));
    },
    async search(_ctx, { text, on, limit = 20 }) {
      const needle = text.trim().toLocaleLowerCase();
      return [...names].filter(([, name]) => name.everyday.toLocaleLowerCase().includes(needle)).slice(0, limit).map(([personId, name]) => ({
        personId,
        relationshipId: [...relationships.values()].find(item => item.personId === personId && inForce(item, on))?.relationshipId ?? null,
        displayName: name.everyday,
      }));
    },
  };
  return port;
}
