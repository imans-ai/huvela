/**
 * What a field group's card shows: its values in force as labelled lines, pure (the caller passes
 * the translator and formatters). A group with nothing recorded shows one "not recorded" line.
 */
import type { FieldGroup, PersonalData } from './types';

export interface Line {
  readonly label: string;
  readonly value: string;
}

export interface Formatters {
  readonly t: (key: string, params?: Record<string, unknown>) => string;
  readonly date: (value: string) => string;
  readonly country: (code: string) => string;
  /** The label of a catalog code (marital status, education level). */
  readonly code: (kind: 'marital_status' | 'education', code: string) => string;
}

const KEY = 'huvela.people.identity_personal_data';

/**
 * Whether a card shows its lines' labels: a group with a single line (a birth date, a marital
 * status, a personal phone) is already named by the card's heading, so its label is left to
 * screen readers instead of repeating the heading.
 */
export const labelsShown = (lines: readonly Line[]): boolean => lines.length > 1;

/** The lines of a group, as its card shows them. */
export function linesOf(group: FieldGroup, data: PersonalData, f: Formatters): Line[] {
  const field = (name: string, value: string | null | undefined): Line | null => (value ? { label: f.t(`${KEY}.fields.${name}`), value } : null);
  const civil = data.civil;
  const contact = data.contact;
  const profile = data.profile;
  let lines: (Line | null)[] = [];
  switch (group) {
    case 'names':
      lines = [field('social_name', civil?.socialName), field('legal_name', civil?.legalName)];
      break;
    case 'sex':
      lines = [civil?.sex ? { label: f.t(`${KEY}.groups.sex.title`), value: f.t(`huvela.people.identity_persons.sex.${civil.sex}`) } : null];
      break;
    case 'birth':
      lines = [field('birth_date', civil?.birthDate ? f.date(civil.birthDate) : null), field('birth_place', [civil?.birthPlace, civil?.birthCountry ? f.country(civil.birthCountry) : null].filter(Boolean).join(', '))];
      break;
    case 'marital_status':
      lines = [civil?.maritalStatus ? { label: f.t(`${KEY}.groups.marital_status.title`), value: f.code('marital_status', civil.maritalStatus) } : null];
      break;
    case 'education':
      lines = [civil?.educationLevel ? { label: f.t(`${KEY}.groups.education.title`), value: f.code('education', civil.educationLevel) } : null];
      break;
    case 'nationality':
      lines = [civil && civil.nationalities.length > 0 ? { label: f.t(`${KEY}.groups.nationality.title`), value: civil.nationalities.map(f.country).join(', ') } : null];
      break;
    case 'personal_phone':
      lines = [field('personal_phone', contact?.personalPhone), field('other_phone', contact?.otherPhone)];
      break;
    case 'personal_email':
      lines = [field('personal_email', contact?.personalEmail)];
      break;
    case 'address':
      lines = (data.addresses ?? []).map(address => ({
        label: f.t(`${KEY}.address_types.${address.type}`),
        value: [address.line1, address.line2, address.district, [address.postalCode, address.city].filter(Boolean).join(' '), address.region, f.country(address.country)].filter(Boolean).join(', ')
          + (address.next ? ` · ${f.t(`${KEY}.address_next`, { date: f.date(address.next.from), city: address.next.city })}` : ''),
      }));
      break;
    case 'emergency_contacts':
      lines = (data.emergencyContacts ?? []).map(contact => ({
        label: `${contact.position}. ${contact.name} (${f.t(`${KEY}.relations.${contact.relation}`)})`,
        value: [contact.phone, contact.otherPhone].filter(Boolean).join(' · '),
      }));
      break;
    case 'immigration':
      lines = (data.immigration ?? []).map(permit => ({
        label: `${f.t(`${KEY}.immigration_statuses.${permit.status}`)} · ${f.country(permit.country)}`,
        value: permit.validTo
          ? f.t(`${KEY}.permit_until`, { from: f.date(permit.validFrom), to: f.date(permit.validTo) })
          : f.t(`${KEY}.permit_since`, { from: f.date(permit.validFrom) }),
      }));
      break;
    case 'preferred_name':
      lines = [field('preferred_name', profile?.preferredName)];
      break;
    case 'pronouns':
      lines = [field('pronouns', profile?.pronouns)];
      break;
    case 'profile':
      lines = [
        field('about', profile?.about),
        profile && profile.languages.length > 0
          ? { label: f.t(`${KEY}.fields.languages`), value: profile.languages.map(item => `${item.code} (${f.t(`${KEY}.language_levels.${item.level}`)})`).join(', ') }
          : null,
        profile && profile.links.length > 0 ? { label: f.t(`${KEY}.fields.links`), value: profile.links.map(item => item.label).join(', ') } : null,
      ];
      break;
  }
  const shown = lines.filter((line): line is Line => line !== null);
  return shown.length > 0 ? shown : [{ label: f.t(`${KEY}.groups.${group}.title`), value: f.t(`${KEY}.not_recorded`) }];
}

/**
 * The Person's data as it would be once a request is applied: the current data with the group's
 * proposed values laid over it, for `linesOf` to show side by side with the current lines.
 */
export function withProposed(group: FieldGroup, current: PersonalData, proposed: Readonly<Record<string, unknown>>, effectiveDate: string): PersonalData {
  const civil = current.civil ?? { legalName: '', givenNames: null, familyNames: null, socialName: null, sex: null, maritalStatus: null, educationLevel: null, nationalities: [], birthDate: null, birthPlace: null, birthCountry: null };
  const contact = current.contact ?? { personalEmail: null, personalPhone: null, otherPhone: null, since: null };
  const profile = current.profile ?? { preferredName: null, pronouns: null, about: null, languages: [], links: [], hasPhoto: false, publication: { pronouns: false, birthday: false, personalPhone: false, about: false, languages: false, links: false, photo: false } };
  switch (group) {
    case 'address': {
      const address = { line2: null, district: null, region: null, postalCode: null, ...proposed, since: effectiveDate, next: null } as unknown as NonNullable<PersonalData['addresses']>[number];
      return { ...current, addresses: [address] };
    }
    case 'emergency_contacts':
      return { ...current, emergencyContacts: ((proposed.contacts ?? []) as { name: string; relation: string; phone: string }[]).map((item, index) => ({ position: index + 1, name: item.name, relation: item.relation as never, phone: item.phone, otherPhone: null })) };
    case 'immigration':
      return { ...current, immigration: [{ status: proposed.status as never, permitNumber: (proposed.permitNumber ?? null) as string | null, country: String(proposed.country ?? ''), validFrom: String(proposed.validFrom ?? effectiveDate), validTo: (proposed.validTo ?? null) as string | null, expiry: 'valid', hasDocument: false }] };
    case 'personal_phone':
    case 'personal_email':
      return { ...current, contact: { ...contact, ...proposed } as typeof contact };
    case 'profile':
    case 'preferred_name':
    case 'pronouns':
      return { ...current, profile: { ...profile, ...proposed } as typeof profile };
    default:
      return { ...current, civil: { ...civil, ...proposed } as typeof civil };
  }
}
