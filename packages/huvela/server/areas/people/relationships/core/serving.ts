/**
 * Which Country Pack serves a Legal Entity's relationships, and what it declares for a kind.
 *
 * A pack that has not registered `people.relationship` is served by the
 * `generic` implementation in "records only" mode: one category per kind, contract types without
 * limits, a series for employee, intern and officer, and a review that checks structure only. The
 * screens say so; nothing statutory is claimed.
 */
import { capability, packFor, portFor } from '../../../../kernel/country';
import { LocalDate } from '../../../../kernel/time';
import { refuse } from './errors';
import type { RelationshipKind } from './domain/traits';
import { type ContractTypeRule, type PeopleRelationshipPort, type WorkerCategory, peopleRelationshipPort } from './ports';

const GENERIC = 'generic';
let genericRelationship: PeopleRelationshipPort | null = null;

/** Hands the group the `generic` pack's implementation, which serves every pack that has none. Called from composition. */
export function useGenericRelationship(port: PeopleRelationshipPort): void {
  genericRelationship = port;
}

export interface ServingRelationship {
  readonly pack: string;
  readonly port: PeopleRelationshipPort;
  /** Nothing statutory is checked: the `generic` implementation serves. */
  readonly recordsOnly: boolean;
}

function generic(): PeopleRelationshipPort {
  if (!genericRelationship) throw new TypeError('The generic people.relationship implementation is not registered (server/composition/people/relationships/core.ts)');
  return genericRelationship;
}

/** The implementation serving a Legal Entity's country on a date. */
export function relationshipPortFor(country: string, on: LocalDate): ServingRelationship {
  const pack = packFor({ country });
  if (capability({ country }, peopleRelationshipPort, on).level === 'unsupported') return { pack: GENERIC, port: generic(), recordsOnly: true };
  return { pack: pack.code, port: portFor({ country }, peopleRelationshipPort, on), recordsOnly: pack.code === GENERIC };
}

const inForce = (category: WorkerCategory, on: LocalDate) =>
  (category.validFrom === null || LocalDate.compare(category.validFrom, on) <= 0)
  && (category.validTo === null || LocalDate.compare(on, category.validTo) <= 0);

/**
 * The last day a relationship started on `start` may still be cancelled as a no-show, from the pack
 * serving it on that day; `null` when the pack sets no window.
 */
export function noShowUntil(start: LocalDate, country: string): LocalDate | null {
  const days = relationshipPortFor(country, start).port.noShowWindowDays ?? 0;
  return days > 0 ? LocalDate.addDays(start, days) : null;
}

/** The categories of a kind on a date, the default first. */
export function categoriesOf(port: PeopleRelationshipPort, kind: RelationshipKind, on: LocalDate): WorkerCategory[] {
  return port.categories.filter(category => category.kind === kind && inForce(category, on))
    .sort((a, b) => Number(b.default) - Number(a.default));
}

/** The category asked for (default: the kind's default), refused when it is not one of the kind's. */
export function categoryFor(port: PeopleRelationshipPort, kind: RelationshipKind, code: string | null | undefined, on: LocalDate): WorkerCategory {
  const offered = categoriesOf(port, kind, on);
  const found = code ? offered.find(category => category.code === code) : offered.find(category => category.default) ?? offered[0];
  if (!found) throw refuse('invalid_input', code ? 'unknown_category' : 'no_category', ['category'], { kind });
  return found;
}

/** The contract types a kind may have. */
export function contractTypesOf(port: PeopleRelationshipPort, kind: RelationshipKind): ContractTypeRule[] {
  return port.contractTypes.filter(rule => rule.kinds.includes(kind));
}
