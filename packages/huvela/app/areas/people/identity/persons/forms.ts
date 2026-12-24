/**
 * The forms of the `identity/persons` client group, as pure state: every input a string (inputs
 * bind strings; empty means "not given"), a zod schema of the route's shape, and the payload a
 * state turns into. No Nuxt, no Vue runtime.
 */
import { z } from 'zod';
import type { CivilIdentityPayload, IdentifierPayload } from './queries';
import type { CivilIdentityEntry } from './types';

const optional = z.string().max(300);

export const civilIdentitySchema = z.object({
  legalName: z.string().trim().min(1).max(300),
  givenNames: optional,
  familyNames: optional,
  socialName: optional,
  socialGivenNames: optional,
  socialFamilyNames: optional,
  sex: z.string(),
  maritalStatus: z.string(),
  nationalities: z.array(z.string().length(2)).max(5),
  educationLevel: z.string(),
  birthDate: z.string(),
  birthPlace: optional,
  birthCountry: z.string(),
  parentOne: optional,
  parentTwo: optional,
});

export type CivilIdentityState = z.infer<typeof civilIdentitySchema>;

/** The state of a civil identity form: empty, or filled from the row in force. */
export function civilIdentityState(entry: CivilIdentityEntry | null): CivilIdentityState {
  return {
    legalName: entry?.legalName ?? '',
    givenNames: entry?.givenNames ?? '',
    familyNames: entry?.familyNames ?? '',
    socialName: entry?.socialName ?? '',
    socialGivenNames: entry?.socialGivenNames ?? '',
    socialFamilyNames: entry?.socialFamilyNames ?? '',
    sex: entry?.sex ?? '',
    maritalStatus: entry?.maritalStatus ?? '',
    nationalities: [...(entry?.nationalities ?? [])],
    educationLevel: entry?.educationLevel ?? '',
    birthDate: entry?.birthDate ?? '',
    birthPlace: entry?.birthPlace ?? '',
    birthCountry: entry?.birthCountry ?? '',
    parentOne: entry?.parentNames?.[0] ?? '',
    parentTwo: entry?.parentNames?.[1] ?? '',
  };
}

const given = (value: string) => (value.trim() === '' ? null : value.trim());

/** What the route receives for a civil identity state. */
export function civilIdentityPayload(state: CivilIdentityState): CivilIdentityPayload {
  return {
    legalName: state.legalName.trim(),
    givenNames: given(state.givenNames),
    familyNames: given(state.familyNames),
    socialName: given(state.socialName),
    socialGivenNames: given(state.socialGivenNames),
    socialFamilyNames: given(state.socialFamilyNames),
    sex: given(state.sex),
    maritalStatus: given(state.maritalStatus),
    nationalities: state.nationalities,
    educationLevel: given(state.educationLevel),
    birthDate: given(state.birthDate),
    birthPlace: given(state.birthPlace),
    birthCountry: given(state.birthCountry),
    parentNames: [state.parentOne, state.parentTwo].map(given).filter((name): name is string => name !== null),
  };
}

export const identifierSchema = z.object({
  scheme: z.string().min(1),
  issuingCountry: z.string().length(2),
  value: z.string().trim().min(1).max(64),
  validFrom: z.string(),
  validTo: z.string(),
  verified: z.boolean(),
});

export type IdentifierState = z.infer<typeof identifierSchema>;

export function identifierState(defaults: { scheme?: string; issuingCountry?: string | null } = {}): IdentifierState {
  return { scheme: defaults.scheme ?? '', issuingCountry: defaults.issuingCountry ?? '', value: '', validFrom: '', validTo: '', verified: false };
}

export function identifierPayload(state: IdentifierState): IdentifierPayload {
  return {
    scheme: state.scheme,
    issuingCountry: given(state.issuingCountry)?.toUpperCase() ?? null,
    value: state.value.trim(),
    validFrom: given(state.validFrom),
    validTo: given(state.validTo),
    verified: state.verified,
  };
}

/** The scheme to offer first: the primary one, else the first. */
export function defaultScheme(schemes: readonly { code: string; primary: boolean }[]): string {
  return schemes.find(scheme => scheme.primary)?.code ?? schemes[0]?.code ?? '';
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Every region the runtime can name, as select options in the reader's language, by name. */
export function countryOptions(locale: string): { value: string; label: string }[] {
  let names: Intl.DisplayNames;
  try {
    names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
  }
  catch {
    return [];
  }
  const options: { value: string; label: string }[] = [];
  for (const first of LETTERS) {
    for (const second of LETTERS) {
      const code = `${first}${second}`;
      const label = names.of(code);
      if (label && label !== code && !/^(?:EU|EZ|UN|QO|XA|XB|ZZ)$/.test(code)) options.push({ value: code, label });
    }
  }
  return options.sort((a, b) => a.label.localeCompare(b.label, locale));
}
