/**
 * What the `recognition` area reads about people, in one place:
 *
 * - `personRefs`: how a person is named on a card, for this viewer. Someone a Visibility
 *   Restriction hides from the viewer is "a colleague" with no name (the people area's name veil)
 *   and is listed in `restricted`, which keeps every Recognition naming them off the wall.
 * - `linkedPersons`: who has a Host User, which decides `awaiting_recipient` and Celebrations.
 * - `activeRecipients`: who may be recognised today (a Person with a relationship in force).
 */
import { personNames } from '../people';
import { linkedUsersOf } from '../../kernel/access';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { recognitionToday } from './kinds';

/** A person as a card shows them. */
export interface PersonRef {
  readonly personId: Id;
  /** `null` when a Visibility Restriction hides them from the viewer. */
  readonly name: string | null;
  readonly initials: string;
  readonly restricted: boolean;
}

export interface PersonRefs {
  readonly refs: ReadonlyMap<Id, PersonRef>;
  /** The Persons the viewer may not see by name. */
  readonly restricted: ReadonlySet<Id>;
}

export async function personRefs(ctx: OperationContext, personIds: readonly Id[]): Promise<PersonRefs> {
  const ids = [...new Set(personIds)];
  const refs = new Map<Id, PersonRef>();
  if (ids.length === 0) return { refs, restricted: new Set() };
  const veiled = await personNames(ctx, { ids, purpose: 'everyday' });
  const restricted = new Set(veiled.restricted);
  const visible = ids.filter(id => !restricted.has(id));
  const [everyday, initials] = visible.length > 0
    ? await Promise.all([people(ctx).displayNames(ctx, { personIds: visible, purpose: 'everyday' }), people(ctx).displayNames(ctx, { personIds: visible, purpose: 'initials' })])
    : [new Map<Id, string>(), new Map<Id, string>()];
  for (const personId of ids) {
    if (restricted.has(personId)) {
      refs.set(personId, { personId, name: null, initials: '', restricted: true });
      continue;
    }
    const name = veiled.names[personId] ?? everyday.get(personId) ?? null;
    refs.set(personId, { personId, name, initials: initials.get(personId) ?? '', restricted: false });
  }
  return { refs, restricted };
}

/** The Persons among these who have a Host User linked now. */
export async function linkedPersons(ctx: OperationContext, personIds: readonly Id[]): Promise<Set<Id>> {
  return new Set((await linkedUsersOf(ctx, personIds)).keys());
}

/** The Persons among these with a relationship in force today; the others cannot be recognised. */
export async function activeRecipients(ctx: OperationContext, personIds: readonly Id[]): Promise<Set<Id>> {
  const on = recognitionToday(ctx);
  const active = new Set<Id>();
  for (const personId of new Set(personIds)) {
    if ((await people(ctx).relationshipsOf(ctx, { personId, on })).length > 0) active.add(personId);
  }
  return active;
}
