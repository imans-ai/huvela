/**
 * The single place a Person's name is produced: `displayNames(ctx, { personIds, purpose })`,
 * batched, for every screen, notification and kernel module.
 *
 * - `everyday`, `formal`, `sort` and `initials` come from the derived names stored with the civil
 *   identity (and the preferred name, once the profile group registers it): they are what the
 *   Directory shows to colleagues, so they need no Grant, and none of them can hold a civil name
 *   that a social name hides.
 * - `legal` is the only purpose that may reveal the civil name. It is read through the access
 *   module under `huvela.people.view` (a reader without `personal_identity` gets nothing), rendered
 *   by the pack serving the Person, and its use on anyone but the reader is written to the access
 *   log with its reason.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { DisplayNamePurpose, PeoplePort, PersonMatch } from '../../../../kernel/people-port';
import type { LocalDate } from '../../../../kernel/time';
import { civilIdentityNow } from './civil-identity';
import { displayName, everydayFrom, foldText, initialsFrom } from './domain/names';
import { defaultCountry, identityFor } from './identity';
import { personToday } from './kinds';
import { nameVeils, personPhotoSources, preferredNameSources } from './ports';
import { personPopulation, readAboutPersons } from './reach';
import { peopleCivilIdentity, peoplePerson } from './schema';

/** The preferred names the registered sources know, for some Persons. */
export async function preferredNamesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, string>> {
  const found = new Map<Id, string>();
  if (personIds.length === 0) return found;
  for (const source of preferredNameSources()) {
    for (const [id, name] of await source.preferredNames(ctx, personIds)) if (!found.has(id)) found.set(id, name);
  }
  return found;
}

interface StoredNames {
  readonly shortName: string;
  readonly formalName: string;
  readonly sortName: string;
}

async function storedNames(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, StoredNames>> {
  const rows = await ctx.tx.select({
    id: peoplePerson.id,
    shortName: peopleCivilIdentity.shortName,
    formalName: peopleCivilIdentity.formalName,
    sortName: peopleCivilIdentity.sortName,
  }).from(peoplePerson)
    .innerJoin(peopleCivilIdentity, civilIdentityNow(personToday(ctx)))
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), inArray(peoplePerson.id, [...personIds])));
  return new Map(rows.map(row => [row.id, row]));
}

/** The name of stored names for a purpose other than `legal`. */
export function nameFor(stored: StoredNames, preferred: string | null | undefined, purpose: Exclude<DisplayNamePurpose, 'legal'>): string {
  switch (purpose) {
    case 'everyday':
      return everydayFrom(stored, preferred);
    case 'formal':
      return stored.formalName;
    case 'sort':
      return stored.sortName;
    case 'initials':
      return initialsFrom(everydayFrom(stored, preferred));
  }
}

/** Everyday names, the most common case. */
export async function everydayNames(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, string>> {
  return namesOf(ctx, personIds, 'everyday');
}

async function namesOf(ctx: OperationContext, personIds: readonly Id[], purpose: Exclude<DisplayNamePurpose, 'legal'>): Promise<Map<Id, string>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Map();
  const stored = await storedNames(ctx, ids);
  const preferred = await preferredNamesOf(ctx, ids);
  return new Map([...stored].map(([id, names]) => [id, nameFor(names, preferred.get(id), purpose)]));
}

/** Legal names, through the access module, rendered by the pack; a use on anyone but the reader is logged. */
async function legalNamesOf(ctx: OperationContext, personIds: readonly Id[], reason: string | null): Promise<Map<Id, string>> {
  const self = await linkedPersonOf(ctx);
  const aboutOthers = personIds.some(id => id !== self);
  const on = personToday(ctx);
  interface Row { id: Id; legalName: string; givenNames: string | null; familyNames: string | null; socialName: string | null }
  const rows = await readAboutPersons<Row>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleCivilIdentity,
    ...(aboutOthers ? { reason: reason ?? 'legal_name' } : {}),
    describe: { purpose: 'legal' },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      legalName: peopleCivilIdentity.legalName,
      givenNames: peopleCivilIdentity.givenNames,
      familyNames: peopleCivilIdentity.familyNames,
      socialName: peopleCivilIdentity.socialName,
      ...access,
    }).from(peoplePerson)
      .innerJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), inArray(peoplePerson.id, [...personIds]), reached)) as unknown as Promise<Row[]>,
  });
  const serving = identityFor(await defaultCountry(ctx), on);
  const names = new Map<Id, string>();
  for (const row of rows) {
    if (row.legalName === undefined) continue;
    const rendered = serving.port.renderName({
      legalName: row.legalName,
      givenNames: row.givenNames ?? null,
      familyNames: row.familyNames ?? null,
      socialName: row.socialName ?? null,
    }, 'legal', on);
    names.set(row.id, displayName({ legalName: row.legalName, legalRendering: rendered.name }, 'legal'));
  }
  return names;
}

/**
 * Display names of Persons for one purpose, keyed by Person id; unknown ids are left out. `legal`
 * needs `huvela.people.view` and `personal_identity`, and its use on someone else is logged with
 * `reason` (default `legal_name`).
 */
export const displayNames = defineQuery('people.displayNames', async (ctx, input: { personIds: readonly Id[]; purpose: DisplayNamePurpose; reason?: string | null }): Promise<ReadonlyMap<Id, string>> => {
  const ids = [...new Set(input.personIds)];
  if (ids.length === 0) return new Map();
  if (input.purpose === 'legal') return legalNamesOf(ctx, ids, input.reason?.trim() || null);
  return namesOf(ctx, ids, input.purpose);
});

/** Persons the viewer reaches under `huvela.people.view` whose names match every typed word, for pickers. */
export const personsMatching = defineQuery('people.personsMatching', async (ctx, input: { text: string; on: LocalDate; limit?: number }): Promise<PersonMatch[]> => {
  const words = foldText(input.text).split(' ').filter(word => word.length > 0);
  if (words.length === 0) return [];
  let reached: SQL;
  try {
    reached = await personPopulation(ctx, 'huvela.people.view');
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_permission') return [];
    throw error;
  }
  const rows = await ctx.tx.select({ id: peoplePerson.id, shortName: peopleCivilIdentity.shortName, formalName: peopleCivilIdentity.formalName, sortName: peopleCivilIdentity.sortName })
    .from(peoplePerson)
    .innerJoin(peopleCivilIdentity, civilIdentityNow(input.on))
    .where(and(
      eq(peoplePerson.organizationId, ctx.organization.id),
      ...words.map(word => sql`${peopleCivilIdentity.searchText} like ${`%${word}%`}`),
      reached,
    ))
    .orderBy(asc(peopleCivilIdentity.sortName))
    .limit(Math.min(Math.max(input.limit ?? 20, 1), 50));
  const preferred = await preferredNamesOf(ctx, rows.map(row => row.id));
  return rows.map(row => ({ personId: row.id, relationshipId: null, displayName: nameFor(row, preferred.get(row.id), 'everyday') }));
});

/**
 * The people-port operations this group answers, for the area's adapter that the `management` group
 * completes and registers (`registerPeoplePort`).
 */
export const personsPeoplePort: Pick<PeoplePort, 'displayNames' | 'search'> = {
  displayNames: (ctx, input) => displayNames(ctx, input),
  search: (ctx, input) => personsMatching(ctx, input),
};

/**
 * Display names for screens (a chip, a list of approvers): any purpose but `legal`. A Person a
 * registered veil hides from this viewer (a Visibility Restriction) has no name here and is listed
 * in `restricted`, so the chip shows the placeholder.
 */
export const personNames = defineQuery('people.names', async (ctx, input: { ids: readonly Id[]; purpose: Exclude<DisplayNamePurpose, 'legal'> }): Promise<{ readonly names: Readonly<Record<string, string>>; readonly restricted: readonly Id[]; readonly photoUrls?: Readonly<Record<string, string>> }> => {
  const ids = [...new Set(input.ids)];
  const veiled = new Set<Id>();
  for (const veil of nameVeils()) {
    if (ids.length === 0) break;
    for (const id of await veil.veiled(ctx, ids)) veiled.add(id);
  }
  const names = await namesOf(ctx, ids.filter(id => !veiled.has(id)), input.purpose);
  const photos = new Map<Id, string>();
  if (input.purpose === 'everyday' && names.size > 0) {
    for (const source of personPhotoSources()) {
      for (const [id, url] of await source.urls(ctx, [...names.keys()])) {
        if (names.has(id)) photos.set(id, url);
      }
    }
  }
  return { names: Object.fromEntries(names), restricted: [...veiled], ...(photos.size > 0 ? { photoUrls: Object.fromEntries(photos) } : {}) };
});

/** Persons for a picker, inside the viewer's population. */
export const pickPersons = defineQuery('people.pick', async (ctx, input: { text: string; limit?: number }): Promise<{ readonly items: readonly PersonMatch[] }> => ({
  items: await personsMatching(ctx, { text: input.text, on: personToday(ctx), ...(input.limit ? { limit: input.limit } : {}) }),
}));
