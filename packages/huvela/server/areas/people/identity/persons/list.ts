/**
 * The specialist people list (`/huvela/people`): matching typed words against the names a Person
 * goes by (never against a civil name a social name hides, never against an identifier), filters
 * and worklists contributed by other groups, sorting and paging, all in one query inside the
 * viewer's population, so it stays fast with thousands of people.
 */
import { type SQL, and, asc, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { Instant } from '../../../../kernel/time';
import { civilIdentityNow } from './civil-identity';
import { foldText, initialsFrom } from './domain/names';
import { refuse } from './errors';
import { personToday } from './kinds';
import { nameFor, preferredNamesOf } from './names';
import { peopleListColumns, peopleListFilter, peopleListWorklist } from './ports';
import { personPopulation, readAboutPersons } from './reach';
import { peopleCivilIdentity, peoplePerson } from './schema';

export const PEOPLE_LIST_SORTS = ['name', 'created'] as const;
export type PeopleListSort = (typeof PEOPLE_LIST_SORTS)[number];

export interface PeopleListInput {
  /** Words matched against the names a Person goes by, or a Person Code. */
  readonly text?: string | null;
  /** A registered worklist's id. */
  readonly worklist?: string | null;
  /** Values of registered filters, by filter id. */
  readonly filters?: Readonly<Record<string, string>> | null;
  readonly sort?: PeopleListSort;
  readonly direction?: 'asc' | 'desc';
  /** From 1. */
  readonly page?: number;
  /** Default 25, at most 100. */
  readonly pageSize?: number;
}

export interface PeopleListRow {
  readonly id: Id;
  /** The `everyday` name. */
  readonly displayName: string;
  readonly formalName: string | null;
  readonly initials: string;
  readonly personCode: string | null;
  readonly createdAt: Instant;
  /** Values of contributed columns, by column id, for the columns that answered for this Person. */
  readonly columns: Readonly<Record<string, unknown>>;
}

export interface PeopleListView {
  readonly items: readonly PeopleListRow[];
  /** How many Persons match, over every page. */
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

interface ListRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

async function conditions(ctx: OperationContext, input: PeopleListInput): Promise<SQL[]> {
  const parts: SQL[] = [];
  const words = foldText(input.text ?? '').split(' ').filter(word => word.length > 0);
  if (words.length > 0) {
    const byName = and(...words.map(word => sql`${peopleCivilIdentity.searchText} like ${`%${word}%`}`))!;
    const code = (input.text ?? '').trim().toUpperCase();
    parts.push(code.length > 0 ? or(byName, eq(peoplePerson.personCode, code))! : byName);
  }
  if (input.worklist) {
    const worklist = peopleListWorklist(input.worklist);
    if (!worklist) throw refuse('invalid_input', 'unknown_worklist', ['worklist']);
    parts.push(await worklist.condition(ctx, { person: peoplePerson.id }));
  }
  for (const [id, value] of Object.entries(input.filters ?? {})) {
    if (value === '') continue;
    const filter = peopleListFilter(id);
    if (!filter) throw refuse('invalid_input', 'unknown_filter', ['filters', id]);
    parts.push(await filter.condition(ctx, { value, person: peoplePerson.id }));
  }
  return parts;
}

const ACCENTED = 'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ';
const PLAIN = 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn';

/** The name the list shows, folded so that case and accents do not decide the order (Álvaro sits beside Alvaro). */
const shownNameKey = sql`lower(translate(${peopleCivilIdentity.shortName}, ${ACCENTED}, ${PLAIN}))`;

/** A page of the specialist people list, with the total. */
export const listPeople = defineQuery('people.list', async (ctx, input: PeopleListInput): Promise<PeopleListView> => {
  const on = personToday(ctx);
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 25)));
  const where = await conditions(ctx, input);
  const direction = input.direction === 'desc' ? desc : asc;
  const order = input.sort === 'created'
    ? [direction(peoplePerson.createdAt), asc(peoplePerson.id)]
    : [direction(shownNameKey), direction(peopleCivilIdentity.shortName), asc(peoplePerson.id)];
  const rows = await readAboutPersons<ListRow>(ctx, {
    capability: 'huvela.people.view',
    tables: [peoplePerson, peopleCivilIdentity],
    describe: { list: 'people', ...(input.worklist ? { worklist: input.worklist } : {}), filters: Object.keys(input.filters ?? {}) },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      personCode: peoplePerson.personCode,
      createdAt: peoplePerson.createdAt,
      shortName: peopleCivilIdentity.shortName,
      formalName: peopleCivilIdentity.formalName,
      sortName: peopleCivilIdentity.sortName,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), isNull(peoplePerson.mergedIntoId), reached, ...where))
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize) as unknown as Promise<ListRow[]>,
  });
  const reached = await personPopulation(ctx, 'huvela.people.view');
  const [counted] = await ctx.tx.select({ total: count() }).from(peoplePerson)
    .leftJoin(peopleCivilIdentity, civilIdentityNow(on))
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), isNull(peoplePerson.mergedIntoId), reached, ...where));
  const ids = rows.map(row => row.id);
  const preferred = await preferredNamesOf(ctx, ids);
  const contributed = new Map<Id, Record<string, unknown>>();
  for (const column of peopleListColumns()) {
    if (ids.length === 0) break;
    for (const [id, value] of await column.values(ctx, ids)) contributed.set(id, { ...contributed.get(id), [column.id]: value });
  }
  const items = rows.map((row): PeopleListRow => {
    const stored = row.shortName ? { shortName: row.shortName as string, formalName: row.formalName as string, sortName: row.sortName as string } : null;
    const displayName = stored ? nameFor(stored, preferred.get(row.id), 'everyday') : '';
    return {
      id: row.id,
      displayName,
      formalName: stored?.formalName ?? null,
      initials: initialsFrom(displayName),
      personCode: (row.personCode ?? null) as string | null,
      createdAt: row.createdAt as Instant,
      columns: contributed.get(row.id) ?? {},
    };
  });
  return { items, total: Number(counted?.total ?? 0), page, pageSize };
});
