/**
 * `directory_at(date)`: the one allow-listed query of the Directory. Every directory, search and
 * chart read of the `people` area goes through this file; the `huvela/directory-reads` lint refuses
 * any other read in the `directory` group and in any search or chart file of the area.
 *
 * What a colleague sees:
 *
 * - Who: everyone listed on the date for a holder of `huvela.directory.view` who is linked to a
 *   Person ("everyone with the Permission browses"): confirmed, started, not past the last day, a
 *   listed kind, in the viewer's scope (`domain/listing.ts`), no Visibility Restriction in force.
 *   The access module's derived rules reach only oneself and one's reports and so cannot express
 *   that population; the Host Permission is checked here.
 * - A Host User linked to no Person (an external processor's contact, a developer before taking a
 *   persona) is nobody's colleague: they see only the listed relationships their Grants reach under
 *   `huvela.directory.view`, through the access module, and only where the reaching Grant carries
 *   the `directory` Data Class. With no such Grant the Directory, the search and the chart are
 *   empty, and the snapshot says the viewer is unlinked so the screen can explain.
 * - What: only the card's fields, all of class `directory`: everyday, formal and initials names
 *   (never a civil name a social name hides), Job title, unit, manager, work e-mail and phone, work
 *   city, a kind badge, and the opt-in fields the person published. The card is then cut field by
 *   field from the allow-list (`domain/listing.ts`).
 *
 * Also here, because they are rules of the same read model and this is the only file of the group
 * that may touch the database: the Organization settings (scope, listed kinds), the Visibility
 * Restriction rows, the incoming card, the name veil other screens use for a restricted person,
 * and the privacy handlers. Nothing in this file is exported by the area's entry point; the group's
 * queries and commands (`directory.ts`, `chart.ts`, `restrictions.ts`) are.
 */
import { type SQL, and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { listEstablishments, listLegalEntities, listWorkLocations } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { type TreeChange, type UnitNode, resolveStructure, unitTree } from '../../org';
import { displayNames } from '../identity/persons';
import { civilIdentityNow } from '../identity/persons/civil-identity';
import { definePeopleSetting } from '../identity/persons/ports';
import { authorizeAboutPerson, personPopulation, readAboutPersons } from '../identity/persons/reach';
import { peopleCivilIdentity, peoplePerson } from '../identity/persons/schema';
import { settingValue } from '../identity/persons/settings';
import { NO_MANAGER, type Resolution, appointmentInForce, headOf, resolveForUnit, resolveManager } from '../management/domain/graph';
import { graphOn } from '../management/resolve';
import { factsMany } from '../relationships/core';
import { readAboutRelationships } from '../relationships/core/access';
import type { FactReading } from '../relationships/core/ports';
import { peopleMovement, peopleRelationship } from '../relationships/core/schema';
import { externalPartyBadge } from '../relationships/external/directory';
import {
  ASSIGNMENT_GROUP, type AssignmentFact, REPORTING_LINE_GROUP, type ReportingLineFact, WORK_SETTING_GROUP, type WorkSettingFact,
} from '../relationships/placement';
import type { UnitManagement } from './domain/chart';
import {
  type CardManager, DEFAULT_LISTED_KINDS, DIRECTORY_SCOPES, type DirectoryKind, type DirectoryScope, type ListedRelationshipFacts,
  type OptionalKind, type RestrictionPeriod, listedKinds, periodsOverlap, restrictionInForce, scopeOf,
} from './domain/listing';
import { directoryToday } from './kinds';
import { publishedProfileSources } from './ports';
import { peopleVisibilityRestriction } from './schema';

const DIRECTORY_VIEW = 'huvela.directory.view';
const RESTRICT = 'huvela.visibility.restrict';

/** Every directory read needs the Host Permission, whoever calls it (a route, a picker of another group). */
function mayBrowse(ctx: OperationContext): void {
  if (!ctx.can(DIRECTORY_VIEW)) throw new HuvelaError('no_permission', { params: { permission: DIRECTORY_VIEW } });
}

// ---------------------------------------------------------------------------------------------
// settings

/** How far the Directory reaches: the Organization (default) or the viewer's Legal Entities. */
export const directoryScopeSetting = definePeopleSetting<DirectoryScope>({
  id: 'directory.scope',
  labelKey: 'huvela.people.directory.settings.scope',
  schema: z.enum(DIRECTORY_SCOPES),
  defaultValue: 'organization',
});

/** Whether external workers (default on) and contractors (default off) are listed. */
export const listedKindsSetting = definePeopleSetting<Readonly<Record<OptionalKind, boolean>>>({
  id: 'directory.listed_kinds',
  labelKey: 'huvela.people.directory.settings.listed_kinds',
  schema: z.object({ external_worker: z.boolean(), contractor: z.boolean() }),
  defaultValue: DEFAULT_LISTED_KINDS,
});

interface Rules {
  readonly kinds: readonly DirectoryKind[];
  /** `null`: every Legal Entity. */
  readonly scope: ReadonlySet<Id> | null;
  /**
   * The viewer is linked to no Person: only the relationships their Grants reach are listed, and
   * the Grants' own Legal Entities and units are the scope, since the viewer works for no entity.
   */
  readonly grantsOnly: boolean;
}

/** The listing rules for this viewer on a date: listed kinds, the Legal Entities in scope, and whether only Grants reach. */
async function rulesFor(ctx: OperationContext, date: LocalDate): Promise<Rules> {
  mayBrowse(ctx);
  const scope = await settingValue(ctx, directoryScopeSetting);
  const optional = await settingValue(ctx, listedKindsSetting);
  const personId = await linkedPersonOf(ctx);
  const kinds = listedKinds(optional);
  if (personId === null) return { kinds, scope: null, grantsOnly: true };
  if (scope === 'organization') return { kinds, scope: null, grantsOnly: false };
  const own = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId)));
  return {
    kinds,
    scope: scopeOf(scope, own.map(row => ({ kind: row.kind, recordState: row.recordState, start: row.startDate, end: row.endDate, legalEntityId: row.legalEntityId })), date),
    grantsOnly: false,
  };
}

// ---------------------------------------------------------------------------------------------
// the allow-list layer

/**
 * A Visibility Restriction in force on a date, or today: a person hidden today stays hidden on a
 * chart of a past date, so that reading the past never shows whom the Organization protects now.
 */
function restrictedOn(ctx: OperationContext, date: LocalDate, person: AnyPgColumn): SQL {
  const today = directoryToday(ctx);
  return sql`exists (select 1 from ${peopleVisibilityRestriction} as "vr"
    where "vr"."organization_id" = ${ctx.organization.id} and "vr"."person_id" = ${person}
      and (("vr"."valid_from" <= ${date} and ("vr"."valid_to" is null or "vr"."valid_to" >= ${date}) and ("vr"."lifted_on" is null or "vr"."lifted_on" > ${date}))
        or ("vr"."valid_from" <= ${today} and ("vr"."valid_to" is null or "vr"."valid_to" >= ${today}) and ("vr"."lifted_on" is null or "vr"."lifted_on" > ${today}))))`;
}

/** Listed on the date under the rules, restriction aside (the allow-list's "who"). */
function listedWhere(ctx: OperationContext, date: LocalDate, rules: Rules): SQL {
  const conditions: (SQL | undefined)[] = [
    eq(peopleRelationship.organizationId, ctx.organization.id),
    eq(peopleRelationship.recordState, 'confirmed'),
    lte(peopleRelationship.startDate, date),
    or(isNull(peopleRelationship.endDate), sql`${peopleRelationship.endDate} >= ${date}`),
    inArray(peopleRelationship.kind, [...rules.kinds]),
    isNull(peoplePerson.mergedIntoId),
  ];
  if (rules.scope !== null) conditions.push(rules.scope.size === 0 ? sql`false` : inArray(peopleRelationship.legalEntityId, [...rules.scope]));
  return and(...conditions)!;
}

interface CoreRow {
  id: Id;
  personId: Id;
  legalEntityId: Id;
  kind: DirectoryKind;
  workEmail: string | null;
  workPhone: string | null;
  externalPartyName: string | null;
  restricted: boolean;
}

/** Listed relationships on a date, ids and kinds only (no personal field), with whether a restriction hides them. */
async function listedCore(ctx: OperationContext, date: LocalDate, rules: Rules, filter: { personIds?: readonly Id[]; relationshipIds?: readonly Id[]; words?: readonly string[] }): Promise<CoreRow[]> {
  const extra: SQL[] = [];
  if (filter.personIds) extra.push(filter.personIds.length === 0 ? sql`false` : inArray(peopleRelationship.personId, [...filter.personIds]));
  if (filter.relationshipIds) extra.push(filter.relationshipIds.length === 0 ? sql`false` : inArray(peopleRelationship.id, [...filter.relationshipIds]));
  if (filter.words && filter.words.length > 0) {
    // Names only: the stored search text never holds a civil name a social name hides.
    extra.push(sql`exists (select 1 from ${peopleCivilIdentity} where ${civilIdentityNow(date)} and ${and(...filter.words.map(word => sql`${peopleCivilIdentity.searchText} like ${`%${word}%`}`))})`);
  }
  const columns = {
    id: peopleRelationship.id,
    personId: peopleRelationship.personId,
    legalEntityId: peopleRelationship.legalEntityId,
    kind: peopleRelationship.kind,
    workEmail: peopleRelationship.workEmail,
    workPhone: peopleRelationship.workPhone,
    externalPartyName: externalPartyBadge(peopleRelationship.id, date),
    restricted: sql<boolean>`${restrictedOn(ctx, date, peopleRelationship.personId)}`,
  };
  const listed = (where?: SQL) => and(listedWhere(ctx, date, rules), ...extra, where);
  if (rules.grantsOnly) return grantedCore(ctx, columns, listed);
  const rows = await ctx.tx.select(columns).from(peopleRelationship)
    .innerJoin(peoplePerson, and(eq(peoplePerson.organizationId, peopleRelationship.organizationId), eq(peoplePerson.id, peopleRelationship.personId)))
    .where(listed())
    .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id));
  return rows.map(row => ({ ...row, kind: row.kind as DirectoryKind, restricted: row.restricted === true }));
}

/**
 * The listed relationships a viewer linked to no Person reaches through their Grants: the access
 * module filters them to the Grants' population under `huvela.directory.view`, and a row is kept
 * only when the Grant it is read under lets every card field through (the kind badge counts as a
 * card field, of class `directory`), so a Grant without the `directory` class lists nobody.
 */
async function grantedCore(ctx: OperationContext, columns: Record<string, SQL | AnyPgColumn>, listed: (where: SQL) => SQL | undefined): Promise<CoreRow[]> {
  interface Row {
    id: Id;
    personId: Id;
    legalEntityId: Id;
    kind: string;
    workEmail: string | null;
    workPhone: string | null;
    restricted: boolean;
  }
  const rows = await readAboutRelationships<Row>(ctx, {
    capability: DIRECTORY_VIEW,
    tables: peopleRelationship,
    fields: { kind: ['directory'] },
    describe: { purpose: 'directory' },
    query: ({ where, select }) => ctx.tx.select({ ...columns, ...select }).from(peopleRelationship)
      .innerJoin(peoplePerson, and(eq(peoplePerson.organizationId, peopleRelationship.organizationId), eq(peoplePerson.id, peopleRelationship.personId)))
      .where(listed(where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<Row[]>,
  });
  return rows.flatMap((row) => {
    if (row.accessHidden.length > 0 || row.personId === undefined || row.legalEntityId === undefined || row.kind === undefined) return [];
    return [{
      id: row.id,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      kind: row.kind as DirectoryKind,
      workEmail: row.workEmail ?? null,
      workPhone: row.workPhone ?? null,
      externalPartyName: null,
      restricted: row.restricted === true,
    }];
  });
}

// ---------------------------------------------------------------------------------------------
// placement, managers and labels

interface Placement {
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly establishmentId: Id | null;
  readonly workLocationId: Id | null;
  readonly dottedLineManagerIds: readonly Id[];
}

/** A fact group's value on the date, or `null` when nothing is known (before a cutover, a group not called for). */
function knownValue<V>(reading: FactReading | undefined): Partial<V> | null {
  return reading?.state === 'known' && typeof reading.value === 'object' && reading.value !== null ? reading.value as Partial<V> : null;
}

/** Where each relationship sits on a date: the Assignment, Work Setting and Reporting Line fact groups of the placement group. */
async function placementsOf(ctx: OperationContext, ids: readonly Id[], date: LocalDate): Promise<Map<Id, Placement>> {
  const out = new Map<Id, Placement>();
  if (ids.length === 0) return out;
  const facts = await factsMany(ctx, { relationshipIds: ids, date, groups: [ASSIGNMENT_GROUP, WORK_SETTING_GROUP, REPORTING_LINE_GROUP] });
  for (const id of ids) {
    const groups: Readonly<Record<string, FactReading>> = facts.get(id)?.groups ?? {};
    const assignment = knownValue<AssignmentFact>(groups[ASSIGNMENT_GROUP]);
    const setting = knownValue<WorkSettingFact>(groups[WORK_SETTING_GROUP]);
    const line = knownValue<ReportingLineFact>(groups[REPORTING_LINE_GROUP]);
    out.set(id, {
      unitId: assignment?.unitId ?? null,
      jobId: assignment?.jobId ?? null,
      establishmentId: setting?.establishmentId ?? null,
      workLocationId: setting?.workLocationId ?? null,
      dottedLineManagerIds: line?.dottedLineIds ?? [],
    });
  }
  return out;
}

/** Who manages whom on one date, loaded once per read: the management group's graph. */
interface Management {
  /** The line manager of a relationship, how it was found and the substantive holder. */
  managerOf(relationshipId: Id): Resolution;
  /** A unit's substantive head, who acts for it, and whom a vacant headship resolves to. */
  unit(unitId: Id): UnitManagement;
}

async function managementOn(ctx: OperationContext, date: LocalDate): Promise<Management> {
  const graph = await graphOn(ctx, date);
  const acting = graph.appointments.filter(item => item.role === 'acting' && appointmentInForce(item, date) && graph.relationships.has(item.relationshipId));
  return {
    managerOf: relationshipId => resolveManager(graph, relationshipId),
    unit: (unitId) => {
      const head = headOf(graph, unitId);
      const actingId = acting.find(item => item.unitId === unitId)?.relationshipId
        ?? (head === null ? undefined : acting.find(item => item.coveredRelationshipId === head)?.relationshipId)
        ?? null;
      return { head, acting: actingId, inherited: head === null && actingId === null ? resolveForUnit(graph, unitId).relationshipId : null };
    },
  };
}

/** The city each Establishment and Work Location is in, on a date. */
async function citiesOn(ctx: OperationContext, date: LocalDate): Promise<{ establishments: Map<Id, string>; workLocations: Map<Id, string> }> {
  const [establishments, locations] = await Promise.all([listEstablishments(ctx, { on: date, includeInactive: true }), listWorkLocations(ctx, { includeInactive: true })]);
  return {
    establishments: new Map(establishments.flatMap(item => (item.attributes?.address?.city ? [[item.id, item.attributes.address.city] as const] : []))),
    workLocations: new Map(locations.flatMap(item => (item.address?.city ? [[item.id, item.address.city] as const] : []))),
  };
}

// ---------------------------------------------------------------------------------------------
// the snapshot

/** One relationship as the Directory knows it on a date: the card's facts and what the chart and search need. */
export interface ListedRelationship extends ListedRelationshipFacts {
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly jobId: Id | null;
  readonly dottedLineManagerIds: readonly Id[];
}

/** One Person as the Directory lists them on a date. */
export interface ListedPerson {
  readonly personId: Id;
  readonly name: string;
  readonly initials: string;
  /** Searchable, never shown: the formal name (a social name, never a hidden civil name). */
  readonly formalName: string;
  readonly sortName: string;
  readonly relationships: readonly ListedRelationship[];
  readonly published: Readonly<Record<string, unknown>> | null;
}

/** A restricted relationship as the chart keeps it: where its placeholder goes, and nothing about the person. */
export interface Placeholder {
  readonly relationshipId: Id;
  readonly unitId: Id | null;
}

export interface DirectorySnapshot {
  readonly date: LocalDate;
  /**
   * Whether the viewer is linked to a Person. An unlinked viewer sees only whom their Grants reach;
   * the screens say so when that is nobody.
   */
  readonly viewerLinked: boolean;
  readonly people: readonly ListedPerson[];
  /** The listed relationships by id, for the chart. */
  readonly relationships: ReadonlyMap<Id, ListedRelationship>;
  /** Restricted relationships that would otherwise be listed: placeholders for the chart, never in a list. */
  readonly placeholders: ReadonlyMap<Id, Placeholder>;
  /** A unit's substantive head, who acts for it and whom a vacant headship resolves to, on the date (relationship ids). */
  unitManagement(unitId: Id): UnitManagement;
  /**
   * Whom each listed relationship, and each placeholder, reports to on the date: that manager's
   * relationship id when they are listed or a placeholder too, otherwise `null`.
   */
  readonly reportsTo: ReadonlyMap<Id, Id | null>;
}

export interface DirectoryAtInput {
  readonly date: LocalDate;
  /** Only these Persons (a card); default every listed Person. */
  readonly personIds?: readonly Id[];
  /** Only Persons whose names contain every word (a typeahead); folded. */
  readonly nameWords?: readonly string[];
  /** Whether restricted relationships are kept as placeholders (the chart). */
  readonly placeholders?: boolean;
}

/**
 * `directory_at(date)`: the listed Persons and their in-scope relationships with every card fact,
 * through both layers. A manager is shown when the viewer may see them in the Directory too, a
 * placeholder when a restriction hides them, and not at all otherwise.
 */
export async function directoryAt(ctx: OperationContext, input: DirectoryAtInput): Promise<DirectorySnapshot> {
  const date = input.date;
  const rules = await rulesFor(ctx, date);
  const core = await listedCore(ctx, date, rules, {
    ...(input.personIds ? { personIds: input.personIds } : {}),
    ...(input.nameWords ? { words: input.nameWords } : {}),
  });
  const visible = new Map(core.filter(row => !row.restricted).map(row => [row.id, row]));
  const visibleIds = [...visible.keys()];
  const restrictedIds = input.placeholders ? core.filter(row => row.restricted).map(row => row.id) : [];

  const [placements, management] = await Promise.all([placementsOf(ctx, [...visibleIds, ...restrictedIds], date), managementOn(ctx, date)]);
  const managers = new Map(visibleIds.map(id => [id, management.managerOf(id)]));
  const restrictedSet = new Set(restrictedIds);
  const reportsTo = new Map<Id, Id | null>();
  for (const id of [...visibleIds, ...restrictedIds]) {
    const manager = (managers.get(id) ?? management.managerOf(id)).relationshipId;
    reportsTo.set(id, manager !== null && (visible.has(manager) || restrictedSet.has(manager)) ? manager : null);
  }

  // Managers: shown when they are listed for the viewer too (a second pass through the allow-list), a placeholder when restricted.
  const managerIds = [...new Set([...managers.values()].map(item => item.relationshipId).filter((id): id is Id => id !== null && !visible.has(id)))];
  const managerCore = managerIds.length === 0 ? [] : await listedCore(ctx, date, rules, { relationshipIds: managerIds });
  const managerPerson = new Map<Id, Id | 'restricted'>([...visible.values()].map(row => [row.id, row.personId]));
  for (const row of managerCore) managerPerson.set(row.id, row.restricted ? 'restricted' : row.personId);

  const listedPersonIds = [...new Set([...visible.values()].map(row => row.personId))];
  const personIds = [...new Set([...listedPersonIds, ...[...managerPerson.values()].filter((value): value is Id => value !== 'restricted')])];
  const [everyday, initials, formal, sort, published] = await Promise.all([
    displayNames(ctx, { personIds, purpose: 'everyday' }),
    displayNames(ctx, { personIds, purpose: 'initials' }),
    displayNames(ctx, { personIds, purpose: 'formal' }),
    displayNames(ctx, { personIds, purpose: 'sort' }),
    publishedOf(ctx, listedPersonIds),
  ]);

  const unitIds = [...new Set([...placements.values()].map(item => item.unitId).filter((id): id is Id => id !== null))];
  const jobIds = [...new Set([...placements.values()].map(item => item.jobId).filter((id): id is Id => id !== null))];
  const [structure, cities, entities] = await Promise.all([
    resolveStructure(ctx, { on: date, unitIds, jobIds }),
    citiesOn(ctx, date),
    listLegalEntities(ctx, { includeInactive: true }),
  ]);
  const entityName = new Map(entities.map(entity => [entity.id, entity.displayName]));

  const manager = (facts: Resolution): CardManager | null => {
    if (facts.relationshipId === null) return null;
    const person = managerPerson.get(facts.relationshipId);
    if (person === undefined) return null;
    if (person === 'restricted') return { kind: 'restricted' };
    const name = everyday.get(person);
    return name ? { kind: 'person', personId: person, name, initials: initials.get(person) ?? '' } : null;
  };

  const relationships = new Map<Id, ListedRelationship>();
  for (const row of visible.values()) {
    const id = row.id;
    const placement = placements.get(id);
    const facts = managers.get(id) ?? NO_MANAGER;
    const unitId = placement?.unitId ?? null;
    const jobId = placement?.jobId ?? null;
    const city = (placement?.workLocationId ? cities.workLocations.get(placement.workLocationId) : undefined)
      ?? (placement?.establishmentId ? cities.establishments.get(placement.establishmentId) : undefined)
      ?? null;
    relationships.set(id, {
      relationshipId: id,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      kind: row.kind,
      legalEntityName: entityName.get(row.legalEntityId) ?? '',
      jobId,
      jobTitle: jobId ? structure.jobs[jobId]?.label ?? null : null,
      unitId,
      unitName: unitId ? structure.units[unitId]?.label ?? null : null,
      manager: manager(facts),
      dottedLineManagerIds: placement?.dottedLineManagerIds ?? [],
      workEmail: row.workEmail,
      workPhone: row.workPhone,
      workCity: city,
      externalPartyName: row.externalPartyName,
    });
  }

  const byPerson = new Map<Id, ListedRelationship[]>();
  for (const item of relationships.values()) byPerson.set(item.personId, [...(byPerson.get(item.personId) ?? []), item]);
  const listed: ListedPerson[] = [];
  for (const [personId, own] of byPerson) {
    const name = everyday.get(personId);
    if (!name) continue;
    listed.push({
      personId,
      name,
      initials: initials.get(personId) ?? '',
      formalName: formal.get(personId) ?? name,
      sortName: sort.get(personId) ?? name,
      relationships: own,
      published: published.get(personId) ?? null,
    });
  }
  listed.sort((a, b) => a.sortName.localeCompare(b.sortName, 'pt-BR') || (a.personId < b.personId ? -1 : 1));

  const placeholders = new Map<Id, Placeholder>(restrictedIds.map(id => [id, { relationshipId: id, unitId: placements.get(id)?.unitId ?? null }]));
  return { date, viewerLinked: !rules.grantsOnly, people: listed, relationships, placeholders, unitManagement: unitId => management.unit(unitId), reportsTo };
}

/** The opt-in fields each Person published, from the registered sources. */
async function publishedOf(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, Readonly<Record<string, unknown>>>> {
  const out = new Map<Id, Readonly<Record<string, unknown>>>();
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return out;
  for (const source of publishedProfileSources()) {
    for (const [id, fields] of await source.published(ctx, { personIds: ids })) if (!out.has(id)) out.set(id, fields);
  }
  return out;
}

/** The current Directory population, without constructing cards, for shared person summaries. */
export async function directoryVisiblePeople(ctx: OperationContext, personIds: readonly Id[]): Promise<readonly Id[]> {
  if (personIds.length === 0 || !ctx.can(DIRECTORY_VIEW)) return [];
  const date = directoryToday(ctx);
  const core = await listedCore(ctx, date, await rulesFor(ctx, date), { personIds });
  return [...new Set(core.filter(row => !row.restricted).map(row => row.personId))];
}

/** Photo URLs only for people the viewer may currently open in the Directory. */
export async function directoryPhotoUrls(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  const fields = await publishedOf(ctx, await directoryVisiblePeople(ctx, personIds));
  const urls = new Map<Id, string>();
  for (const [id, profile] of fields) {
    if (typeof profile.photoUrl === 'string') urls.set(id, profile.photoUrl);
  }
  return urls;
}

/** The folded text a search matches against: names (never a hidden civil name), Job titles and units. */
export function searchableOf(person: ListedPerson): (string | null)[] {
  return [person.name, person.formalName, ...person.relationships.flatMap(item => [item.jobTitle, item.unitName])];
}

// ---------------------------------------------------------------------------------------------
// the chart's structure

/**
 * The unit tree on the snapshot's date, cut to the viewer's scope: units of another Legal Entity
 * are left out under the Legal Entity scope. A viewer linked to no Person gets only the units where
 * someone they reach (or a placeholder of theirs) sits, with the units above them so the tree holds
 * together; with nobody reached, no unit at all.
 */
export async function chartUnits(ctx: OperationContext, snapshot: DirectorySnapshot): Promise<{ readonly units: readonly UnitNode[]; readonly changes: readonly TreeChange[] }> {
  const rules = await rulesFor(ctx, snapshot.date);
  const tree = await unitTree(ctx, { on: snapshot.date });
  const { changes } = tree;
  if (rules.grantsOnly) {
    const byId = new Map(tree.units.map(unit => [unit.id, unit]));
    const kept = new Set<Id>();
    const occupied = [...snapshot.relationships.values(), ...snapshot.placeholders.values()].map(item => item.unitId);
    for (const unitId of occupied) {
      let unit = unitId === null ? undefined : byId.get(unitId);
      while (unit && !kept.has(unit.id)) {
        kept.add(unit.id);
        unit = unit.parentId === null ? undefined : byId.get(unit.parentId);
      }
    }
    return { units: tree.units.filter(unit => kept.has(unit.id)), changes };
  }
  if (rules.scope === null) return { units: tree.units, changes };
  return { units: tree.units.filter(unit => unit.legalEntityId === null || rules.scope!.has(unit.legalEntityId)), changes };
}

// ---------------------------------------------------------------------------------------------
// the incoming card (ADR 0016 item 6)

/** How far ahead an incoming card shows. */
const INCOMING_DAYS = 120;

export interface IncomingFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly initials: string;
  readonly jobTitle: string | null;
  readonly startDate: LocalDate;
  readonly kind: 'hire' | 'transfer';
}

/**
 * The people about to join the viewer's team: an applied hire (a confirmed relationship that has
 * not started) or an applied transfer or reporting change with a later effective date, whose manager
 * on that date is one of the viewer's own relationships and is not today. Name, Job and start date,
 * nothing else; a restricted person is never shown.
 */
export async function incomingFor(ctx: OperationContext, today: LocalDate): Promise<IncomingFacts[]> {
  mayBrowse(ctx);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const own = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      eq(peopleRelationship.recordState, 'confirmed'),
      lte(peopleRelationship.startDate, today),
      or(isNull(peopleRelationship.endDate), sql`${peopleRelationship.endDate} >= ${today}`),
    ));
  const mine = new Set(own.map(row => row.id));
  if (mine.size === 0) return [];
  const horizon = LocalDate.addDays(today, INCOMING_DAYS);

  const hires = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, start: peopleRelationship.startDate })
    .from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.recordState, 'confirmed'),
      gt(peopleRelationship.startDate, today),
      lte(peopleRelationship.startDate, horizon),
      sql`not ${restrictedOn(ctx, today, peopleRelationship.personId)}`,
    ));
  const moves = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, effective: peopleMovement.effectiveDate })
    .from(peopleMovement)
    .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleMovement.organizationId), eq(peopleRelationship.id, peopleMovement.relationshipId)))
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      eq(peopleMovement.state, 'applied'),
      inArray(peopleMovement.type, ['transfer', 'reporting_change']),
      gt(peopleMovement.effectiveDate, today),
      lte(peopleMovement.effectiveDate, horizon),
      lte(peopleRelationship.startDate, today),
      sql`not ${restrictedOn(ctx, today, peopleRelationship.personId)}`,
    ))
    .orderBy(asc(peopleMovement.effectiveDate));

  const candidates: { id: Id; personId: Id; date: LocalDate; kind: 'hire' | 'transfer' }[] = [
    ...hires.map(row => ({ id: row.id, personId: row.personId, date: row.start, kind: 'hire' as const })),
    ...moves.map(row => ({ id: row.id, personId: row.personId, date: row.effective, kind: 'transfer' as const })),
  ];
  // One graph per date asked: a future date is the one place authority-free facts of a later day are read (ADR 0016 item 6).
  const graphs = new Map<LocalDate, Promise<Management>>();
  const managementOnDate = (date: LocalDate) => {
    if (!graphs.has(date)) graphs.set(date, managementOn(ctx, date));
    return graphs.get(date)!;
  };
  const found: { id: Id; personId: Id; date: LocalDate; kind: 'hire' | 'transfer' }[] = [];
  for (const candidate of candidates) {
    if (found.some(item => item.id === candidate.id)) continue;
    const then = (await managementOnDate(candidate.date)).managerOf(candidate.id);
    if (then.relationshipId === null || !mine.has(then.relationshipId)) continue;
    if (candidate.kind === 'transfer') {
      const now = (await managementOnDate(today)).managerOf(candidate.id);
      if (now.relationshipId !== null && mine.has(now.relationshipId)) continue;
    }
    // A restriction that starts by the first day hides the card too.
    if ((await restrictedPersons(ctx, [candidate.personId], candidate.date)).has(candidate.personId)) continue;
    found.push(candidate);
  }
  if (found.length === 0) return [];
  const personIds = found.map(item => item.personId);
  const [everyday, initials] = await Promise.all([displayNames(ctx, { personIds, purpose: 'everyday' }), displayNames(ctx, { personIds, purpose: 'initials' })]);
  const out: IncomingFacts[] = [];
  for (const item of found) {
    const placement = (await placementsOf(ctx, [item.id], item.date)).get(item.id);
    const jobId = placement?.jobId ?? null;
    const structure = jobId ? await resolveStructure(ctx, { on: item.date, jobIds: [jobId] }) : null;
    const name = everyday.get(item.personId);
    if (!name) continue;
    out.push({
      relationshipId: item.id,
      personId: item.personId,
      name,
      initials: initials.get(item.personId) ?? '',
      jobTitle: jobId && structure ? structure.jobs[jobId]?.label ?? null : null,
      startDate: item.date,
      kind: item.kind,
    });
  }
  return out.sort((a, b) => LocalDate.compare(a.startDate, b.startDate) || a.name.localeCompare(b.name, 'pt-BR'));
}

// ---------------------------------------------------------------------------------------------
// Visibility Restrictions

export type RestrictionRow = typeof peopleVisibilityRestriction.$inferSelect;

const periodOf = (row: RestrictionRow): RestrictionPeriod => ({ validFrom: row.validFrom, validTo: row.validTo, liftedOn: row.liftedOn });

/** Before a write about a Person's visibility: `huvela.visibility.restrict` through one of the Person's reach rows (never about oneself). */
export async function authorizeRestriction(ctx: OperationContext, personId: Id): Promise<void> {
  await authorizeAboutPerson(ctx, { capability: RESTRICT, personId, classes: ['directory', 'personal_identity'] });
}

/** Whether the Person exists in this Organization. */
export async function personExists(ctx: OperationContext, personId: Id): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId)))
    .limit(1);
  return row !== undefined;
}

/** A restriction row, locked for a write when asked. */
export async function findRestriction(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RestrictionRow | null> {
  const query = ctx.tx.select().from(peopleVisibilityRestriction)
    .where(and(eq(peopleVisibilityRestriction.organizationId, ctx.organization.id), eq(peopleVisibilityRestriction.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Whether a new period overlaps a restriction the Person already has. */
export async function overlapsExisting(ctx: OperationContext, personId: Id, period: RestrictionPeriod): Promise<boolean> {
  const rows = await ctx.tx.select().from(peopleVisibilityRestriction)
    .where(and(eq(peopleVisibilityRestriction.organizationId, ctx.organization.id), eq(peopleVisibilityRestriction.personId, personId)));
  return rows.some(row => periodsOverlap(periodOf(row), period));
}

/** Writes a new restriction. The caller authorized it and checked the period. */
export async function insertRestriction(ctx: CommandContext, input: { id?: Id; personId: Id; reason: string; validFrom: LocalDate; validTo: LocalDate | null; setBy: string }): Promise<RestrictionRow> {
  const [row] = await ctx.tx.insert(peopleVisibilityRestriction).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    personId: input.personId,
    reason: input.reason,
    validFrom: input.validFrom,
    validTo: input.validTo,
    setBy: input.setBy,
  }).returning();
  return row!;
}

/** Records the lift of a restriction. The caller authorized it and checked the date. */
export async function liftRestrictionRow(ctx: CommandContext, row: RestrictionRow, input: { on: LocalDate; reason: string | null; liftedBy: string }): Promise<RestrictionRow> {
  const [changed] = await ctx.tx.update(peopleVisibilityRestriction).set({
    liftedOn: input.on,
    liftedAt: ctx.clock.now(),
    liftedBy: input.liftedBy,
    liftReason: input.reason,
    version: sql`${peopleVisibilityRestriction.version} + 1`,
  }).where(eq(peopleVisibilityRestriction.id, row.id)).returning();
  return changed!;
}

export interface RestrictionRead {
  readonly id: Id;
  readonly personId: Id;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly liftedOn: LocalDate | null;
  /** `null` when the reader lacks `personal_identity`. */
  readonly reason: string | null;
  readonly liftReason: string | null;
  readonly setBy: string | null;
  readonly liftedBy: string | null;
  readonly createdAt: string;
  readonly version: number;
}

/** A Person's restrictions, newest first, through the access module under `huvela.visibility.restrict`. */
export async function restrictionsOf(ctx: OperationContext, personId: Id): Promise<RestrictionRead[]> {
  interface Row {
    id: Id;
    restrictionId: Id;
    validFrom: LocalDate;
    validTo: LocalDate | null;
    liftedOn: LocalDate | null;
    reason: string;
    liftReason: string | null;
    setBy: string;
    liftedBy: string | null;
    createdAt: string;
    version: number;
  }
  const rows = await readAboutPersons<Row>(ctx, {
    capability: RESTRICT,
    tables: peopleVisibilityRestriction,
    describe: { purpose: 'visibility_restriction' },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      restrictionId: peopleVisibilityRestriction.id,
      validFrom: peopleVisibilityRestriction.validFrom,
      validTo: peopleVisibilityRestriction.validTo,
      liftedOn: peopleVisibilityRestriction.liftedOn,
      reason: peopleVisibilityRestriction.reason,
      liftReason: peopleVisibilityRestriction.liftReason,
      setBy: peopleVisibilityRestriction.setBy,
      liftedBy: peopleVisibilityRestriction.liftedBy,
      createdAt: peopleVisibilityRestriction.createdAt,
      version: peopleVisibilityRestriction.version,
      ...access,
    }).from(peoplePerson)
      .innerJoin(peopleVisibilityRestriction, and(eq(peopleVisibilityRestriction.organizationId, peoplePerson.organizationId), eq(peopleVisibilityRestriction.personId, peoplePerson.id)))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId), reached))
      .orderBy(desc(peopleVisibilityRestriction.validFrom), desc(peopleVisibilityRestriction.createdAt)) as unknown as Promise<Row[]>,
  });
  return rows.flatMap((row) => {
    if (row.restrictionId === undefined || row.validFrom === undefined || row.version === undefined) return [];
    return [{
      id: row.restrictionId,
      personId: row.id,
      validFrom: row.validFrom,
      validTo: row.validTo ?? null,
      liftedOn: row.liftedOn ?? null,
      reason: row.reason ?? null,
      liftReason: row.liftReason ?? null,
      setBy: row.setBy ?? null,
      liftedBy: row.liftedBy ?? null,
      createdAt: String(row.createdAt ?? ''),
      version: row.version,
    }];
  });
}

/** The Persons among `personIds` under a Visibility Restriction in force on a date. */
export async function restrictedPersons(ctx: OperationContext, personIds: readonly Id[], date: LocalDate): Promise<Set<Id>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Set();
  const rows = await ctx.tx.select().from(peopleVisibilityRestriction)
    .where(and(eq(peopleVisibilityRestriction.organizationId, ctx.organization.id), inArray(peopleVisibilityRestriction.personId, ids)));
  return new Set(rows.filter(row => restrictionInForce(periodOf(row), date)).map(row => row.personId));
}

/**
 * The name veil for screens that show a Person outside the Directory (a chip, a list of
 * approvers): the Persons among `personIds` under a restriction today whom the viewer neither is
 * nor reaches under `huvela.people.view`. Those screens show the restriction placeholder instead of
 * the name.
 */
export async function veiledPersons(ctx: OperationContext, personIds: readonly Id[], today: LocalDate): Promise<Set<Id>> {
  const restricted = await restrictedPersons(ctx, personIds, today);
  if (restricted.size === 0) return restricted;
  const self = await linkedPersonOf(ctx);
  if (self !== null) restricted.delete(self);
  if (restricted.size === 0) return restricted;
  let reached: SQL;
  try {
    reached = await personPopulation(ctx, 'huvela.people.view');
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_permission') return restricted;
    throw error;
  }
  const visible = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), inArray(peoplePerson.id, [...restricted]), reached));
  for (const row of visible) restricted.delete(row.id);
  return restricted;
}

// ---------------------------------------------------------------------------------------------
// privacy handlers

/** What Huvela holds about a Person's visibility: the restriction periods and reasons (who set them is another person's data and is left out). */
export async function exportRestrictions(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(peopleVisibilityRestriction)
    .where(and(eq(peopleVisibilityRestriction.organizationId, ctx.organization.id), eq(peopleVisibilityRestriction.personId, personId)))
    .orderBy(asc(peopleVisibilityRestriction.validFrom));
  return rows.map(row => ({ validFrom: row.validFrom, validTo: row.validTo, liftedOn: row.liftedOn, reason: row.reason, liftReason: row.liftReason }));
}

/** Deletes a Person's restrictions on disposal: they are Person-level, so whichever record is disposed of. */
export async function eraseRestrictions(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleVisibilityRestriction)
    .where(and(eq(peopleVisibilityRestriction.organizationId, ctx.organization.id), eq(peopleVisibilityRestriction.personId, personId)));
}
