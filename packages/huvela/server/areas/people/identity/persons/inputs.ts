/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: names, codes, schemes and dates are checked by the group.
 */
import { z } from 'zod';
import { DISPLAY_NAME_PURPOSES } from '../../../../kernel/people-port';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { PEOPLE_LIST_SORTS } from './list';
import { IDENTIFIER_SOURCES, SEX_IN_DOCUMENTS } from './schema';

const name = z.string().max(300).nullish();
const code = z.string().trim().max(64).nullish();
const country = z.string().trim().length(2);
/** A query-string flag: `true` or `false`. */
const flag = z.enum(['true', 'false']).transform(value => value === 'true');

export const civilIdentityValues = z.object({
  legalName: z.string().max(300),
  givenNames: name,
  familyNames: name,
  socialName: name,
  socialGivenNames: name,
  socialFamilyNames: name,
  sex: z.enum(SEX_IN_DOCUMENTS).nullish(),
  maritalStatus: code,
  nationalities: z.array(country).max(5).optional(),
  educationLevel: code,
  birthDate: LocalDate.schema.nullish(),
  birthPlace: name,
  birthCountry: country.nullish(),
  parentNames: z.array(z.string().max(300)).max(4).optional(),
  packData: z.record(z.string().max(20), z.record(z.string().max(60), z.unknown())).optional(),
});

export const identifierInput = z.object({
  scheme: z.string().trim().min(1).max(40),
  issuingCountry: country.nullish(),
  value: z.string().max(64),
  validFrom: LocalDate.schema.nullish(),
  validTo: LocalDate.schema.nullish(),
  source: z.enum(IDENTIFIER_SOURCES).optional(),
  verified: z.boolean().optional(),
});

export const createPersonInput = z.object({
  civilIdentity: civilIdentityValues.extend({ from: LocalDate.schema.nullish() }),
  identifiers: z.array(identifierInput).max(10).optional(),
});

export const personQuery = z.object({ personId: Id.schema });

export const civilIdentityQuery = z.object({
  personId: Id.schema,
  on: LocalDate.schema.optional(),
  includeSuperseded: flag.optional(),
});

export const changeCivilIdentityInput = z.object({
  personId: Id.schema,
  kind: z.enum(['change', 'correction']),
  from: LocalDate.schema,
  values: civilIdentityValues,
  reason: z.string().max(500).nullish(),
});

export const identifiersQuery = z.object({
  personId: Id.schema,
  on: LocalDate.schema.optional(),
  includeCorrected: flag.optional(),
});

export const addIdentifierInput = identifierInput.extend({ personId: Id.schema });

export const identifierRef = z.object({ id: Id.schema });

export const endIdentifierInput = z.object({ id: Id.schema, on: LocalDate.schema, reason: z.string().max(500).nullish() });

export const correctIdentifierInput = z.object({
  id: Id.schema,
  value: z.string().max(64),
  scheme: z.string().trim().min(1).max(40).nullish(),
  issuingCountry: country.nullish(),
  reason: z.string().max(500),
});

export const lookupInput = z.object({
  scheme: z.string().trim().min(1).max(40),
  issuingCountry: country.nullish(),
  value: z.string().max(64),
  reason: z.string().max(500).nullish(),
});

export const duplicatesQuery = z.object({ personId: Id.schema });

export const duplicatesDraftInput = z.object({
  draft: z.object({
    legalName: z.string().max(300),
    socialName: name,
    birthDate: LocalDate.schema.nullish(),
    emails: z.array(z.string().max(200)).max(5).optional(),
    phones: z.array(z.string().max(40)).max(5).optional(),
  }),
});

export const listQuery = z.object({
  text: z.string().max(200).optional(),
  worklist: z.string().max(80).optional(),
  /** Filter values as a JSON object of strings (`{"relationships-core.kind":"intern"}`). */
  filters: z.string().max(2000).optional().transform((value, context) => {
    if (!value) return undefined;
    try {
      const parsed = z.record(z.string().max(80), z.string().max(200)).safeParse(JSON.parse(value));
      if (parsed.success) return parsed.data;
    }
    catch {
      // Reported below.
    }
    context.addIssue({ code: 'custom', message: 'filters is a JSON object of strings' });
    return z.NEVER;
  }),
  sort: z.enum(PEOPLE_LIST_SORTS).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

/** Names for screens: any purpose but `legal`, which a screen asks only inside a Person's record. */
export const namesQuery = z.object({
  ids: z.string().max(4000).transform(value => value.split(',').filter(item => item.length > 0)).pipe(z.array(Id.schema).max(100)),
  purpose: z.enum(DISPLAY_NAME_PURPOSES).exclude(['legal']).default('everyday'),
});

export const pickerQuery = z.object({
  text: z.string().max(200),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const schemesQuery = z.object({ country: country.optional() });

export const settingsQuery = z.object({});

export const changeSettingInput = z.object({ key: z.string().max(80), value: z.unknown() });
