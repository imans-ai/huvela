/**
 * The closed lists and value shapes of the group's records, apart from the tables so that the
 * area's schema list exports tables only.
 */

export const ADDRESS_TYPES = ['residential', 'correspondence'] as const;
export type AddressType = (typeof ADDRESS_TYPES)[number];

/** How the person is related to an emergency contact. */
export const EMERGENCY_RELATIONS = ['spouse', 'partner', 'parent', 'child', 'sibling', 'relative', 'friend', 'other'] as const;
export type EmergencyRelation = (typeof EMERGENCY_RELATIONS)[number];

/** The right to live and work in the country of a relationship. */
export const IMMIGRATION_STATUSES = ['permanent_residence', 'temporary_residence', 'work_visa', 'refugee', 'other'] as const;
export type ImmigrationStatus = (typeof IMMIGRATION_STATUSES)[number];

/** Self-assessed level of a language (CEFR-like, without the letters). */
export const LANGUAGE_LEVELS = ['basic', 'intermediate', 'advanced', 'native'] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

/** The opt-in fields of the Directory: each published only when the person chose so. */
export const PUBLICATION_FIELDS = ['pronouns', 'birthday', 'personalPhone', 'about', 'languages', 'links', 'photo'] as const;
export type PublicationField = (typeof PUBLICATION_FIELDS)[number];
export type Publication = Readonly<Record<PublicationField, boolean>>;

export interface Language {
  /** BCP 47 language tag (`pt`, `en`, `es`). */
  readonly code: string;
  readonly level: LanguageLevel;
}

export interface ProfileLink {
  readonly label: string;
  readonly url: string;
}
