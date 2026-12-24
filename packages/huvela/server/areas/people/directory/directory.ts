/**
 * The Directory's queries, every one through the allow-listed query (`directory-at.ts`):
 *
 * - `directory(ctx, { text?, unitId?, legalEntityId?, kind?, page, pageSize })`: search and
 *   browse, one card per Person listing each in-scope relationship. The text matches everyday and
 *   formal names (never a civil name a social name hides), Job titles and units.
 * - `directoryCard(ctx, { personId })`: one card; a Person not listed for the viewer is `not_found`,
 *   whatever the reason, so the answer never tells why.
 * - `directoryTypeahead(ctx, { text, limit? })`: names only, for `PersonPicker`.
 *
 * A Host User linked to no Person sees only the people their Grants reach under
 * `huvela.directory.view`, and with no such Grant nobody.
 * - `incomingColleagues(ctx)`: the incoming cards of the viewer's future reports (name, Job, start
 *   date), the one read of a person before their start (ADR 0016 item 6).
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type IncomingFacts, type ListedPerson, directoryAt, incomingFor, searchableOf } from './directory-at';
import { BADGED_KINDS, type DirectoryCard, type DirectoryKind, directoryCard as cardOf, matches, searchWords } from './domain/listing';
import { notListed } from './errors';
import { directoryToday } from './kinds';

export interface DirectoryInput {
  readonly text?: string;
  readonly unitId?: Id;
  readonly legalEntityId?: Id;
  readonly kind?: DirectoryKind;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface DirectoryPage {
  readonly on: LocalDate;
  readonly items: readonly DirectoryCard[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /**
   * Whether the viewer is linked to a Person. A Host User linked to no Person sees only the people
   * their Grants reach, so an empty page means something else to them.
   */
  readonly viewerLinked: boolean;
}

const toCard = (person: ListedPerson): DirectoryCard => cardOf({
  personId: person.personId,
  name: person.name,
  initials: person.initials,
  relationships: person.relationships,
  published: person.published,
});

/** Search and browse the Directory on today's date. */
export const directory = defineQuery('people.directory', async (ctx, input: DirectoryInput): Promise<DirectoryPage> => {
  const on = directoryToday(ctx);
  const snapshot = await directoryAt(ctx, { date: on });
  const words = searchWords(input.text);
  const found = snapshot.people.filter(person => matches(words, searchableOf(person))
    && (!input.unitId || person.relationships.some(item => item.unitId === input.unitId))
    && (!input.legalEntityId || person.relationships.some(item => item.legalEntityId === input.legalEntityId))
    && (!input.kind || person.relationships.some(item => item.kind === input.kind)));
  const pageSize = Math.min(Math.max(input.pageSize ?? 24, 1), 100);
  const page = Math.max(input.page ?? 1, 1);
  return {
    on,
    items: found.slice((page - 1) * pageSize, page * pageSize).map(toCard),
    total: found.length,
    page,
    pageSize,
    viewerLinked: snapshot.viewerLinked,
  };
});

/** The card of one colleague; `not_found` when the viewer may not see them in the Directory. */
export const directoryCard = defineQuery('people.directoryCard', async (ctx, input: { personId: Id }): Promise<DirectoryCard & { readonly on: LocalDate }> => {
  const on = directoryToday(ctx);
  const snapshot = await directoryAt(ctx, { date: on, personIds: [input.personId] });
  const person = snapshot.people.find(item => item.personId === input.personId);
  if (!person) throw notListed();
  return { ...toCard(person), on };
});

/** One suggestion of the typeahead. */
export interface TypeaheadItem {
  readonly personId: Id;
  /** The first in-scope relationship, for a picker that needs one. */
  readonly relationshipId: Id;
  readonly name: string;
  readonly initials: string;
  readonly photoUrl?: string;
  readonly badge: DirectoryKind | null;
  /** The External Party of a contractor or an external worker. */
  readonly externalPartyName: string | null;
  readonly jobTitle: string | null;
  readonly unitName: string | null;
}

/** Colleagues whose names contain every typed word, for pickers; population-aware, never a restricted person. */
export const directoryTypeahead = defineQuery('people.directoryTypeahead', async (ctx, input: { text: string; limit?: number }): Promise<{ readonly items: readonly TypeaheadItem[] }> => {
  const words = searchWords(input.text);
  if (words.length === 0) return { items: [] };
  const snapshot = await directoryAt(ctx, { date: directoryToday(ctx), nameWords: words });
  const limit = Math.min(Math.max(input.limit ?? 8, 1), 20);
  return {
    items: snapshot.people.slice(0, limit).flatMap((person) => {
      const first = person.relationships[0];
      if (!first) return [];
      return [{
        personId: person.personId,
        relationshipId: first.relationshipId,
        name: person.name,
        initials: person.initials,
        ...(typeof person.published?.photoUrl === 'string' ? { photoUrl: person.published.photoUrl } : {}),
        badge: person.relationships.map(item => item.kind).find(kind => BADGED_KINDS.includes(kind)) ?? null,
        externalPartyName: person.relationships.find(item => item.externalPartyName !== null)?.externalPartyName ?? null,
        jobTitle: first.jobTitle,
        unitName: first.unitName,
      }];
    }),
  };
});

/** An incoming card: name, Job and start date, nothing else. */
export interface IncomingCard {
  readonly personId: Id;
  readonly name: string;
  readonly initials: string;
  readonly jobTitle: string | null;
  readonly startDate: LocalDate;
  readonly kind: 'hire' | 'transfer';
}

const incomingCard = (facts: IncomingFacts): IncomingCard => ({
  personId: facts.personId,
  name: facts.name,
  initials: facts.initials,
  jobTitle: facts.jobTitle,
  startDate: facts.startDate,
  kind: facts.kind,
});

/** The people about to join the viewer's team (an applied hire or transfer), for the future manager only. */
export const incomingColleagues = defineQuery('people.incomingColleagues', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly IncomingCard[] }> => ({
  items: (await incomingFor(ctx, directoryToday(ctx))).map(incomingCard),
}));
