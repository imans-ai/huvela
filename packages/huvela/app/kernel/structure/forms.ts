/**
 * The pure part of the structure screens: what the routes answer (client code never imports server
 * types, ADR 0010), the form states and how they become route input, the client schemas of the same
 * shape as the routes', and when a picker hides itself. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export type WorkLocationKind = 'office' | 'plant' | 'warehouse' | 'store' | 'site' | 'remote';
export const WORK_LOCATION_KINDS: readonly WorkLocationKind[] = ['office', 'plant', 'warehouse', 'store', 'site', 'remote'];

export interface Address {
  readonly street: string;
  readonly number: string | null;
  readonly complement: string | null;
  readonly district: string | null;
  readonly city: string;
  readonly postalCode: string | null;
}

export interface Jurisdiction {
  readonly country: string;
  readonly subdivision: string | null;
  readonly municipalityCode: string | null;
}

/** `GET /api/huvela/ui/structure/legal-entities` (one item) and `/legal-entities/[id]`. */
export interface LegalEntityRow {
  readonly id: string;
  readonly country: string;
  readonly pack: string;
  readonly taxIdKind: string;
  readonly taxId: string;
  readonly taxIdFormatted: string;
  readonly legalName: string;
  readonly tradeName: string | null;
  readonly displayName: string;
  readonly currency: string;
  readonly timeZone: string;
  readonly deactivatedOn: string | null;
  readonly active: boolean;
  readonly version: number;
}

export interface EstablishmentAttributes {
  readonly name: string;
  readonly address: Address | null;
  readonly subdivision: string | null;
  readonly municipalityCode: string | null;
  readonly timeZone: string;
  readonly from: string;
  readonly to: string | null;
}

/** `GET /api/huvela/ui/structure/establishments` (one item). */
export interface EstablishmentRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly country: string;
  readonly registrationKind: string;
  readonly registrationNumber: string;
  readonly registrationFormatted: string;
  readonly headOffice: boolean;
  readonly openedOn: string;
  readonly deactivatedOn: string | null;
  readonly active: boolean;
  readonly version: number;
  readonly on: string;
  readonly attributes: EstablishmentAttributes | null;
  readonly jurisdiction: Jurisdiction | null;
}

/** `GET /api/huvela/ui/structure/work-locations` (one item). */
export interface WorkLocationRow {
  readonly id: string;
  readonly establishmentId: string | null;
  readonly establishmentName: string | null;
  readonly legalEntityId: string | null;
  readonly kind: WorkLocationKind;
  readonly name: string;
  readonly address: Address | null;
  readonly jurisdiction: Jurisdiction | null;
  readonly timeZone: string | null;
  readonly effectiveTimeZone: string | null;
  readonly deactivatedOn: string | null;
  readonly active: boolean;
  readonly version: number;
}

/** `GET /api/huvela/ui/structure/status`. */
export interface StructureStatus {
  readonly needsFirstRun: boolean;
  readonly legalEntities: number;
  readonly establishments: number;
  readonly workLocations: number;
}

/** `GET /api/huvela/ui/structure/choices`. */
export interface StructureChoices {
  readonly legalEntities: readonly { id: string; name: string; country: string }[];
  readonly establishments: readonly { id: string; legalEntityId: string; name: string; headOffice: boolean }[];
  readonly workLocations: readonly { id: string; establishmentId: string | null; name: string; kind: WorkLocationKind }[];
}

/** `GET /api/huvela/ui/structure/identifier-kinds?country=XX`. */
export interface IdentifierKinds {
  readonly country: string;
  readonly legalEntity: readonly { code: string; labelKey: string }[];
  readonly establishment: readonly { code: string; labelKey: string }[];
}

// ---------------------------------------------------------------------------------------------
// Pickers

export interface PickerOption {
  readonly value: string;
  readonly label: string;
}

/**
 * Whether a picker is shown, and the value it holds: with one choice it hides itself and holds that
 * choice; with none it hides and holds nothing; otherwise it shows and keeps the current value if
 * that is still a choice.
 */
export function pickerState(options: readonly PickerOption[], current: string | null | undefined): { visible: boolean; value: string | null } {
  if (options.length <= 1) return { visible: false, value: options[0]?.value ?? null };
  return { visible: true, value: options.some(option => option.value === current) ? current! : null };
}

/** The picker options of one kind of record, narrowed to a Legal Entity or an Establishment when given. */
export function choiceOptions(
  choices: StructureChoices,
  kind: 'legal_entity' | 'establishment' | 'work_location',
  filter: { legalEntityId?: string | null; establishmentId?: string | null } = {},
): PickerOption[] {
  if (kind === 'legal_entity') return choices.legalEntities.map(item => ({ value: item.id, label: item.name }));
  if (kind === 'establishment') {
    return choices.establishments
      .filter(item => !filter.legalEntityId || item.legalEntityId === filter.legalEntityId)
      .map(item => ({ value: item.id, label: item.name }));
  }
  return choices.workLocations
    .filter(item => !filter.establishmentId || item.establishmentId === null || item.establishmentId === filter.establishmentId)
    .map(item => ({ value: item.id, label: item.name }));
}

// ---------------------------------------------------------------------------------------------
// Form states: every field a string (inputs bind strings); empty means "not given"

export interface AddressState {
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  postalCode: string;
}

export const emptyAddress = (): AddressState => ({ street: '', number: '', complement: '', district: '', city: '', postalCode: '' });

export const addressState = (address: Address | null | undefined): AddressState => ({
  street: address?.street ?? '',
  number: address?.number ?? '',
  complement: address?.complement ?? '',
  district: address?.district ?? '',
  city: address?.city ?? '',
  postalCode: address?.postalCode ?? '',
});

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** An address only when something was typed into it. */
export function addressInput(state: AddressState): Address | null {
  if (Object.values(state).every(value => value.trim() === '')) return null;
  return {
    street: state.street.trim(),
    number: orNull(state.number),
    complement: orNull(state.complement),
    district: orNull(state.district),
    city: state.city.trim(),
    postalCode: orNull(state.postalCode),
  };
}

const addressSchema = z.object({
  street: z.string(),
  number: z.string(),
  complement: z.string(),
  district: z.string(),
  city: z.string(),
  postalCode: z.string(),
}).superRefine((address, ctx) => {
  const typed = Object.values(address).some(value => value.trim() !== '');
  if (!typed) return;
  if (address.street.trim() === '') ctx.addIssue({ code: 'custom', path: ['street'], message: 'required' });
  if (address.city.trim() === '') ctx.addIssue({ code: 'custom', path: ['city'], message: 'required' });
});

export interface LegalEntityState {
  country: string;
  taxIdKind: string;
  taxId: string;
  legalName: string;
  tradeName: string;
  currency: string;
  timeZone: string;
}

export function legalEntityState(entity?: LegalEntityRow | null, defaults: { timeZone?: string } = {}): LegalEntityState {
  return {
    country: entity?.country ?? '',
    taxIdKind: entity?.taxIdKind ?? '',
    taxId: entity?.taxIdFormatted ?? '',
    legalName: entity?.legalName ?? '',
    tradeName: entity?.tradeName ?? '',
    currency: entity?.currency ?? '',
    timeZone: entity?.timeZone ?? defaults.timeZone ?? '',
  };
}

export const legalEntitySchema = z.object({
  country: z.string().trim().regex(/^[A-Za-z]{2}$/),
  taxIdKind: z.string(),
  taxId: z.string().trim().min(1).max(64),
  legalName: z.string().trim().min(1).max(200),
  tradeName: z.string().trim().max(200),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  timeZone: z.string().min(1),
});

/** The body of a create (`POST`) or, without the country, of a change (`PATCH`). */
export function legalEntityInput(state: LegalEntityState, editing: boolean) {
  const body = {
    taxIdKind: orNull(state.taxIdKind),
    taxId: state.taxId.trim(),
    legalName: state.legalName.trim(),
    tradeName: orNull(state.tradeName),
    currency: state.currency.trim().toUpperCase(),
    timeZone: state.timeZone,
  };
  return editing ? body : { country: state.country.trim().toUpperCase(), ...body };
}

export interface EstablishmentState {
  legalEntityId: string;
  registrationKind: string;
  registrationNumber: string;
  headOffice: boolean;
  name: string;
  subdivision: string;
  municipalityCode: string;
  timeZone: string;
  /** The opening day on a create, the day the change takes effect on an edit. */
  date: string;
  address: AddressState;
}

export function establishmentState(row?: EstablishmentRow | null): EstablishmentState {
  return {
    legalEntityId: row?.legalEntityId ?? '',
    registrationKind: row?.registrationKind ?? '',
    registrationNumber: row?.registrationFormatted ?? '',
    headOffice: row?.headOffice ?? false,
    name: row?.attributes?.name ?? '',
    subdivision: row?.attributes?.subdivision ?? '',
    municipalityCode: row?.attributes?.municipalityCode ?? '',
    timeZone: row?.attributes?.timeZone ?? '',
    date: '',
    address: addressState(row?.attributes?.address),
  };
}

export const establishmentSchema = z.object({
  legalEntityId: z.string().min(1),
  registrationKind: z.string(),
  registrationNumber: z.string().trim().min(1).max(64),
  headOffice: z.boolean(),
  name: z.string().trim().min(1).max(200),
  subdivision: z.string().trim().max(10),
  municipalityCode: z.string().trim().max(20),
  timeZone: z.string(),
  date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
  address: addressSchema,
});

const attributes = (state: EstablishmentState) => ({
  name: state.name.trim(),
  address: addressInput(state.address),
  subdivision: orNull(state.subdivision),
  municipalityCode: orNull(state.municipalityCode),
  timeZone: orNull(state.timeZone),
});

/** The body of a create: the record with its opening day. */
export function establishmentInput(state: EstablishmentState) {
  return {
    legalEntityId: state.legalEntityId,
    registrationKind: orNull(state.registrationKind),
    registrationNumber: state.registrationNumber.trim(),
    headOffice: state.headOffice,
    openedOn: orNull(state.date),
    ...attributes(state),
  };
}

/** The body of a change: the head-office flag and the attributes from the date given (today when empty). */
export function establishmentChange(state: EstablishmentState) {
  return { headOffice: state.headOffice, from: orNull(state.date), ...attributes(state) };
}

export interface WorkLocationState {
  establishmentId: string;
  kind: WorkLocationKind;
  name: string;
  country: string;
  subdivision: string;
  municipalityCode: string;
  timeZone: string;
  address: AddressState;
}

export function workLocationState(row?: WorkLocationRow | null): WorkLocationState {
  return {
    establishmentId: row?.establishmentId ?? '',
    kind: row?.kind ?? 'office',
    name: row?.name ?? '',
    country: row?.jurisdiction?.country ?? '',
    subdivision: row?.jurisdiction?.subdivision ?? '',
    municipalityCode: row?.jurisdiction?.municipalityCode ?? '',
    timeZone: row?.timeZone ?? '',
    address: addressState(row?.address),
  };
}

export const workLocationSchema = z.object({
  establishmentId: z.string(),
  kind: z.enum(['office', 'plant', 'warehouse', 'store', 'site', 'remote']),
  name: z.string().trim().min(1).max(200),
  country: z.string().trim().regex(/^([A-Za-z]{2})?$/),
  subdivision: z.string().trim().max(10),
  municipalityCode: z.string().trim().max(20),
  timeZone: z.string(),
  address: addressSchema,
});

export function workLocationInput(state: WorkLocationState) {
  return {
    establishmentId: orNull(state.establishmentId),
    kind: state.kind,
    name: state.name.trim(),
    address: addressInput(state.address),
    country: orNull(state.country)?.toUpperCase() ?? null,
    subdivision: orNull(state.subdivision),
    municipalityCode: orNull(state.municipalityCode),
    timeZone: orNull(state.timeZone),
  };
}

/** The first run: the company and, optionally, its head office's address. */
export interface FirstRunState extends LegalEntityState {
  siteName: string;
  registrationNumber: string;
  subdivision: string;
  address: AddressState;
}

export function firstRunState(defaults: { timeZone?: string } = {}): FirstRunState {
  return { ...legalEntityState(null, defaults), siteName: '', registrationNumber: '', subdivision: '', address: emptyAddress() };
}

export const firstRunSchema = legalEntitySchema.extend({
  siteName: z.string().trim().max(200),
  registrationNumber: z.string().trim().max(64),
  subdivision: z.string().trim().max(10),
  address: addressSchema,
});

export function firstRunInput(state: FirstRunState) {
  return {
    ...legalEntityInput(state, false),
    establishment: {
      name: orNull(state.siteName),
      registrationNumber: orNull(state.registrationNumber),
      subdivision: orNull(state.subdivision),
      address: addressInput(state.address),
    },
  };
}

/**
 * Where a server refusal goes in a form: onto the fields it names (the form's own field names,
 * `address.street` included) or, when it names none the form has, the strip above the actions.
 */
export function placeFailure(fields: readonly string[], formFields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.filter(field => formFields.includes(field) || formFields.includes(field.split('.')[0]!));
  return { fields: known, strip: known.length === 0 };
}

/** The IANA time zones the runtime knows, for a picker. */
export function timeZoneNames(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
  return intl.supportedValuesOf ? intl.supportedValuesOf('timeZone') : ['UTC'];
}
