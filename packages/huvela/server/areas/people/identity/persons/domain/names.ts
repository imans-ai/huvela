/**
 * Names: one authoritative legal name with optional parts, a social name, a preferred name, and the
 * one function that turns them into a name for a purpose. Pure.
 *
 * | Purpose | Result |
 * | --- | --- |
 * | `everyday` | preferred name, else social name, else a short form of the legal name |
 * | `formal` | social name, else legal name |
 * | `legal` | what the Country Pack renders; the only purpose that may reveal the civil name when a social name exists |
 * | `sort` | family name first when parts exist, else the full string; built from the name `formal` shows |
 * | `initials` | from the `everyday` name |
 *
 * The derived names stored beside a civil identity (short, formal, sort, search text) are built
 * here from the same rules, so a list can sort and search without ever holding a civil name that a
 * social name hides.
 */
import type { DisplayNamePurpose } from '../../../../../kernel/people-port';

/** The names of a Person as the rendering needs them. Parts are optional; the legal name is not. */
export interface PersonNames {
  /** The full civil name, authoritative. */
  readonly legalName: string;
  readonly givenNames?: string | null;
  readonly familyNames?: string | null;
  /** The social name (nome social), which replaces the civil name everywhere but legal output. */
  readonly socialName?: string | null;
  readonly socialGivenNames?: string | null;
  readonly socialFamilyNames?: string | null;
  /** The name the person goes by day to day (the profile's; never replaces the social name in formal output). */
  readonly preferredName?: string | null;
  /** The legal rendering the Country Pack produced, when it differs from the plain legal name. */
  readonly legalRendering?: string | null;
}

/** The names derived from a civil identity for lists, sorting and search; none reveals a civil name hidden by a social name. */
export interface DerivedNames {
  /** The everyday name without a preferred name: the social name, else the short legal name. */
  readonly shortName: string;
  /** The `formal` name. */
  readonly formalName: string;
  /** The `sort` name. */
  readonly sortName: string;
  /** Lowercase, unaccented words of the names above, for matching a typed query. */
  readonly searchText: string;
}

/** Trims and collapses inner spaces; an empty value is `null`. */
export function cleanName(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

const words = (value: string): string[] => value.split(' ').filter(word => word.length > 0);

/** The first given name and the last family name, from the parts when there are any, else from the full string. */
function shortForm(full: string, given: string | null, family: string | null): string {
  if (given && family) return `${words(given)[0]} ${words(family).at(-1)}`;
  const all = words(full);
  return all.length > 1 ? `${all[0]} ${all.at(-1)}` : full;
}

/** The family name first, when both parts exist. */
function sortForm(full: string, given: string | null, family: string | null): string {
  return given && family ? `${family}, ${given}` : full;
}

function initialsOf(name: string): string {
  const all = words(name);
  const first = Array.from(all[0] ?? '')[0] ?? '';
  const last = all.length > 1 ? Array.from(all.at(-1) ?? '')[0] ?? '' : '';
  return `${first}${last}`.toLocaleUpperCase();
}

interface Cleaned {
  readonly legal: string;
  readonly given: string | null;
  readonly family: string | null;
  readonly social: string | null;
  readonly socialGiven: string | null;
  readonly socialFamily: string | null;
  readonly preferred: string | null;
}

function clean(person: PersonNames): Cleaned {
  return {
    legal: cleanName(person.legalName) ?? '',
    given: cleanName(person.givenNames),
    family: cleanName(person.familyNames),
    social: cleanName(person.socialName),
    socialGiven: cleanName(person.socialGivenNames),
    socialFamily: cleanName(person.socialFamilyNames),
    preferred: cleanName(person.preferredName),
  };
}

const shortOf = (names: Cleaned) => names.social ?? shortForm(names.legal, names.given, names.family);

/**
 * The name of a Person for a purpose. `legal` returns the pack's rendering when one is given, else
 * the legal name: callers outside this module never hold the civil name, they ask
 * `displayNames(ctx, …, 'legal')`, which goes through the access module and logs the use.
 */
export function displayName(person: PersonNames, purpose: DisplayNamePurpose): string {
  const names = clean(person);
  switch (purpose) {
    case 'everyday':
      return names.preferred ?? shortOf(names);
    case 'formal':
      return names.social ?? names.legal;
    case 'legal':
      return cleanName(person.legalRendering) ?? names.legal;
    case 'sort':
      return names.social ? sortForm(names.social, names.socialGiven, names.socialFamily) : sortForm(names.legal, names.given, names.family);
    case 'initials':
      return initialsOf(names.preferred ?? shortOf(names));
  }
}

/** Lowercase, without accents, words separated by one space. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}@.+]+/gu, ' ').trim();
}

/** The names stored beside a civil identity: none of them contains a civil name hidden by a social name. */
export function derivedNames(person: Omit<PersonNames, 'preferredName' | 'legalRendering'>): DerivedNames {
  const formalName = displayName(person, 'formal');
  const shortName = displayName(person, 'everyday');
  const sortName = displayName(person, 'sort');
  const searchText = [...new Set(foldText(`${formalName} ${shortName}`).split(' '))].join(' ');
  return { shortName, formalName, sortName, searchText };
}

/**
 * The everyday name from the stored derived names and a preferred name, for readers that never see
 * the civil identity itself.
 */
export function everydayFrom(derived: Pick<DerivedNames, 'shortName'>, preferredName: string | null | undefined): string {
  return cleanName(preferredName) ?? derived.shortName;
}

/** Initials from an everyday name. */
export function initialsFrom(everyday: string): string {
  return initialsOf(cleanName(everyday) ?? '');
}
