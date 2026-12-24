/**
 * Subject Locators: a data-subject request often arrives
 * with only an e-mail or a phone, from someone Huvela may hold records about without a Person yet
 * (a recruiting Intake, a Contact Suppression). An area that holds such records registers a
 * locator from its composition file with `registerSubjectLocator({ id, locate })`; the request
 * intake calls `locateSubject(ctx, { email?, phone? })`, which asks every locator and returns what
 * they found, so the privacy officer can open the request about the right Person or answer that
 * nothing is held.
 *
 * Hidden: the contact's normal form (an e-mail trimmed and lower-cased, a phone as its digits) the
 * locators receive; the order of the answers; a locator that fails never hides the others' answers
 * silently: the failure is returned with its id. Never returned: a value the locator holds (a name,
 * the contact itself); only references, and a reference text the area chooses (a protocol).
 */
import { HuvelaError } from '../../kernel/errors';
import { type OperationContext, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { normalizedContact } from './domain/consent';
import { refuse } from './errors';
import { REQUESTS_MANAGE, requirePermission } from './permissions';

/** A contact as a locator receives it, already normalised; at least one is set. */
export interface LocatorContact {
  readonly email: string | null;
  readonly phone: string | null;
}

/** One record a locator found. */
export interface LocatedRecord {
  /** The record's subject kind (`recruiting_intake`, `contact_suppression`, `person`). */
  readonly kind: string;
  readonly id: Id;
  /** The Person it is about, when there is one already. */
  readonly personId: Id | null;
  readonly legalEntityId: Id | null;
  /** A reference the privacy officer can quote (a protocol, a number), never a personal value. */
  readonly reference: string | null;
}

export interface SubjectLocator {
  /** `<module folder>.<snake_case>`: `recruiting.intakes`. */
  readonly id: string;
  /** The records the area holds under the contact; it reads them without the access projection, for the request. */
  locate(ctx: OperationContext, contact: LocatorContact): Promise<readonly LocatedRecord[]>;
}

const locators = new Map<string, SubjectLocator>();

/**
 * Registers a Subject Locator, from the owning area's composition file at boot. Returns its
 * unregistration, for tests. A malformed id or a second locator under the same id throws.
 */
export function registerSubjectLocator(locator: SubjectLocator): () => void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(locator.id)) throw new TypeError(`A Subject Locator is named <module>.<name>, not "${locator.id}"`);
  if (locators.has(locator.id)) throw new TypeError(`Subject Locator ${locator.id} is registered twice`);
  const frozen = Object.freeze({ ...locator });
  locators.set(locator.id, frozen);
  return () => {
    if (locators.get(locator.id) === frozen) locators.delete(locator.id);
  };
}

export interface LocatedSubject extends LocatedRecord {
  /** The locator that found it. */
  readonly locator: string;
}

export interface SubjectLocation {
  readonly matches: readonly LocatedSubject[];
  /** The Persons the matches name, once each. */
  readonly personIds: readonly Id[];
  /** Locators that could not answer; their records may exist. */
  readonly failed: readonly string[];
}

/**
 * What Huvela holds under a contact, for the intake of a data-subject request: every registered
 * locator's records, Persons first. Needs `huvela.requests.manage`; a contact with neither a usable
 * e-mail nor a phone is refused (`contact_required`).
 */
export const locateSubject = defineQuery('governance.locateSubject', async (ctx, input: { email?: string | null; phone?: string | null }): Promise<SubjectLocation> => {
  requirePermission(ctx, REQUESTS_MANAGE);
  const contact = normalizedContact(input);
  if (contact.email === null && contact.phone === null) throw refuse('invalid_input', 'contact_required', ['email']);
  const matches: LocatedSubject[] = [];
  const failed: string[] = [];
  for (const locator of [...locators.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    try {
      for (const record of await locator.locate(ctx, contact)) matches.push({ locator: locator.id, ...record });
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
      failed.push(locator.id);
    }
  }
  matches.sort((a, b) => Number(a.personId === null) - Number(b.personId === null));
  const personIds = [...new Set(matches.flatMap(match => (match.personId ? [match.personId] : [])))];
  return { matches, personIds, failed };
});
