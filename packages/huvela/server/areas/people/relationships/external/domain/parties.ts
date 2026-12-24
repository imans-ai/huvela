/**
 * External Parties: the company or institution that takes part in an Employment Relationship
 * without being the Legal Entity. Pure: roles, types and the shape of a party's input.
 */

/** What an External Party may be to a relationship. */
export const EXTERNAL_PARTY_ROLES = [
  'agency', 'provider', 'contractor_company', 'school', 'training_entity',
  'training_provider', 'occupational_clinic', 'safety_consultancy', 'assistance_provider',
] as const;
export type ExternalPartyRole = (typeof EXTERNAL_PARTY_ROLES)[number];

/**
 * An organisation (a company, a school) or a natural person (an intern's supervisor at the school,
 * a sole trader). A natural person's party is personal data, declared in the Processing Registry.
 */
export const EXTERNAL_PARTY_TYPES = ['organization', 'natural_person'] as const;
export type ExternalPartyType = (typeof EXTERNAL_PARTY_TYPES)[number];

export const isExternalPartyRole = (value: unknown): value is ExternalPartyRole => (EXTERNAL_PARTY_ROLES as readonly unknown[]).includes(value);

/** The roles, without repeats, in the declared order; unknown values dropped. */
export function cleanRoles(roles: readonly unknown[]): ExternalPartyRole[] {
  return EXTERNAL_PARTY_ROLES.filter(role => roles.includes(role));
}

/** A name as stored: trimmed, inner spaces collapsed; `null` when empty or longer than 200. */
export function cleanPartyName(raw: string | null | undefined): string | null {
  const name = (raw ?? '').trim().replace(/\s+/g, ' ');
  return name.length === 0 || name.length > 200 ? null : name;
}

/** Folded text for search and duplicate checks: lower case, no accents, single spaces. */
export function foldPartyName(name: string): string {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Whether a party holds one of the roles a rule asks for (any party satisfies an empty list). */
export function holdsOneOf(roles: readonly ExternalPartyRole[], wanted: readonly ExternalPartyRole[]): boolean {
  return wanted.length === 0 || wanted.some(role => roles.includes(role));
}
