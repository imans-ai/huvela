/**
 * Audiences (ADR 0140): definitions and their versions, Named Audiences, and the evaluation of a
 * version on a date in SQL (`audienceWhere`) and in memory (`audienceMatches`, `snapshotAudience`,
 * `explainAudience`, `previewAudience`), with the same answers because both are written over the
 * people port's Relationship Predicates.
 *
 * An Audience addresses; it never authorises. Nothing here reads a Visibility Restriction (a
 * restricted person still receives what is addressed to them) or decides a right or a duty: a
 * consumer stores who was invited or obliged, and nothing re-evaluates an Audience to decide who
 * owed something.
 */
import { createHash } from 'node:crypto';
import { type SQL, and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type AnyPgColumn, pgTable, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import { population } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import { type RelationshipFacts, people, relationshipFacts, relationshipMatches, relationshipWhere } from '../people-port';
import { type LocalDate, TimeZone, today } from '../time';
import {
  type AudienceDefinition, type ExclusionMatch, type GroupMatch, type PersonVerdict, byPerson, definitionText, evaluatePerson, relationshipIsMember,
} from './domain/definition';
import { type BreakdownCell, PREVIEW_MINIMUM, type PreviewDimension, breakdownCells } from './domain/preview';
import { parseAudienceDefinition } from './definitions';
import { type PersonRole, audienceDefinition, audienceVersion, audienceVersionPerson } from './schema';

export const audienceKind = defineSubjectKind('audience');

/** The Host Permission for authoring: defining, saving and previewing Audiences. */
export const AUDIENCES_USE = 'huvela.audiences.use';

/** The folder the module's own Named Audiences are owned by. */
const OWN = 'audience';
const OWNER = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** How many names a preview lists at most. */
export const PREVIEW_NAMES = 50;

type AudienceRow = typeof audienceDefinition.$inferSelect;
type VersionRow = typeof audienceVersion.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** What a consumer stores: the version it used, and how to show which Audience that was. */
export interface AudienceVersionRef {
  readonly audienceId: Id;
  /** The version's id, what a consumer stores. */
  readonly version: Id;
  readonly number: number;
  readonly hash: string;
}

/** A Named Audience in a list. */
export interface NamedAudienceView {
  readonly id: Id;
  readonly name: string;
  readonly latestVersion: Id;
  readonly latestNumber: number;
  readonly archivedAt: string | null;
  /** For `If-Match`. */
  readonly version: number;
}

export interface NamedAudiencesView {
  readonly items: readonly NamedAudienceView[];
}

/** A listed or excluded Person, named only inside the viewer's Grant population for authoring. */
export interface AudiencePersonView {
  readonly personId: Id;
  /** `null` outside the viewer's cover. */
  readonly name: string | null;
}

/** One version as a summary shows it. */
export interface AudienceDescription {
  readonly audienceId: Id;
  readonly version: Id;
  readonly number: number;
  /** The Named Audience's name, if it is one. */
  readonly name: string | null;
  /** Whether a newer version of the same Audience exists. */
  readonly superseded: boolean;
  readonly groups: AudienceDefinition['groups'];
  readonly persons: readonly AudiencePersonView[];
  readonly exclusions: { readonly groups: AudienceDefinition['groups']; readonly persons: readonly AudiencePersonView[] };
  readonly hash: string;
}

/** Why a Person is or is not in an Audience on a date. */
export interface AudienceExplanation {
  readonly version: Id;
  readonly personId: Id;
  readonly on: LocalDate;
  readonly matches: boolean;
  /** Each group a relationship in force matched, with its criteria. */
  readonly included: readonly GroupMatch[];
  readonly listed: boolean;
  /** What leaves the Person out, which wins over everything else. */
  readonly excluded: readonly ExclusionMatch[];
  /** The relationships that make the Person a member. */
  readonly through: readonly Id[];
  /** `no_relationship` when the Person holds no relationship in force on the date. */
  readonly reason: 'member' | 'excluded' | 'no_group' | 'no_relationship';
}

/** A preview for an author: the total, one breakdown, and names inside the author's cover. */
export interface AudiencePreview {
  readonly on: LocalDate;
  readonly total: number;
  readonly by: PreviewDimension | null;
  /** The breakdown's cells (`count` is `null` for a hidden cell). */
  readonly cells: readonly BreakdownCell[];
  /** Cells under this are shown as "fewer than" it. */
  readonly minimum: number;
  /** Members inside the author's Grant population, by sort name, at most `PREVIEW_NAMES`. */
  readonly names: readonly AudiencePersonView[];
  /** How many members inside the cover are not in `names`. */
  readonly moreNames: number;
  /** How many members are outside the author's cover, and so never named. */
  readonly outsideCover: number;
}

// ---------------------------------------------------------------------------------------------
// Reading versions

/** A version and its definition. */
interface LoadedVersion {
  readonly row: VersionRow;
  readonly audience: AudienceRow;
  readonly definition: AudienceDefinition;
}

function notFound(subject: 'audience' | 'audience_version'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `audience: no ${subject}` });
}

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.audience.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `audience: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

async function loadVersion(ctx: OperationContext, versionId: Id): Promise<LoadedVersion> {
  const organization = ctx.organization.id;
  const [row] = await ctx.tx.select().from(audienceVersion).where(and(eq(audienceVersion.organizationId, organization), eq(audienceVersion.id, versionId)));
  if (!row) throw notFound('audience_version');
  const [owner] = await ctx.tx.select().from(audienceDefinition).where(and(eq(audienceDefinition.organizationId, organization), eq(audienceDefinition.id, row.audienceId)));
  const persons = await ctx.tx.select({ personId: audienceVersionPerson.personId, role: audienceVersionPerson.role }).from(audienceVersionPerson)
    .where(and(eq(audienceVersionPerson.organizationId, organization), eq(audienceVersionPerson.versionId, row.id)))
    .orderBy(asc(audienceVersionPerson.personId));
  const of = (role: PersonRole) => persons.filter(person => person.role === role).map(person => person.personId);
  return {
    row,
    audience: owner!,
    definition: {
      groups: row.definition.groups,
      persons: of('listed'),
      exclusions: { groups: row.definition.exclusionGroups, persons: of('excluded') },
    },
  };
}

const utcToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

const hashOf = (definition: AudienceDefinition): string => createHash('sha256').update(definitionText(definition), 'utf8').digest('hex');

// ---------------------------------------------------------------------------------------------
// Evaluation

/** A member on a date: the verdict and the facts of the relationships that make them one. */
interface Member {
  readonly personId: Id;
  readonly facts: readonly RelationshipFacts[];
}

/**
 * Every member of a definition on a date. The candidates are the Persons with a relationship that
 * matches an inclusion group, and the listed Persons; each is then decided in memory from the facts
 * of all their relationships in force, so that exclusions see every relationship.
 */
async function membersOn(ctx: OperationContext, definition: AudienceDefinition, on: LocalDate): Promise<Member[]> {
  const candidates = new Set<Id>(definition.persons);
  for (const group of definition.groups) {
    for (const item of await relationshipFacts(ctx, { on, predicates: group })) candidates.add(item.personId);
  }
  if (candidates.size === 0) return [];
  const facts = byPerson(await relationshipFacts(ctx, { on, personIds: [...candidates].sort() }));
  const members: Member[] = [];
  for (const [personId, rows] of [...facts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const verdict = evaluatePerson(definition, { personId, facts: rows }, on, relationshipMatches);
    if (verdict.matches) members.push({ personId, facts: rows.filter(row => verdict.through.includes(row.relationshipId)) });
  }
  return members;
}

/**
 * The condition, on a column of Person ids, that holds for exactly the members of a version on
 * `on`: for a consumer's query (`where`). Agrees with `audienceMatches` and `snapshotAudience`.
 */
export async function audienceWhere(ctx: OperationContext, input: { version: Id; on: LocalDate; column: AnyPgColumn }): Promise<SQL> {
  const { definition } = await loadVersion(ctx, input.version);
  const { on, column } = input;
  const holds = (predicates: AudienceDefinition['groups'][number]) => relationshipWhere(ctx, { predicates, on, column, subject: 'person' });
  const include: SQL[] = [];
  for (const group of definition.groups) include.push(await holds(group));
  if (definition.persons.length > 0) include.push(sql`(${inArray(column, [...definition.persons])} and ${await holds([])})`);
  if (include.length === 0) return sql`false`;
  const exclude: SQL[] = [];
  for (const group of definition.exclusions.groups) exclude.push(await holds(group));
  if (definition.exclusions.persons.length > 0) exclude.push(inArray(column, [...definition.exclusions.persons]));
  const included = sql`(${sql.join(include, sql` or `)})`;
  if (exclude.length === 0) return included;
  return sql`(${included} and not coalesce((${sql.join(exclude, sql` or `)}), false))`;
}

/**
 * Whether a Person, or the Person of a relationship through that relationship, is a member of a
 * version on `on`. For a relationship: it matches a group, or its Person is listed, and the Person
 * is not excluded; a relationship not in force on `on` is no member.
 */
export const audienceMatches = defineQuery(
  'audience.matches',
  async (ctx, input: { version: Id; on: LocalDate } & ({ personId: Id } | { relationshipId: Id })): Promise<boolean> => {
    const { definition } = await loadVersion(ctx, input.version);
    if ('personId' in input) {
      const facts = await relationshipFacts(ctx, { on: input.on, personIds: [input.personId] });
      return evaluatePerson(definition, { personId: input.personId, facts }, input.on, relationshipMatches).matches;
    }
    const [own] = await relationshipFacts(ctx, { on: input.on, relationshipIds: [input.relationshipId] });
    if (!own) return false;
    const facts = await relationshipFacts(ctx, { on: input.on, personIds: [own.personId] });
    return relationshipIsMember(evaluatePerson(definition, { personId: own.personId, facts }, input.on, relationshipMatches), input.relationshipId);
  },
);

/**
 * The members of a version on `on`, as Person ids in a stable order: what a consumer stores as who
 * was invited or obliged (a Read Confirmation Request per addressed Person at publication).
 */
export const snapshotAudience = defineQuery('audience.snapshot', async (ctx, input: { version: Id; on: LocalDate }): Promise<readonly Id[]> => {
  const { definition } = await loadVersion(ctx, input.version);
  return (await membersOn(ctx, definition, input.on)).map(member => member.personId);
});

function reasonOf(verdict: PersonVerdict): AudienceExplanation['reason'] {
  if (verdict.matches) return 'member';
  if (verdict.excluded.length > 0) return 'excluded';
  return verdict.inForce ? 'no_group' : 'no_relationship';
}

/** Why a Person is or is not a member of a version on a date (default today, UTC). */
export const explainAudience = defineQuery('audience.explain', async (ctx, input: { version: Id; personId: Id; on?: LocalDate | null }): Promise<AudienceExplanation> => {
  const { definition } = await loadVersion(ctx, input.version);
  const on = input.on ?? utcToday(ctx);
  const facts = await relationshipFacts(ctx, { on, personIds: [input.personId] });
  const verdict = evaluatePerson(definition, { personId: input.personId, facts }, on, relationshipMatches);
  return {
    version: input.version,
    personId: input.personId,
    on,
    matches: verdict.matches,
    included: verdict.included,
    listed: verdict.listed,
    excluded: verdict.excluded,
    through: verdict.through,
    reason: reasonOf(verdict),
  };
});

// ---------------------------------------------------------------------------------------------
// Names inside the author's cover

/** A stand-in for the members, so the access module's population predicate can be evaluated on them. */
const audienceMember = pgTable('audience_member', {
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
});

const CHUNK = 500;

/**
 * The Persons among `rows` inside the viewer's Grant population for authoring (`huvela.audiences.use`
 * through a Grant: no self or reporting-line rule reaches it). Without the Permission, nobody.
 */
async function insideCover(ctx: OperationContext, rows: readonly { personId: Id; relationshipId: Id | null; legalEntityId: Id | null }[]): Promise<Set<Id>> {
  const inside = new Set<Id>();
  if (rows.length === 0 || !ctx.can(AUDIENCES_USE as PermissionCode)) return inside;
  const where = await population(ctx, {
    capability: AUDIENCES_USE as PermissionCode,
    subject: { person: audienceMember.personId, relationship: audienceMember.relationshipId, legalEntity: audienceMember.legalEntityId },
  });
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK);
    const values = sql.join(chunk.map(row => sql`(${row.personId}::uuid, ${row.relationshipId}::uuid, ${row.legalEntityId}::uuid)`), sql`, `);
    const result = await ctx.tx.execute(sql`select distinct "person_id" from (values ${values}) as "audience_member"("person_id", "relationship_id", "legal_entity_id") where ${where}`);
    const found = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { person_id: Id }[];
    for (const row of found) inside.add(row.person_id);
  }
  return inside;
}

/** Persons named for a viewer: everyday names inside the cover in sort-name order, then the others unnamed. */
async function namedPersons(ctx: OperationContext, personIds: readonly Id[], on: LocalDate): Promise<AudiencePersonView[]> {
  if (personIds.length === 0) return [];
  const facts = await relationshipFacts(ctx, { on, personIds });
  const rows = personIds.flatMap<{ personId: Id; relationshipId: Id | null; legalEntityId: Id | null }>((personId) => {
    const own = facts.filter(item => item.personId === personId);
    if (own.length === 0) return [{ personId, relationshipId: null, legalEntityId: null }];
    return own.map(item => ({ personId, relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }));
  });
  const inside = await insideCover(ctx, rows);
  const named = await namedPersonsInside(ctx, personIds.filter(id => inside.has(id)));
  return [...named, ...personIds.filter(id => !inside.has(id)).map(personId => ({ personId, name: null }))];
}

// ---------------------------------------------------------------------------------------------
// Preview and description

const cellKey = (by: PreviewDimension, item: RelationshipFacts): string => {
  if (by === 'legal_entity') return item.legalEntityId;
  if (by === 'establishment') return item.establishmentId;
  return item.unitId;
};

/**
 * How many people a stored version or an unsaved definition addresses on a date (default today,
 * UTC): the total; with `by`, a breakdown by Legal Entity, Establishment or unit whose cells under
 * five read "fewer than 5" (an unknown fact is its own cell, `unknown`); and the names of the
 * members inside the author's Grant population, never of anyone else.
 */
export const previewAudience = defineQuery(
  'audience.preview',
  async (ctx, input: { version?: Id | null; definition?: unknown; on?: LocalDate | null; by?: PreviewDimension | null }): Promise<AudiencePreview> => {
    if (!input.version === (input.definition === undefined || input.definition === null)) throw refuse('invalid_input', 'version_or_definition', 'definition');
    const definition = input.version ? (await loadVersion(ctx, input.version)).definition : parseAudienceDefinition(input.definition);
    const on = input.on ?? utcToday(ctx);
    const by = input.by ?? null;
    const members = await membersOn(ctx, definition, on);
    const cells = by === null
      ? []
      : breakdownCells(members.map(member => ({ personId: member.personId, keys: member.facts.map(item => cellKey(by, item)) })));
    const inside = await insideCover(ctx, members.flatMap(member => member.facts.map(item => ({ personId: member.personId, relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }))));
    const visible = members.map(member => member.personId).filter(id => inside.has(id));
    const named = (await namedPersonsInside(ctx, visible)).slice(0, PREVIEW_NAMES);
    return {
      on,
      total: members.length,
      by,
      cells,
      minimum: PREVIEW_MINIMUM,
      names: named,
      moreNames: visible.length - named.length,
      outsideCover: members.length - visible.length,
    };
  },
);

/** Everyday names of Persons already known to be inside the cover, in sort-name order. */
async function namedPersonsInside(ctx: OperationContext, personIds: readonly Id[]): Promise<AudiencePersonView[]> {
  if (personIds.length === 0) return [];
  const everyday = await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  const sort = await people(ctx).displayNames(ctx, { personIds, purpose: 'sort' });
  const order = (id: Id) => sort.get(id) ?? everyday.get(id) ?? '';
  return [...personIds].sort((a, b) => order(a).localeCompare(order(b))).map(personId => ({ personId, name: everyday.get(personId) ?? null }));
}

/** A version as a summary shows it: its criteria, and its Persons named only inside the viewer's cover. */
export const describeAudience = defineQuery('audience.describe', async (ctx, input: { version: Id }): Promise<AudienceDescription> => {
  const loaded = await loadVersion(ctx, input.version);
  const on = utcToday(ctx);
  return {
    audienceId: loaded.audience.id,
    version: loaded.row.id,
    number: loaded.row.number,
    name: loaded.audience.name,
    superseded: loaded.audience.latest > loaded.row.number,
    groups: loaded.definition.groups,
    persons: await namedPersons(ctx, loaded.definition.persons, on),
    exclusions: { groups: loaded.definition.exclusions.groups, persons: await namedPersons(ctx, loaded.definition.exclusions.persons, on) },
    hash: loaded.row.hash,
  };
});

/** How many Persons a picker search returns at most. */
const SEARCH_LIMIT = 20;

/**
 * Persons whose names match `text` (two characters at least) and who are inside the author's Grant
 * population, for listing or excluding them by name in a picker. Nobody else is ever returned.
 */
export const searchAudiencePeople = defineQuery('audience.searchPeople', async (ctx, input: { text: string; on?: LocalDate | null }): Promise<readonly AudiencePersonView[]> => {
  const text = input.text.trim();
  if (text.length < 2) return [];
  const on = input.on ?? utcToday(ctx);
  let matches: readonly { personId: Id }[];
  try {
    matches = await people(ctx).search(ctx, { text, on, limit: SEARCH_LIMIT * 2 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
  const named = await namedPersons(ctx, [...new Set(matches.map(match => match.personId))], on);
  return named.filter(person => person.name !== null).slice(0, SEARCH_LIMIT);
});

// ---------------------------------------------------------------------------------------------
// Commands

/** Refuses Persons the people area does not know (`unknown_person`, naming the first one). */
async function checkPersons(ctx: OperationContext, definition: AudienceDefinition): Promise<void> {
  const asked = [...new Set([...definition.persons, ...definition.exclusions.persons])];
  if (asked.length === 0) return;
  const known = await people(ctx).displayNames(ctx, { personIds: asked, purpose: 'everyday' });
  const missing = asked.find(id => !known.has(id));
  if (missing) {
    const field = definition.persons.includes(missing) ? 'persons' : 'exclusions.persons';
    throw refuse('invalid_input', 'unknown_person', field, { personId: missing });
  }
}

/** Adds the next version of an Audience (its row locked by the caller) and records it. */
async function addVersion(ctx: CommandContext, owner: AudienceRow, number: number, definition: AudienceDefinition): Promise<AudienceVersionRef> {
  const hash = hashOf(definition);
  const [row] = await ctx.tx.insert(audienceVersion).values({
    organizationId: ctx.organization.id,
    audienceId: owner.id,
    number,
    definition: { groups: definition.groups, exclusionGroups: definition.exclusions.groups },
    hash,
  }).returning();
  const persons = [
    ...[...new Set(definition.persons)].map(personId => ({ personId, role: 'listed' as const })),
    ...[...new Set(definition.exclusions.persons)].map(personId => ({ personId, role: 'excluded' as const })),
  ];
  const members = persons.length > 0
    ? await ctx.tx.insert(audienceVersionPerson).values(persons.map(person => ({ organizationId: ctx.organization.id, versionId: row!.id, ...person }))).returning({ id: audienceVersionPerson.id })
    : [];
  await recordAuditEvent(ctx, {
    action: 'audience.version.defined',
    subject: { kind: audienceKind, id: owner.id },
    changes: [{
      table: audienceVersion,
      id: row!.id,
      fields: [{ column: audienceVersion.number, to: number }, audienceVersion.definition, { column: audienceVersion.hash, to: hash }],
    }, ...members.map(({ id }) => ({ table: audienceVersionPerson, id, fields: [audienceVersionPerson.personId, audienceVersionPerson.role] }))],
  });
  return { audienceId: owner.id, version: row!.id, number, hash };
}

async function lockAudience(ctx: CommandContext, id: Id): Promise<AudienceRow> {
  const [row] = await ctx.tx.select().from(audienceDefinition).where(and(eq(audienceDefinition.organizationId, ctx.organization.id), eq(audienceDefinition.id, id))).for('update');
  if (!row) throw notFound('audience');
  return row;
}

async function nextVersion(ctx: CommandContext, row: AudienceRow, definition: AudienceDefinition): Promise<AudienceVersionRef> {
  if (row.archivedAt !== null) throw refuse('domain_rule_violated', 'archived', null);
  const number = row.latest + 1;
  await ctx.tx.update(audienceDefinition).set({ latest: number, version: sql`${audienceDefinition.version} + 1` }).where(eq(audienceDefinition.id, row.id));
  return addVersion(ctx, row, number, definition);
}

/**
 * Defines an Audience: a new one owned by `owner` (the calling module's folder; default `audience`),
 * or, with `audienceId`, the next version of an existing one (send its `version` with `If-Match`
 * from a form). Every call adds an immutable version and returns it; a version a consumer stored is
 * never changed. Refused: criteria outside the closed list, forbidden criteria (no override),
 * unknown Persons, and a definition that addresses nobody.
 */
export const defineAudience = defineCommand(
  'audience.define',
  async (ctx, input: { definition: unknown; audienceId?: Id | null; owner?: string | null }): Promise<AudienceVersionRef> => {
    const definition = parseAudienceDefinition(input.definition);
    await checkPersons(ctx, definition);
    if (input.audienceId) {
      const row = await lockAudience(ctx, input.audienceId);
      ctx.expectVersion(row.version);
      return nextVersion(ctx, row, definition);
    }
    const owner = input.owner ?? OWN;
    if (!OWNER.test(owner)) throw new TypeError(`An Audience's owner is the defining module's folder, not "${owner}"`);
    const [row] = await ctx.tx.insert(audienceDefinition).values({ organizationId: ctx.organization.id, ownerModule: owner }).returning();
    await recordAuditEvent(ctx, {
      action: 'audience.audience.created',
      subject: { kind: audienceKind, id: row!.id },
      changes: [{ table: audienceDefinition, id: row!.id, fields: [{ column: audienceDefinition.ownerModule, to: owner }] }],
    });
    return addVersion(ctx, row!, 1, definition);
  },
);

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw refuse('invalid_input', 'name_required', 'name');
  if (trimmed.length > 120) throw refuse('invalid_input', 'name_too_long', 'name');
  return trimmed;
}

async function checkNameFree(ctx: OperationContext, name: string, except: Id | null): Promise<void> {
  const taken = await ctx.tx.select({ id: audienceDefinition.id }).from(audienceDefinition).where(and(
    eq(audienceDefinition.organizationId, ctx.organization.id),
    sql`lower(${audienceDefinition.name}) = lower(${name})`,
    isNull(audienceDefinition.archivedAt),
  ));
  if (taken.some(row => row.id !== except)) throw refuse('domain_rule_violated', 'name_taken', 'name', { name });
}

async function namedView(ctx: OperationContext, row: AudienceRow): Promise<NamedAudienceView> {
  const [latest] = await ctx.tx.select({ id: audienceVersion.id }).from(audienceVersion)
    .where(and(eq(audienceVersion.organizationId, ctx.organization.id), eq(audienceVersion.audienceId, row.id), eq(audienceVersion.number, row.latest)));
  return { id: row.id, name: row.name ?? '', latestVersion: latest!.id, latestNumber: row.latest, archivedAt: row.archivedAt, version: row.version };
}

/**
 * Saves a Named Audience: a new one from a name and a definition, or, with `audienceId`, a new name
 * and or a new version of one (send its `version` with `If-Match`). A name is unique, ignoring case,
 * among the Organization's Named Audiences that are not archived. An Audience a consumer keeps for
 * itself may be named this way, and is then the author's to edit.
 */
export const saveNamedAudience = defineCommand(
  'audience.saveNamed',
  async (ctx, input: { audienceId?: Id | null; name?: string | null; definition?: unknown }): Promise<NamedAudienceView> => {
    const hasDefinition = input.definition !== undefined && input.definition !== null;
    if (!input.audienceId) {
      if (input.name === undefined || input.name === null) throw refuse('invalid_input', 'name_required', 'name');
      if (!hasDefinition) throw refuse('invalid_input', 'empty_audience', 'definition');
      const name = checkName(input.name);
      await checkNameFree(ctx, name, null);
      const definition = parseAudienceDefinition(input.definition);
      await checkPersons(ctx, definition);
      const [row] = await ctx.tx.insert(audienceDefinition).values({ organizationId: ctx.organization.id, ownerModule: OWN, name }).returning();
      await recordAuditEvent(ctx, {
        action: 'audience.audience.created',
        subject: { kind: audienceKind, id: row!.id },
        changes: [{ table: audienceDefinition, id: row!.id, fields: [{ column: audienceDefinition.name, to: name }, { column: audienceDefinition.ownerModule, to: OWN }] }],
      });
      await addVersion(ctx, row!, 1, definition);
      return namedView(ctx, row!);
    }
    const row = await lockAudience(ctx, input.audienceId);
    ctx.expectVersion(row.version);
    if (row.archivedAt !== null) throw refuse('domain_rule_violated', 'archived', null);
    const name = input.name === undefined || input.name === null ? null : checkName(input.name);
    if (name === null && !hasDefinition) throw refuse('invalid_input', 'nothing_to_save', null);
    if (name !== null && name !== row.name) {
      await checkNameFree(ctx, name, row.id);
      await ctx.tx.update(audienceDefinition).set({ name, version: sql`${audienceDefinition.version} + 1` }).where(eq(audienceDefinition.id, row.id));
      await recordAuditEvent(ctx, {
        action: 'audience.audience.named',
        subject: { kind: audienceKind, id: row.id },
        changes: [{ table: audienceDefinition, id: row.id, fields: [{ column: audienceDefinition.name, from: row.name, to: name }] }],
      });
    }
    if (hasDefinition) {
      const definition = parseAudienceDefinition(input.definition);
      await checkPersons(ctx, definition);
      await nextVersion(ctx, row, definition);
    }
    if (!hasDefinition && name === row.name) await recordAuditEvent(ctx, { action: 'audience.audience.named', subject: { kind: audienceKind, id: row.id } });
    const [saved] = await ctx.tx.select().from(audienceDefinition).where(eq(audienceDefinition.id, row.id));
    return namedView(ctx, saved!);
  },
);

/**
 * Archives a Named Audience: it leaves the list and its name is free again. Its versions stay, and
 * every consumer that stored one keeps it.
 */
export const archiveNamedAudience = defineCommand('audience.archiveNamed', async (ctx, input: { audienceId: Id }): Promise<NamedAudienceView> => {
  const row = await lockAudience(ctx, input.audienceId);
  ctx.expectVersion(row.version);
  if (row.name === null) throw notFound('audience');
  if (row.archivedAt !== null) throw refuse('domain_rule_violated', 'archived', null);
  const now = ctx.clock.now();
  const [saved] = await ctx.tx.update(audienceDefinition).set({ archivedAt: now, version: sql`${audienceDefinition.version} + 1` }).where(eq(audienceDefinition.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'audience.audience.archived',
    subject: { kind: audienceKind, id: row.id },
    changes: [{ table: audienceDefinition, id: row.id, fields: [{ column: audienceDefinition.archivedAt, to: now }] }],
  });
  return namedView(ctx, saved!);
});

/** The Named Audiences, by name; archived ones only when asked. */
export const namedAudiences = defineQuery('audience.named', async (ctx, input: { includeArchived?: boolean }): Promise<NamedAudiencesView> => {
  const rows = await ctx.tx.select().from(audienceDefinition).where(and(
    eq(audienceDefinition.organizationId, ctx.organization.id),
    sql`${audienceDefinition.name} is not null`,
    input.includeArchived ? undefined : isNull(audienceDefinition.archivedAt),
  )).orderBy(asc(audienceDefinition.name));
  if (rows.length === 0) return { items: [] };
  const latest = await ctx.tx.select({ id: audienceVersion.id, audienceId: audienceVersion.audienceId, number: audienceVersion.number }).from(audienceVersion)
    .where(and(eq(audienceVersion.organizationId, ctx.organization.id), inArray(audienceVersion.audienceId, rows.map(row => row.id))));
  const byAudience = new Map(latest.filter(item => rows.some(row => row.id === item.audienceId && row.latest === item.number)).map(item => [item.audienceId, item.id]));
  return {
    items: rows.map(row => ({
      id: row.id, name: row.name ?? '', latestVersion: byAudience.get(row.id)!, latestNumber: row.latest, archivedAt: row.archivedAt, version: row.version,
    })),
  };
});
