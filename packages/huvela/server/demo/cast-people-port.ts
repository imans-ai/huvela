/**
 * The development adapter of the people port, backed by the demo story's cast: until the people
 * area exists, kernel modules ask it who manages whom, where a relationship works and what a
 * person is called, and it answers from the story bound to the Organization's anchor date.
 *
 * It answers only in a demo Organization; anywhere else every answer is empty, as for an
 * Organization with nobody in it. Facts follow the story's dates: relationships are in force from
 * their start to their end, applied Movements change the placement from their effective date, and
 * managers are resolved from units as ADR 0016 describes (an explicit line first, else the head of
 * the unit, walking up past a vacant headship, with an Acting Manager standing in for the head).
 * A draft hire (the story's `draft`) is no employment yet: only `employment` knows it. Contractors and
 * external workers have no reporting line (ADR 0014). The story records no work
 * arrangement, so every relationship works on site; it imports nobody, so no fact is `unknown`,
 * except the Worker Category: the story never holds a pack's codes, so Relationship Predicates on it
 * match nothing here.
 */
import { type SQL, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Id } from '../kernel/ids';
import type { OperationContext } from '../kernel/http';
import {
  type DisplayNamePurpose, type EmploymentFacts, type ManagerFacts, type PeoplePort, type PersonMatch, type RelationshipFacts, type RelationshipFactsInput,
  UNKNOWN, relationshipMatches,
} from '../kernel/people-port';
import { demoMarker } from '../kernel/seeding';
import { LocalDate } from '../kernel/time';
import { type DemoPerson, type DemoPlacement, type DemoRelationship, type DemoStory, type DemoUnit, bindStory } from './domain/story';
import { story } from './story';

const NO_MANAGER: ManagerFacts = { relationshipId: null, source: 'none', substantiveRelationshipId: null };

const within = (on: LocalDate, from: LocalDate, to: LocalDate | null) => LocalDate.compare(from, on) <= 0 && (to === null || LocalDate.compare(on, to) <= 0);

const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

/** The answers of the port over one bound story; pure. */
function castOf(bound: DemoStory) {
  // A draft hire exists (`employment` answers it) but is not employment: no other answer counts it.
  const relationships = new Map<Id, DemoRelationship>(bound.relationships.map(item => [item.id, item]));
  const employed = bound.relationships.filter(item => !item.draft);
  const units = new Map<Id, DemoUnit>(bound.units.map(item => [item.id, item]));
  const persons = new Map<Id, DemoPerson>(bound.persons.map(item => [item.id, item]));

  const inForce = (id: Id | null, on: LocalDate): DemoRelationship | null => {
    const found = id ? relationships.get(id) : undefined;
    return found && !found.draft && within(on, found.start, found.end) ? found : null;
  };

  const placement = (relationship: DemoRelationship, on: LocalDate): DemoPlacement => {
    let current: DemoPlacement = {
      unitId: relationship.unitId, establishmentId: relationship.establishmentId, workLocationId: relationship.workLocationId, jobId: relationship.jobId,
    };
    const applied = bound.movements
      .filter(movement => movement.relationshipId === relationship.id && movement.state === 'applied' && LocalDate.compare(movement.effective, on) <= 0)
      .sort((a, b) => LocalDate.compare(a.effective, b.effective));
    for (const movement of applied) current = { ...current, ...movement.to };
    return current;
  };

  const actingHead = (unitId: Id, on: LocalDate): Id | null => {
    const acting = bound.actingAppointments.find(item => item.unitId === unitId && within(on, item.from, item.to));
    return acting && inForce(acting.relationshipId, on) ? acting.relationshipId : null;
  };

  const lineManager = (relationship: DemoRelationship, on: LocalDate): ManagerFacts => {
    if (relationship.kind === 'contractor' || relationship.kind === 'external_worker') return NO_MANAGER;
    const explicit = inForce(relationship.managerId, on);
    if (explicit) return { relationshipId: explicit.id, source: 'explicit', substantiveRelationshipId: explicit.id };
    let unit = units.get(placement(relationship, on).unitId);
    let walkedPastVacancy = false;
    while (unit) {
      const acting = actingHead(unit.id, on);
      const substantive = inForce(unit.headId, on)?.id ?? null;
      const head = acting ?? substantive;
      // A relationship that heads its unit (substantively or acting) is managed from the unit above.
      const headsThisUnit = head === relationship.id || unit.headId === relationship.id;
      if (!headsThisUnit) {
        if (acting) return { relationshipId: acting, source: 'acting', substantiveRelationshipId: substantive };
        if (head) return { relationshipId: head, source: walkedPastVacancy ? 'inherited' : 'unit_head', substantiveRelationshipId: head };
        walkedPastVacancy = true;
      }
      unit = unit.parentId ? units.get(unit.parentId) : undefined;
    }
    return NO_MANAGER;
  };

  const directReports = (managerId: Id, on: LocalDate): Id[] => employed
    .filter(item => within(on, item.start, item.end) && lineManager(item, on).relationshipId === managerId)
    .map(item => item.id);

  const reports = (managerIds: readonly Id[], on: LocalDate, depth: number): Id[] => {
    const found: Id[] = [];
    const seen = new Set<Id>(managerIds);
    let level = [...managerIds];
    for (let step = 0; step < depth && level.length > 0; step += 1) {
      level = level.flatMap(id => directReports(id, on)).filter(id => !seen.has(id));
      for (const id of level) seen.add(id);
      found.push(...level);
    }
    return found;
  };

  /** `unitIds` and every unit below them. */
  const withDescendants = (unitIds: readonly Id[]): Set<Id> => {
    const found = new Set(unitIds);
    for (let grew = true; grew;) {
      grew = false;
      for (const unit of bound.units) {
        if (unit.parentId && found.has(unit.parentId) && !found.has(unit.id)) {
          found.add(unit.id);
          grew = true;
        }
      }
    }
    return found;
  };

  /** The unit and every unit above it, nearest first. */
  const unitLine = (unitId: Id): Id[] => {
    const line: Id[] = [];
    for (let unit = units.get(unitId); unit && !line.includes(unit.id); unit = unit.parentId ? units.get(unit.parentId) : undefined) line.push(unit.id);
    return line;
  };

  const managesPeople = (item: DemoRelationship, on: LocalDate): boolean => bound.units.some(unit => unit.headId === item.id)
    || bound.actingAppointments.some(appointment => appointment.relationshipId === item.id && within(on, appointment.from, appointment.to))
    || directReports(item.id, on).length > 0;

  /**
   * What the Relationship Predicates read, of the relationships in force on `on` among those asked,
   * or of every one for which the predicates asked hold.
   */
  const relationshipFacts = (input: RelationshipFactsInput): RelationshipFacts[] => {
    if ('predicates' in input) {
      const everyone = relationshipFacts({ on: input.on, relationshipIds: employed.map(item => item.id) });
      return everyone.filter(item => relationshipMatches(input.predicates, item, input.on));
    }
    const asked = new Set<Id>('relationshipIds' in input ? input.relationshipIds : input.personIds);
    const key = 'relationshipIds' in input ? 'id' : 'personId';
    return employed.filter(item => asked.has(item[key]) && within(input.on, item.start, item.end)).map((item): RelationshipFacts => {
      const { unitId, establishmentId, workLocationId, jobId } = placement(item, input.on);
      return {
        relationshipId: item.id,
        personId: item.personId,
        on: input.on,
        legalEntityId: item.legalEntityId,
        kind: item.kind,
        start: item.start,
        end: item.end,
        serviceFrom: item.recognisedServiceFrom ?? item.start,
        establishmentId,
        workLocationId,
        arrangement: 'on_site',
        unitId,
        unitLine: unitLine(unitId),
        jobId,
        workerCategory: UNKNOWN,
        managesPeople: managesPeople(item, input.on),
      };
    });
  };

  const facts = (item: DemoRelationship): EmploymentFacts => ({
    relationshipId: item.id, personId: item.personId, legalEntityId: item.legalEntityId, start: item.start, end: item.end,
  });

  const nameFor = (person: DemoPerson, purpose: DisplayNamePurpose): string => {
    // A social name replaces the civil name everywhere except where the law asks for the civil one.
    const name = purpose === 'legal' ? person.civilName : person.socialName ?? person.civilName;
    const first = name.given.split(' ')[0]!;
    const last = name.family.split(' ').at(-1)!;
    switch (purpose) {
      case 'everyday': return `${first} ${last}`;
      case 'formal':
      case 'legal': return `${name.given} ${name.family}`;
      case 'sort': return `${name.family}, ${name.given}`;
      case 'initials': return `${first[0]}${last[0]}`.toLocaleUpperCase('pt-BR');
    }
  };

  return {
    employment: (id: Id) => {
      const found = relationships.get(id);
      return found ? facts(found) : null;
    },
    relationshipsOf: (personId: Id, on: LocalDate) => employed.filter(item => item.personId === personId && within(on, item.start, item.end)).map(facts),
    relationshipHistory: (personId: Id) => employed.filter(item => item.personId === personId).sort((a, b) => LocalDate.compare(a.start, b.start)).map(facts),
    workSetting: (id: Id, on: LocalDate) => {
      const found = inForce(id, on);
      if (!found) return null;
      const { establishmentId, workLocationId } = placement(found, on);
      return { establishmentId, workLocationId, arrangement: 'on_site' as const };
    },
    managerOf: (id: Id, on: LocalDate, level: number): ManagerFacts => {
      let current = inForce(id, on);
      let result = NO_MANAGER;
      for (let step = 0; step < level; step += 1) {
        if (!current) return NO_MANAGER;
        result = lineManager(current, on);
        current = inForce(result.relationshipId, on);
      }
      return current ? result : NO_MANAGER;
    },
    reports,
    relationshipFacts,
    allRelationshipIds: (): Id[] => employed.map(item => item.id),
    inUnits: (unitIds: readonly Id[], on: LocalDate): Id[] => {
      const scope = withDescendants(unitIds);
      return employed.filter(item => within(on, item.start, item.end) && scope.has(placement(item, on).unitId)).map(item => item.id);
    },
    unitsOf: (id: Id, on: LocalDate) => {
      const found = inForce(id, on);
      return found ? [placement(found, on).unitId] : [];
    },
    unitHead: (unitId: Id, on: LocalDate) => inForce(units.get(unitId)?.headId ?? null, on)?.id ?? null,
    displayNames: (personIds: readonly Id[], purpose: DisplayNamePurpose) => new Map(personIds.flatMap((id) => {
      const person = persons.get(id);
      return person ? [[id, nameFor(person, purpose)] as const] : [];
    })),
    search: (text: string, on: LocalDate, limit: number): PersonMatch[] => {
      const needle = plain(text.trim());
      if (!needle) return [];
      return bound.persons
        .filter(person => plain(nameFor(person, 'formal')).includes(needle))
        .sort((a, b) => nameFor(a, 'sort').localeCompare(nameFor(b, 'sort'), 'pt-BR'))
        .slice(0, limit)
        .map(person => ({
          personId: person.id,
          relationshipId: employed.find(item => item.personId === person.id && within(on, item.start, item.end))?.id ?? null,
          displayName: nameFor(person, 'everyday'),
        }));
    },
  };
}

type Cast = ReturnType<typeof castOf>;

const casts = new Map<string, Cast>();

/** The cast of the context's Organization, or `null` when it is not a demo Organization. */
async function castFor(ctx: OperationContext): Promise<Cast | null> {
  const marker = await demoMarker(ctx, {});
  if (!marker) return null;
  const cacheKey = `${ctx.organization.id}\u0000${marker.anchor}`;
  let cast = casts.get(cacheKey);
  if (!cast) {
    cast = castOf(bindStory(story, { organizationId: ctx.organization.id, anchor: marker.anchor }));
    casts.set(cacheKey, cast);
  }
  return cast;
}

/** A population as a condition on a column of relationship ids. */
const condition = (ids: readonly Id[], column: AnyPgColumn): SQL => (ids.length > 0 ? inArray(column, [...ids]) : sql`false`);

/** The people port answered from the demo story's cast (development only; see the module comment). */
export const castPeoplePort: PeoplePort = {
  async employment(ctx, { relationshipId }) {
    return (await castFor(ctx))?.employment(relationshipId) ?? null;
  },
  async relationshipsOf(ctx, { personId, on }) {
    return (await castFor(ctx))?.relationshipsOf(personId, on) ?? [];
  },
  async relationshipHistory(ctx, { personId }) {
    return (await castFor(ctx))?.relationshipHistory(personId) ?? [];
  },
  async workSetting(ctx, { relationshipId, on }) {
    return (await castFor(ctx))?.workSetting(relationshipId, on) ?? null;
  },
  async managerOf(ctx, { relationshipId, on, level = 1 }) {
    return (await castFor(ctx))?.managerOf(relationshipId, on, level) ?? NO_MANAGER;
  },
  async reports(ctx, { managerRelationshipId, on, depth }) {
    return (await castFor(ctx))?.reports([managerRelationshipId], on, depth) ?? [];
  },
  async reportingLineWhere(ctx, { managerRelationshipIds, on, depth = Number.POSITIVE_INFINITY, column }) {
    return condition((await castFor(ctx))?.reports(managerRelationshipIds, on, depth) ?? [], column);
  },
  async inUnitsWhere(ctx, { unitIds, on, column }) {
    return condition((await castFor(ctx))?.inUnits(unitIds, on) ?? [], column);
  },
  async relationshipWhere(ctx, { predicates, on, column, subject = 'relationship' }) {
    const cast = await castFor(ctx);
    if (!cast) return condition([], column);
    const everyone = cast.relationshipFacts({ on, relationshipIds: cast.allRelationshipIds() });
    const matching = everyone.filter(item => relationshipMatches(predicates, item, on));
    return condition(matching.map(item => (subject === 'person' ? item.personId : item.relationshipId)), column);
  },
  async relationshipFacts(ctx, input) {
    return (await castFor(ctx))?.relationshipFacts(input) ?? [];
  },
  async unitsOf(ctx, { relationshipId, on }) {
    return (await castFor(ctx))?.unitsOf(relationshipId, on) ?? [];
  },
  async unitHead(ctx, { unitId, on }) {
    return (await castFor(ctx))?.unitHead(unitId, on) ?? null;
  },
  async displayNames(ctx, { personIds, purpose }) {
    return (await castFor(ctx))?.displayNames(personIds, purpose) ?? new Map();
  },
  async search(ctx, { text, on, limit = 20 }) {
    return (await castFor(ctx))?.search(text, on, limit) ?? [];
  },
};
