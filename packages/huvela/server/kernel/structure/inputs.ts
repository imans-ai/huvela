/**
 * The shapes the structure routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: identifiers, pack data and every rule are checked by the commands.
 */
import { z } from 'zod';
import { listOf, listOfIds, listOfText, listParams } from '../http';
import { Id } from '../ids';
import { LocalDate, TimeZone } from '../time';
import { WORK_LOCATION_KINDS } from './schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const nullableText = (max: number) => optionalText(max).transform(value => value ?? null);
const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const packData = z.record(z.string(), z.unknown()).nullish();

export const addressSchema = z.object({
  street: text(200),
  number: nullableText(20),
  complement: nullableText(100),
  district: nullableText(100),
  city: text(100),
  postalCode: nullableText(20),
}).nullish();

const legalEntityFields = {
  taxIdKind: optionalText(32),
  taxId: text(64),
  legalName: text(200),
  tradeName: optionalText(200),
  currency: z.string().trim().length(3),
  timeZone: TimeZone.schema,
  packData,
};

export const legalEntityInput = z.object({ country: z.string().trim().length(2), ...legalEntityFields });

export const legalEntityChange = z.object(legalEntityFields).partial().extend({
  id: Id.schema,
  reason: optionalText(500).transform(value => value ?? undefined),
});

const attributeFields = {
  name: text(200),
  address: addressSchema,
  subdivision: optionalText(10),
  municipalityCode: optionalText(20),
  timeZone: TimeZone.schema.nullish(),
  packData,
};

export const establishmentInput = z.object({
  legalEntityId: Id.schema,
  registrationKind: optionalText(32),
  registrationNumber: text(64),
  headOffice: z.boolean().optional(),
  openedOn: LocalDate.schema.nullish(),
  ...attributeFields,
});

export const establishmentChange = z.object({
  id: Id.schema,
  from: LocalDate.schema.nullish(),
  headOffice: z.boolean().optional(),
  name: attributeFields.name.optional(),
  address: attributeFields.address,
  subdivision: attributeFields.subdivision,
  municipalityCode: attributeFields.municipalityCode,
  timeZone: attributeFields.timeZone,
  packData,
  reason: optionalText(500).transform(value => value ?? undefined),
});

const workLocationFields = {
  establishmentId: Id.schema.nullish(),
  kind: z.enum(WORK_LOCATION_KINDS),
  name: text(200),
  address: addressSchema,
  country: optionalText(2),
  subdivision: optionalText(10),
  municipalityCode: optionalText(20),
  timeZone: TimeZone.schema.nullish(),
};

export const workLocationInput = z.object(workLocationFields);

export const workLocationChange = z.object({
  id: Id.schema,
  establishmentId: workLocationFields.establishmentId,
  kind: workLocationFields.kind.optional(),
  name: workLocationFields.name.optional(),
  address: workLocationFields.address,
  country: workLocationFields.country,
  subdivision: workLocationFields.subdivision,
  municipalityCode: workLocationFields.municipalityCode,
  timeZone: workLocationFields.timeZone,
});

export const firstRunInput = legalEntityInput.extend({
  establishment: z.object({
    name: optionalText(200),
    registrationKind: optionalText(32),
    registrationNumber: optionalText(64),
    address: addressSchema,
    subdivision: optionalText(10),
    municipalityCode: optionalText(20),
    openedOn: LocalDate.schema.nullish(),
  }).optional(),
});

export const byId = z.object({ id: Id.schema });
export const deactivation = z.object({ id: Id.schema, on: LocalDate.schema.optional() });
export const listInput = z.object({ includeInactive: flag });
export const legalEntitySearch = z.object({ ...listParams, includeInactive: flag, country: listOfText });
export const establishmentSearch = z.object({ ...listParams, includeInactive: flag, legalEntityId: listOfIds });
export const workLocationSearch = z.object({ ...listParams, includeInactive: flag, kind: listOf(WORK_LOCATION_KINDS), establishmentId: listOfIds });
export const establishmentsQuery = z.object({ legalEntityId: Id.schema.optional(), on: LocalDate.schema.optional(), includeInactive: flag });
export const establishmentQuery = z.object({ id: Id.schema, on: LocalDate.schema.optional() });
export const workLocationsQuery = z.object({ establishmentId: Id.schema.optional(), includeInactive: flag });
export const countryQuery = z.object({ country: z.string().trim().length(2) });
export const nothing = z.object({});
