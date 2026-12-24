/**
 * The warnings `checkPublication` gives before an announcement publishes. Pure: the read gathers
 * the counts and this decides. A warning never refuses; `publish` refuses only while one is not
 * acknowledged by its code.
 *
 * - `audience_size`: the announcement addresses nobody today, or a large crowd (500 people or more).
 * - `outside_working_hours`: it publishes before 08:00, from 18:00 or at a weekend in the Issuer's zone.
 * - `collision`: another announcement for the same Audience in the same Space publishes that day.
 * - `outside_space`: a safety or operations announcement whose Audience reaches people the Space
 *   does not admit (the agency's external workers at a plant, outside the Company Space).
 * - `missing_variant`: it reaches people of more than one country and has one language only.
 * - `fewer_than_three`: it requires confirmation and addresses fewer than three people; `publish`
 *   refuses it whatever is acknowledged: a Document with an Acceptance fits such a case.
 * - `needs_policy_document`: it requires confirmation, is about safety or people, and links no
 *   Policy Document: does it need a legal acknowledgement?
 *
 * - `missing_alternative_text`: an image of it has no alternative text, required on official
 *   announcements so that readers who cannot see it are told what it shows.
 */
export const WARNING_CODES = [
  'audience_size',
  'outside_working_hours',
  'collision',
  'outside_space',
  'missing_variant',
  'fewer_than_three',
  'needs_policy_document',
  'missing_alternative_text',
] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

/** From this many addressed people an announcement warns about its reach. */
export const LARGE_AUDIENCE = 500;

/** The categories whose announcements warn about people outside the Space. */
export const ON_SITE_CATEGORIES = ['safety', 'operations'] as const;

/** The categories whose confirmation-required announcements ask whether a Policy Document is needed. */
export const BINDING_CATEGORIES = ['safety', 'people'] as const;

export interface PublicationWarning {
  readonly code: WarningCode;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface WarningFacts {
  /** People the announcement addresses on its publication date. */
  readonly addressed: number;
  /** People its Audience reaches whom the Space does not admit. */
  readonly outsideSpace: number;
  readonly category: string;
  readonly outsideWorkingHours: boolean;
  /** Other announcements for the same Audience in the same Space publishing that day. */
  readonly collisions: number;
  /** The countries of the Legal Entities the addressed people work for. */
  readonly countries: number;
  readonly variants: number;
  readonly confirmationRequired?: boolean;
  readonly policyLinked?: boolean;
  /** Images of the version without alternative text. */
  readonly imagesWithoutAltText?: number;
}

export function publicationWarnings(facts: WarningFacts): PublicationWarning[] {
  const warnings: PublicationWarning[] = [];
  if (facts.addressed === 0 || facts.addressed >= LARGE_AUDIENCE) warnings.push({ code: 'audience_size', params: { count: facts.addressed } });
  if (facts.outsideWorkingHours) warnings.push({ code: 'outside_working_hours', params: {} });
  if (facts.collisions > 0) warnings.push({ code: 'collision', params: { count: facts.collisions } });
  if (facts.outsideSpace > 0 && (ON_SITE_CATEGORIES as readonly string[]).includes(facts.category)) {
    warnings.push({ code: 'outside_space', params: { count: facts.outsideSpace } });
  }
  if (facts.countries > 1 && facts.variants < 2) warnings.push({ code: 'missing_variant', params: { countries: facts.countries } });
  if (facts.confirmationRequired && facts.addressed < 3) warnings.push({ code: 'fewer_than_three', params: { count: facts.addressed } });
  if (facts.confirmationRequired && !facts.policyLinked && (BINDING_CATEGORIES as readonly string[]).includes(facts.category)) {
    warnings.push({ code: 'needs_policy_document', params: {} });
  }
  if ((facts.imagesWithoutAltText ?? 0) > 0) warnings.push({ code: 'missing_alternative_text', params: { count: facts.imagesWithoutAltText ?? 0 } });
  return warnings;
}

/** The codes of `warnings` that `acknowledged` leaves open, in the warnings' order. */
export function unacknowledged(warnings: readonly PublicationWarning[], acknowledged: readonly string[]): WarningCode[] {
  return warnings.map(warning => warning.code).filter(code => !acknowledged.includes(code));
}
