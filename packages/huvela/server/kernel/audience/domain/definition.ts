/**
 * What an Audience means (ADR 0140): the semantics of one definition version over the Relationship
 * Predicates of the people port, evaluated for one Person on a date. Pure.
 *
 * - A definition is an OR of groups, plus listed Persons, minus exclusions. Inside a group every
 *   predicate must hold for the same Employment Relationship in force on the date; a Person is
 *   included when any of their relationships in force matches any group, or when they are listed and
 *   hold a relationship in force on the date.
 * - Exclusions win: a Person is left out when they are listed as excluded, or when any of their
 *   relationships in force matches an exclusion group, whatever else includes them.
 * - A fact the people area does not know on the date never matches (the predicates' own rule), so an
 *   unknown fact neither includes nor excludes.
 * - Nothing here decides a right or a duty: an Audience addresses people and grants nothing.
 *
 * The predicate evaluator is passed in (`relationshipMatches` of the people port), so that the same
 * rule decides a criterion here, in the SQL condition and in every rule record written over it.
 */
import type { Id } from '../../ids';
import type { LocalDate } from '../../time';
import type { RelationshipFacts, RelationshipPredicate } from '../../people-port';

/** Predicates that must all hold for the same relationship. An empty group holds for every relationship in force. */
export type AudienceGroup = readonly RelationshipPredicate[];

/** The people an Audience adds back out of the groups and the listed Persons. */
export interface AudienceExclusions {
  readonly groups: readonly AudienceGroup[];
  readonly persons: readonly Id[];
}

/** One definition version's content. */
export interface AudienceDefinition {
  readonly groups: readonly AudienceGroup[];
  /** Persons addressed by name, while they hold a relationship in force. */
  readonly persons: readonly Id[];
  readonly exclusions: AudienceExclusions;
}

/** Decides one list of predicates for one relationship's facts on a date. */
export type PredicateMatcher = (predicates: readonly RelationshipPredicate[], facts: RelationshipFacts, on: LocalDate) => boolean;

/** A group that matched one relationship, with the criteria that held. */
export interface GroupMatch {
  readonly relationshipId: Id;
  /** The group's position in the definition, from 0. */
  readonly group: number;
  readonly criteria: readonly RelationshipPredicate[];
}

/** Why a Person is out of an Audience whatever else includes them. */
export type ExclusionMatch
  = | { readonly by: 'person' }
    | ({ readonly by: 'group' } & GroupMatch);

/** The answer for one Person on a date, with its reasons. */
export interface PersonVerdict {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly matches: boolean;
  /** The groups each relationship in force matched. */
  readonly included: readonly GroupMatch[];
  /** Listed by name and holding a relationship in force on the date. */
  readonly listed: boolean;
  readonly excluded: readonly ExclusionMatch[];
  /** The relationships in force on the date that make the Person a member (none when they are not one). */
  readonly through: readonly Id[];
  /** Whether the Person holds any relationship in force on the date. */
  readonly inForce: boolean;
}

function groupMatches(groups: readonly AudienceGroup[], facts: readonly RelationshipFacts[], on: LocalDate, matcher: PredicateMatcher): GroupMatch[] {
  const found: GroupMatch[] = [];
  for (const item of facts) {
    groups.forEach((criteria, group) => {
      if (matcher(criteria, item, on)) found.push({ relationshipId: item.relationshipId, group, criteria });
    });
  }
  return found;
}

/**
 * Whether one Person is in the Audience on `on`, from the facts of every relationship of theirs in
 * force on that date (`facts` read for `on`; others are refused by the matcher).
 */
export function evaluatePerson(
  definition: AudienceDefinition,
  person: { readonly personId: Id; readonly facts: readonly RelationshipFacts[] },
  on: LocalDate,
  matcher: PredicateMatcher,
): PersonVerdict {
  const facts = person.facts.filter(item => item.personId === person.personId);
  const inForce = facts.length > 0;
  const included = groupMatches(definition.groups, facts, on, matcher);
  const listed = inForce && definition.persons.includes(person.personId);
  const excluded: ExclusionMatch[] = [
    ...(definition.exclusions.persons.includes(person.personId) ? [{ by: 'person' } as const] : []),
    ...groupMatches(definition.exclusions.groups, facts, on, matcher).map(match => ({ by: 'group' as const, ...match })),
  ];
  const matches = (included.length > 0 || listed) && excluded.length === 0;
  const members = listed ? facts.map(item => item.relationshipId) : [...new Set(included.map(match => match.relationshipId))];
  const through = matches ? members : [];
  return { personId: person.personId, on, matches, included, listed, excluded, through, inForce };
}

/**
 * Whether one relationship makes its Person a member on `on`: it matches a group, or its Person is
 * listed, and the Person is not excluded (exclusions are the Person's, from every relationship).
 */
export function relationshipIsMember(verdict: PersonVerdict, relationshipId: Id): boolean {
  return verdict.matches && verdict.through.includes(relationshipId);
}

/** Every Person the facts name, each with their own facts. */
export function byPerson(facts: readonly RelationshipFacts[]): Map<Id, RelationshipFacts[]> {
  const persons = new Map<Id, RelationshipFacts[]>();
  for (const item of facts) persons.set(item.personId, [...(persons.get(item.personId) ?? []), item]);
  return persons;
}

const sortedIds = (ids: readonly Id[]): Id[] => [...new Set(ids)].sort();

/**
 * The definition in one canonical form: Persons sorted and without repeats, predicate values
 * sorted, groups kept in the author's order (an explanation names a group by its position). Two
 * definitions with the same canonical form address the same people on every date.
 */
export function canonicalDefinition(definition: AudienceDefinition): AudienceDefinition {
  const group = (criteria: AudienceGroup): AudienceGroup => criteria.map((predicate) => {
    if (predicate.kind === 'manages_people') return predicate;
    return { ...predicate, values: [...new Set<string>(predicate.values)].sort() } as RelationshipPredicate;
  });
  return {
    groups: definition.groups.map(group),
    persons: sortedIds(definition.persons),
    exclusions: { groups: definition.exclusions.groups.map(group), persons: sortedIds(definition.exclusions.persons) },
  };
}

/** The text a definition's hash is taken over: its canonical form as JSON with sorted keys. */
export function definitionText(definition: AudienceDefinition): string {
  const sortKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sortKeys(item)]));
    }
    return value;
  };
  return JSON.stringify(sortKeys(canonicalDefinition(definition)));
}

/** Whether a definition addresses anybody at all by construction (a group, or a listed Person). */
export const addressesAnyone = (definition: AudienceDefinition): boolean => definition.groups.length > 0 || definition.persons.length > 0;
