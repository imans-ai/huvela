/**
 * The values each field group takes, as zod schemas, and their normalisation. A change sends only
 * the fields of its group; what it leaves out keeps its current value, except emergency contacts,
 * which are sent as the whole list, and immigration, whose change is a new dated row.
 */
import { z } from 'zod';
import { LocalDate } from '../../../../kernel/time';
import type { FieldGroup } from './domain/policy';
import { refuse } from './errors';
import { ADDRESS_TYPES, EMERGENCY_RELATIONS, IMMIGRATION_STATUSES, LANGUAGE_LEVELS, PUBLICATION_FIELDS } from './vocabulary';

const text = (max: number) => z.string().trim().max(max).transform(value => (value === '' ? null : value)).nullable();
const required = (max: number) => z.string().trim().min(1).max(max);
const country = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/);
const packData = z.record(z.string().max(20), z.record(z.string().max(60), z.unknown()));
/** A phone number as people type it: digits, spaces, `+`, `(`, `)`, `-` and `.`. */
const phone = z.string().trim().max(40).regex(/^\+?[\d\s().-]{6,}$/);
const optionalPhone = z.union([phone, z.literal('').transform(() => null), z.null()]);
const email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);

export const groupValues = {
  profile: z.object({
    about: text(1000).optional(),
    languages: z.array(z.object({ code: z.string().trim().min(2).max(12), level: z.enum(LANGUAGE_LEVELS) })).max(10).optional(),
    links: z.array(z.object({ label: required(80), url: z.string().trim().max(300).regex(/^https?:\/\/[^\s]+$/i) })).max(5).optional(),
    publication: z.object(Object.fromEntries(PUBLICATION_FIELDS.map(field => [field, z.boolean()])) as Record<(typeof PUBLICATION_FIELDS)[number], z.ZodBoolean>).partial().optional(),
    /** Removes the photo (the Document stays with the person's documents). */
    removePhoto: z.literal(true).optional(),
  }).strict(),
  preferred_name: z.object({ preferredName: text(120) }).strict(),
  pronouns: z.object({ pronouns: text(60) }).strict(),
  personal_phone: z.object({ personalPhone: optionalPhone.optional(), otherPhone: optionalPhone.optional() }).strict(),
  personal_email: z.object({ personalEmail: z.union([email, z.literal('').transform(() => null), z.null()]) }).strict(),
  emergency_contacts: z.object({
    contacts: z.array(z.object({ name: required(200), relation: z.enum(EMERGENCY_RELATIONS), phone, otherPhone: optionalPhone.optional() }).strict()).max(5),
  }).strict(),
  address: z.object({
    type: z.enum(ADDRESS_TYPES),
    line1: required(200),
    line2: text(200).optional(),
    district: text(120).optional(),
    city: required(120),
    region: text(120).optional(),
    postalCode: text(20).optional(),
    country,
    packData: packData.optional(),
  }).strict(),
  immigration: z.object({
    status: z.enum(IMMIGRATION_STATUSES),
    permitNumber: text(60).optional(),
    country,
    validFrom: LocalDate.schema,
    validTo: LocalDate.schema.nullable().optional(),
  }).strict(),
  names: z.object({
    legalName: required(300).optional(),
    givenNames: text(300).optional(),
    familyNames: text(300).optional(),
    socialName: text(300).optional(),
    socialGivenNames: text(300).optional(),
    socialFamilyNames: text(300).optional(),
  }).strict(),
  marital_status: z.object({ maritalStatus: text(64) }).strict(),
  education: z.object({ educationLevel: text(64) }).strict(),
  nationality: z.object({ nationalities: z.array(country).max(5) }).strict(),
  sex: z.object({ sex: z.enum(['female', 'male', 'unspecified']).nullable() }).strict(),
  birth: z.object({ birthDate: LocalDate.schema.nullable().optional(), birthPlace: text(300).optional(), birthCountry: country.nullable().optional() }).strict(),
} satisfies Record<FieldGroup, z.ZodType>;

export type GroupValues<G extends FieldGroup> = z.output<(typeof groupValues)[G]>;
export type AnyGroupValues = { [G in FieldGroup]: GroupValues<G> }[FieldGroup];

/** The values of a change, checked against its group's shape; a refusal names the first field at fault. */
export function parseValues<G extends FieldGroup>(group: G, values: unknown): GroupValues<G> {
  const schema: z.ZodType = groupValues[group];
  const parsed = schema.safeParse(values ?? {});
  if (parsed.success) return parsed.data as GroupValues<G>;
  const issue = parsed.error.issues[0]!;
  const rule = issue.code === 'unrecognized_keys' ? 'field_not_in_group' : 'invalid_value';
  throw refuse('invalid_input', rule, ['values', ...issue.path.map(String)]);
}

/** A group's values without the keys that were not sent. */
export function sentKeys(values: object): string[] {
  return Object.entries(values).filter(([, value]) => value !== undefined).map(([key]) => key);
}
