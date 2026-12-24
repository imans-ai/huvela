/**
 * The change form's state per field group, pure: what it starts from (the values in force) and
 * what it sends (only the group's fields, blanks as `null`). The server checks the values again
 * and names the field at fault.
 */
import type { EmergencyRelation, FieldGroup, LanguageLevel, PersonalData } from './types';

export interface EmergencyRow {
  name: string;
  relation: EmergencyRelation;
  phone: string;
}

/** Every plain field a group's form may show, as text ('' for nothing). */
export interface ChangeFields {
  personalPhone: string;
  otherPhone: string;
  personalEmail: string;
  type: string;
  line1: string;
  line2: string;
  district: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  status: string;
  permitNumber: string;
  validFrom: string;
  validTo: string;
  legalName: string;
  givenNames: string;
  familyNames: string;
  socialName: string;
  maritalStatus: string;
  educationLevel: string;
  sex: string;
  birthDate: string;
  birthPlace: string;
  birthCountry: string;
  preferredName: string;
  pronouns: string;
  about: string;
}

const EMPTY_FIELDS: ChangeFields = {
  personalPhone: '',
  otherPhone: '',
  personalEmail: '',
  type: 'residential',
  line1: '',
  line2: '',
  district: '',
  city: '',
  region: '',
  postalCode: '',
  country: '',
  status: 'temporary_residence',
  permitNumber: '',
  validFrom: '',
  validTo: '',
  legalName: '',
  givenNames: '',
  familyNames: '',
  socialName: '',
  maritalStatus: '',
  educationLevel: '',
  sex: '',
  birthDate: '',
  birthPlace: '',
  birthCountry: '',
  preferredName: '',
  pronouns: '',
  about: '',
};

/** The form's state: plain fields as text, and the lists of the groups that have them. */
/** A type alias, not an interface: the form's state must be assignable to `UForm`'s `Record<string, unknown>`. */
export type ChangeState = {
  fields: ChangeFields;
  nationalities: string[];
  contacts: EmergencyRow[];
  languages: { code: string; level: LanguageLevel }[];
  links: { label: string; url: string }[];
};

/** The groups whose values are dated (a Timeline): the form asks from when. */
export const DATED_GROUPS: readonly FieldGroup[] = ['address', 'personal_phone', 'personal_email', 'names', 'marital_status', 'education', 'nationality', 'sex', 'birth'];

const text = (value: string | null | undefined) => value ?? '';

/** The form's starting state for a group, from the values in force. */
export function initialState(group: FieldGroup, data: PersonalData | null): ChangeState {
  const civil = data?.civil ?? null;
  const contact = data?.contact ?? null;
  const residential = data?.addresses?.find(item => item.type === 'residential') ?? null;
  const immigration = data?.immigration?.[0] ?? null;
  const profile = data?.profile ?? null;
  const fields: ChangeFields = { ...EMPTY_FIELDS };
  switch (group) {
    case 'personal_phone':
      Object.assign(fields, { personalPhone: text(contact?.personalPhone), otherPhone: text(contact?.otherPhone) });
      break;
    case 'personal_email':
      fields.personalEmail = text(contact?.personalEmail);
      break;
    case 'address':
      Object.assign(fields, {
        type: residential?.type ?? 'residential',
        line1: text(residential?.line1),
        line2: text(residential?.line2),
        district: text(residential?.district),
        city: text(residential?.city),
        region: text(residential?.region),
        postalCode: text(residential?.postalCode),
        country: residential?.country ?? '',
      });
      break;
    case 'immigration':
      Object.assign(fields, {
        status: immigration?.status ?? 'temporary_residence',
        permitNumber: text(immigration?.permitNumber),
        country: immigration?.country ?? '',
        validFrom: text(immigration?.validFrom),
        validTo: text(immigration?.validTo),
      });
      break;
    case 'names':
      Object.assign(fields, {
        legalName: text(civil?.legalName),
        givenNames: text(civil?.givenNames),
        familyNames: text(civil?.familyNames),
        socialName: text(civil?.socialName),
      });
      break;
    case 'marital_status':
      fields.maritalStatus = text(civil?.maritalStatus);
      break;
    case 'education':
      fields.educationLevel = text(civil?.educationLevel);
      break;
    case 'sex':
      fields.sex = civil?.sex ?? '';
      break;
    case 'birth':
      Object.assign(fields, { birthDate: text(civil?.birthDate), birthPlace: text(civil?.birthPlace), birthCountry: text(civil?.birthCountry) });
      break;
    case 'preferred_name':
      fields.preferredName = text(profile?.preferredName);
      break;
    case 'pronouns':
      fields.pronouns = text(profile?.pronouns);
      break;
    case 'profile':
      fields.about = text(profile?.about);
      break;
    default:
      break;
  }
  return {
    fields,
    nationalities: [...(civil?.nationalities ?? [])],
    contacts: (data?.emergencyContacts ?? []).map(item => ({ name: item.name, relation: item.relation, phone: item.phone })),
    languages: (profile?.languages ?? []).map(item => ({ ...item })),
    links: (profile?.links ?? []).map(item => ({ ...item })),
  };
}

const orNull = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** What the form sends for a group. */
export function payloadOf(group: FieldGroup, state: ChangeState): Record<string, unknown> {
  const field = (key: keyof ChangeFields) => orNull(state.fields[key]);
  switch (group) {
    case 'personal_phone':
      return { personalPhone: field('personalPhone'), otherPhone: field('otherPhone') };
    case 'personal_email':
      return { personalEmail: field('personalEmail') };
    case 'address':
      return {
        type: state.fields.type,
        line1: state.fields.line1,
        line2: field('line2'),
        district: field('district'),
        city: state.fields.city,
        region: field('region'),
        postalCode: field('postalCode'),
        country: state.fields.country,
      };
    case 'immigration':
      return { status: state.fields.status, permitNumber: field('permitNumber'), country: state.fields.country, validFrom: state.fields.validFrom, validTo: field('validTo') };
    case 'names':
      return { legalName: state.fields.legalName, givenNames: field('givenNames'), familyNames: field('familyNames'), socialName: field('socialName') };
    case 'marital_status':
      return { maritalStatus: field('maritalStatus') };
    case 'education':
      return { educationLevel: field('educationLevel') };
    case 'nationality':
      return { nationalities: state.nationalities };
    case 'sex':
      return { sex: field('sex') };
    case 'birth':
      return { birthDate: field('birthDate'), birthPlace: field('birthPlace'), birthCountry: field('birthCountry') };
    case 'preferred_name':
      return { preferredName: field('preferredName') };
    case 'pronouns':
      return { pronouns: field('pronouns') };
    case 'profile':
      return { about: field('about'), languages: state.languages.filter(item => item.code.trim() !== ''), links: state.links.filter(item => item.url.trim() !== '') };
    case 'emergency_contacts':
      return { contacts: state.contacts.filter(item => item.name.trim() !== '' || item.phone.trim() !== '') };
  }
}
