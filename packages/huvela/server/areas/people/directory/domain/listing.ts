/**
 * Who the Directory lists on a date, and what a card may hold, as pure functions.
 *
 * - Listed: a confirmed relationship of a listed kind that has started on or before the date and
 *   whose last day is not before it (removed at the end of the last day). Employees, interns and
 *   officers always; external workers and contractors by the Organization's setting. A pre-hire is
 *   never listed (the incoming card is a separate read); a person on leave stays listed and no
 *   reason is ever shown.
 * - Scope: the whole Organization by default, or only the Legal Entities the viewer works for.
 * - A Visibility Restriction in force on the date removes the Person from every listing.
 * - The card is built field by field from an allow-list (`CARD_FIELDS`); nothing else reaches it.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

/** The kinds of Employment Relationship (ADR 0014 item 3), as the directory reads them. */
export const DIRECTORY_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

/** Kinds that are always listed. */
export const ALWAYS_LISTED: readonly DirectoryKind[] = ['employee', 'intern', 'officer'];

/** Kinds the Organization chooses to list, with their default. */
export const OPTIONAL_KINDS = ['external_worker', 'contractor'] as const;
export type OptionalKind = (typeof OPTIONAL_KINDS)[number];
export const DEFAULT_LISTED_KINDS: Readonly<Record<OptionalKind, boolean>> = { external_worker: true, contractor: false };

/** How far the Directory reaches: the whole Organization, or the viewer's Legal Entities. */
export const DIRECTORY_SCOPES = ['organization', 'legal_entity'] as const;
export type DirectoryScope = (typeof DIRECTORY_SCOPES)[number];

/** The kinds a card shows a badge for: every kind but `employee`. */
export const BADGED_KINDS: readonly DirectoryKind[] = ['intern', 'officer', 'contractor', 'external_worker'];

/** The kinds listed under the Organization's choice of optional kinds. */
export function listedKinds(optional: Readonly<Partial<Record<OptionalKind, boolean>>>): DirectoryKind[] {
  return [...ALWAYS_LISTED, ...OPTIONAL_KINDS.filter(kind => optional[kind] ?? DEFAULT_LISTED_KINDS[kind])];
}

/** A relationship as the listing rule needs it. */
export interface ListingFacts {
  readonly kind: DirectoryKind;
  readonly recordState: 'draft' | 'confirmed' | 'cancelled';
  readonly start: LocalDate;
  /** The last day (inclusive); `null` while open-ended. */
  readonly end: LocalDate | null;
  readonly legalEntityId: Id;
}

/** Why a relationship is or is not in the Directory on a date. */
export type ListingState = 'listed' | 'pre_hire' | 'ended' | 'not_confirmed' | 'kind_not_listed' | 'outside_scope';

/**
 * Whether a relationship is listed on a date. `scope` is `null` for the whole Organization, or the
 * Legal Entities the viewer may see.
 */
export function listingState(facts: ListingFacts, date: LocalDate, kinds: readonly DirectoryKind[], scope: ReadonlySet<Id> | null): ListingState {
  if (facts.recordState !== 'confirmed') return 'not_confirmed';
  if (LocalDate.compare(facts.start, date) > 0) return 'pre_hire';
  if (facts.end !== null && LocalDate.compare(facts.end, date) < 0) return 'ended';
  if (!kinds.includes(facts.kind)) return 'kind_not_listed';
  if (scope !== null && !scope.has(facts.legalEntityId)) return 'outside_scope';
  return 'listed';
}

export const isListed = (facts: ListingFacts, date: LocalDate, kinds: readonly DirectoryKind[], scope: ReadonlySet<Id> | null): boolean =>
  listingState(facts, date, kinds, scope) === 'listed';

/**
 * The Legal Entities a viewer sees: `null` (every one) under the Organization scope, else the
 * entities of the viewer's own relationships listed on the date. A viewer with none sees nobody.
 */
export function scopeOf(scope: DirectoryScope, own: readonly ListingFacts[], date: LocalDate): ReadonlySet<Id> | null {
  if (scope === 'organization') return null;
  return new Set(own.filter(item => isListed(item, date, DIRECTORY_KINDS, null)).map(item => item.legalEntityId));
}

/** A Visibility Restriction's period. */
export interface RestrictionPeriod {
  readonly validFrom: LocalDate;
  /** The last day (inclusive); `null`: until lifted. */
  readonly validTo: LocalDate | null;
  /** The first day it no longer applies; `null`: not lifted. */
  readonly liftedOn: LocalDate | null;
}

/** Whether a restriction is in force on a date. */
export function restrictionInForce(period: RestrictionPeriod, date: LocalDate): boolean {
  if (LocalDate.compare(period.validFrom, date) > 0) return false;
  if (period.validTo !== null && LocalDate.compare(period.validTo, date) < 0) return false;
  return period.liftedOn === null || LocalDate.compare(date, period.liftedOn) < 0;
}

/** The state of a restriction on a date, for the screens. */
export function restrictionState(period: RestrictionPeriod, date: LocalDate): 'scheduled' | 'in_force' | 'ended' | 'lifted' {
  // Lifted from its first day (before it started), it never applies.
  if (period.liftedOn !== null && (LocalDate.compare(period.liftedOn, date) <= 0 || LocalDate.compare(period.liftedOn, period.validFrom) <= 0)) return 'lifted';
  if (LocalDate.compare(period.validFrom, date) > 0) return 'scheduled';
  if (period.validTo !== null && LocalDate.compare(period.validTo, date) < 0) return 'ended';
  return 'in_force';
}

/** Whether two periods share a day (a Person carries one restriction at a time). */
export function periodsOverlap(a: RestrictionPeriod, b: RestrictionPeriod): boolean {
  const lastOf = (period: RestrictionPeriod): LocalDate | null => {
    const lifted = period.liftedOn === null ? null : LocalDate.addDays(period.liftedOn, -1);
    if (period.validTo === null) return lifted;
    if (lifted === null) return period.validTo;
    return LocalDate.compare(lifted, period.validTo) < 0 ? lifted : period.validTo;
  };
  const aLast = lastOf(a);
  const bLast = lastOf(b);
  if (aLast !== null && LocalDate.compare(aLast, a.validFrom) < 0) return false;
  if (bLast !== null && LocalDate.compare(bLast, b.validFrom) < 0) return false;
  const aBeforeB = aLast !== null && LocalDate.compare(aLast, b.validFrom) < 0;
  const bBeforeA = bLast !== null && LocalDate.compare(bLast, a.validFrom) < 0;
  return !aBeforeB && !bBeforeA;
}

// ---------------------------------------------------------------------------------------------
// the card

/** A manager as a card shows one: a colleague in the Directory, or a placeholder for a restricted one. */
export type CardManager
  = | { readonly kind: 'person'; readonly personId: Id; readonly name: string; readonly initials: string }
    | { readonly kind: 'restricted' };

/** The opt-in fields a person published, as the profile group supplies them. */
export interface PublishedFields {
  readonly pronouns?: string | null;
  /** Day and month only, never the year. */
  readonly birthday?: { readonly month: number; readonly day: number } | null;
  readonly personalPhone?: string | null;
  readonly about?: string | null;
  readonly languages?: readonly { readonly code: string; readonly level: string | null }[] | null;
  readonly links?: readonly { readonly label: string; readonly url: string }[] | null;
  /** A link the client can show the published photo from; `null`: initials. */
  readonly photoUrl?: string | null;
}

/** One relationship of a card: where the person works for one Legal Entity. */
export interface CardRelationship {
  readonly relationshipId: Id;
  readonly legalEntityName: string;
  /** `null` for an employee; otherwise the kind, for the badge. */
  readonly badge: DirectoryKind | null;
  readonly jobTitle: string | null;
  readonly unitId: Id | null;
  readonly unitName: string | null;
  readonly manager: CardManager | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly workCity: string | null;
  /** The External Party's name, for a contractor or an external worker; `null` otherwise. */
  readonly externalPartyName: string | null;
}

/** A card of the Directory: one per Person, listing each in-scope relationship. */
export interface DirectoryCard {
  readonly personId: Id;
  /** The everyday name: never a civil name a social name hides. */
  readonly name: string;
  readonly initials: string;
  readonly relationships: readonly CardRelationship[];
  /** The opt-in fields the person published; empty when none. */
  readonly published: PublishedFields;
}

/** Every field a card may hold, by level: the allow-list a test asserts on. */
export const CARD_FIELDS = ['personId', 'name', 'initials', 'relationships', 'published'] as const;
export const CARD_RELATIONSHIP_FIELDS = ['relationshipId', 'legalEntityName', 'badge', 'jobTitle', 'unitId', 'unitName', 'manager', 'workEmail', 'workPhone', 'workCity', 'externalPartyName'] as const;
export const PUBLISHED_FIELDS = ['pronouns', 'birthday', 'personalPhone', 'about', 'languages', 'links', 'photoUrl'] as const;

/** Whatever a source returned, reduced to the allow-listed fields with the right shapes. */
export function publishedFields(source: Readonly<Record<string, unknown>> | null | undefined): PublishedFields {
  if (!source) return {};
  const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null);
  const out: Record<string, unknown> = {};
  const pronouns = text(source.pronouns, 60);
  if (pronouns) out.pronouns = pronouns;
  const birthday = source.birthday as { month?: unknown; day?: unknown } | null | undefined;
  if (birthday && Number.isInteger(birthday.month) && Number.isInteger(birthday.day)) {
    const month = birthday.month as number;
    const day = birthday.day as number;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) out.birthday = { month, day };
  }
  const phone = text(source.personalPhone, 40);
  if (phone) out.personalPhone = phone;
  const about = text(source.about, 2000);
  if (about) out.about = about;
  if (Array.isArray(source.languages)) {
    const languages = source.languages
      .filter((item): item is { code: string; level?: unknown } => typeof item === 'object' && item !== null && typeof (item as { code?: unknown }).code === 'string')
      .map(item => ({ code: item.code.slice(0, 16), level: typeof item.level === 'string' ? item.level.slice(0, 40) : null }));
    if (languages.length > 0) out.languages = languages;
  }
  if (Array.isArray(source.links)) {
    const links = source.links
      .filter((item): item is { label: string; url: string } => typeof item === 'object' && item !== null
        && typeof (item as { label?: unknown }).label === 'string'
        && typeof (item as { url?: unknown }).url === 'string'
        && /^https?:\/\//.test((item as { url: string }).url))
      .map(item => ({ label: item.label.slice(0, 80), url: item.url.slice(0, 500) }));
    if (links.length > 0) out.links = links;
  }
  const photo = text(source.photoUrl, 1000);
  if (photo) out.photoUrl = photo;
  return out as PublishedFields;
}

/** The facts the allow-listed query found for one relationship, before the card is cut from them. */
export interface ListedRelationshipFacts {
  readonly relationshipId: Id;
  readonly kind: DirectoryKind;
  readonly legalEntityName: string;
  readonly jobTitle: string | null;
  readonly unitId: Id | null;
  readonly unitName: string | null;
  readonly manager: CardManager | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly workCity: string | null;
  /** The External Party's name, for a contractor or an external worker; `null` otherwise. */
  readonly externalPartyName: string | null;
}

/** A card relationship, field by field from the allow-list. */
export function cardRelationship(facts: ListedRelationshipFacts): CardRelationship {
  return {
    relationshipId: facts.relationshipId,
    legalEntityName: facts.legalEntityName,
    badge: BADGED_KINDS.includes(facts.kind) ? facts.kind : null,
    jobTitle: facts.jobTitle,
    unitId: facts.unitId,
    unitName: facts.unitName,
    manager: facts.manager,
    workEmail: facts.workEmail,
    workPhone: facts.workPhone,
    workCity: facts.workCity,
    externalPartyName: facts.externalPartyName,
  };
}

/** A card, field by field from the allow-list. */
export function directoryCard(input: { personId: Id; name: string; initials: string; relationships: readonly ListedRelationshipFacts[]; published: Readonly<Record<string, unknown>> | null }): DirectoryCard {
  return {
    personId: input.personId,
    name: input.name,
    initials: input.initials,
    relationships: input.relationships.map(cardRelationship),
    published: publishedFields(input.published),
  };
}

// ---------------------------------------------------------------------------------------------
// search

/** Folds text for matching as the stored search text of names is folded: lower case, no accents, words only. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}@.+]+/gu, ' ').trim();
}

/** The words of a search, folded. */
export const searchWords = (text: string | null | undefined): string[] => fold(text ?? '').split(' ').filter(word => word.length > 0);

/**
 * Whether every word is found in the card's searchable text: the everyday and formal names (which
 * never hold a hidden civil name), the Job titles and the units.
 */
export function matches(words: readonly string[], searchable: readonly (string | null)[]): boolean {
  if (words.length === 0) return true;
  const haystack = fold(searchable.filter((item): item is string => item !== null).join(' '));
  return words.every(word => haystack.includes(word));
}
