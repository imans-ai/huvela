/**
 * Establishments (ADR 0004): registered units of one Legal Entity. The registration number is fixed;
 * name, address, jurisdiction, time zone and pack data change over time and are kept in the
 * Timeline `structure.establishment_attributes`, so a past date reads the values then in force.
 * Created, changed and deactivated by command, also by natural key (Legal Entity and registration
 * number) for import.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { type LocalDate, TimeZone } from '../time';
import { defineTimeline } from '../timeline';
import type { Jurisdiction } from './domain/context';
import { activeOn, establishmentKind, todayIn } from './kinds';
import { type SavePlan, type SaveResult, findLegalEntity } from './legal-entities';
import {
  checkIdentifier, checkPackData, differences, formatIdentifier, notFound, optionalText, refuse, requiredText,
} from './rules';
import { type Address, type PackData, establishment, establishmentAttributes, legalEntity, workLocation } from './schema';

/** The attributes of an Establishment that change over time. */
export const establishmentAttributesTimeline = defineTimeline({
  name: 'structure.establishment_attributes',
  table: establishmentAttributes,
  subject: establishmentKind,
  anchors: async (ctx, id) => {
    const [row] = await ctx.tx.select({ legalEntityId: establishment.legalEntityId }).from(establishment)
      .where(and(eq(establishment.organizationId, ctx.organization.id), eq(establishment.id, id)));
    return row ? { legalEntityId: row.legalEntityId } : {};
  },
});

export interface EstablishmentAttributesInput {
  readonly name: string;
  readonly address?: Address | null;
  readonly subdivision?: string | null;
  readonly municipalityCode?: string | null;
  /** The Legal Entity's zone when left out. */
  readonly timeZone?: TimeZone | null;
  readonly packData?: PackData | null;
}

export interface EstablishmentInput extends EstablishmentAttributesInput {
  /** With the registration number, the natural key. */
  readonly legalEntityId: Id;
  /** The pack's registration kind; the Legal Entity's own kind when it fits, else the country's first. */
  readonly registrationKind?: string | null;
  readonly registrationNumber: string;
  readonly headOffice?: boolean;
  /** First day it exists, where its attributes start; today in the Legal Entity's zone by default. */
  readonly openedOn?: LocalDate | null;
}

export interface EstablishmentAttributes {
  readonly name: string;
  readonly address: Address | null;
  readonly subdivision: string | null;
  readonly municipalityCode: string | null;
  readonly timeZone: TimeZone;
  readonly packData: PackData;
  /** The interval these values hold over (`to` is the first day they no longer do). */
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface EstablishmentView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly country: string;
  readonly registrationKind: string;
  readonly registrationNumber: string;
  readonly registrationFormatted: string;
  readonly headOffice: boolean;
  readonly openedOn: LocalDate;
  readonly deactivatedOn: LocalDate | null;
  readonly active: boolean;
  readonly version: number;
  /** The date the attributes were read on. */
  readonly on: LocalDate;
  /** `null` before the Establishment opened. */
  readonly attributes: EstablishmentAttributes | null;
  /** `null` before the Establishment opened. */
  readonly jurisdiction: Jurisdiction | null;
}

export interface EstablishmentHistoryRow extends EstablishmentAttributes {
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly recordedAt: string;
}

export interface EstablishmentDetail extends EstablishmentView {
  readonly history: readonly EstablishmentHistoryRow[];
}

type EstablishmentRow = typeof establishment.$inferSelect;
type LegalEntityRow = typeof legalEntity.$inferSelect;
type AttributeValues = Omit<EstablishmentAttributes, 'from' | 'to'>;

const ATTRIBUTES = ['name', 'address', 'subdivision', 'municipalityCode', 'timeZone', 'packData'] as const;

/** A row of the Organization's Establishments, or `not_found`. */
export async function findEstablishment(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<EstablishmentRow> {
  const query = ctx.tx.select().from(establishment)
    .where(and(eq(establishment.organizationId, ctx.organization.id), eq(establishment.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('establishment');
  return row;
}

/** The attributes of an Establishment on a date, or `null` before it opened. */
export async function attributesOn(ctx: OperationContext, id: Id, on: LocalDate): Promise<EstablishmentAttributes | null> {
  const reading = await establishmentAttributesTimeline.at(ctx, { subjectId: id, date: on });
  if (reading.state === 'unknown') return null;
  return { ...pickAttributes(reading.value), from: reading.from, to: reading.to };
}

const pickAttributes = (value: AttributeValues): AttributeValues => ({
  name: value.name,
  address: value.address ?? null,
  subdivision: value.subdivision ?? null,
  municipalityCode: value.municipalityCode ?? null,
  timeZone: value.timeZone,
  packData: value.packData ?? {},
});

function normaliseAddress(address: Address | null | undefined): Address | null {
  if (!address) return null;
  return {
    street: requiredText(address.street, 'address.street'),
    number: optionalText(address.number),
    complement: optionalText(address.complement),
    district: optionalText(address.district),
    city: requiredText(address.city, 'address.city'),
    postalCode: optionalText(address.postalCode),
  };
}

function normaliseAttributes(entity: LegalEntityRow, input: EstablishmentAttributesInput, on: LocalDate): AttributeValues {
  return {
    name: requiredText(input.name, 'name'),
    address: normaliseAddress(input.address),
    subdivision: optionalText(input.subdivision)?.toUpperCase() ?? null,
    municipalityCode: optionalText(input.municipalityCode),
    timeZone: input.timeZone ? TimeZone.parse(input.timeZone) : entity.timeZone,
    packData: checkPackData(entity, 'establishment', input.packData, on),
  };
}

/** The registration kind and number, checked by the Legal Entity's country. */
function checkRegistration(entity: LegalEntityRow, kind: string | null | undefined, raw: string) {
  return checkIdentifier(entity, 'establishment', kind ?? defaultRegistrationKind(entity), raw, 'registrationNumber');
}

/** The Legal Entity's own identifier kind when an Establishment may use it, else the country's first. */
function defaultRegistrationKind(entity: LegalEntityRow): string | null {
  return checkKind(entity) ? entity.taxIdKind : null;
}

function checkKind(entity: LegalEntityRow): boolean {
  try {
    checkIdentifier(entity, 'establishment', entity.taxIdKind, entity.taxId, 'registrationNumber');
    return true;
  }
  catch {
    return false;
  }
}

/** Whether the Legal Entity's tax identifier can be its head office's registration (single-site default). */
export function canRegisterWithTaxId(entity: LegalEntityRow): boolean {
  return checkKind(entity);
}

async function findByKey(ctx: OperationContext, legalEntityId: Id, registrationNumber: string): Promise<EstablishmentRow | null> {
  const [row] = await ctx.tx.select().from(establishment)
    .where(and(
      eq(establishment.organizationId, ctx.organization.id),
      eq(establishment.legalEntityId, legalEntityId),
      eq(establishment.registrationNumber, registrationNumber),
    ));
  return row ?? null;
}

async function refuseSecondHeadOffice(ctx: OperationContext, legalEntityId: Id, except: Id | null): Promise<void> {
  const heads = await ctx.tx.select({ id: establishment.id }).from(establishment)
    .where(and(
      eq(establishment.organizationId, ctx.organization.id),
      eq(establishment.legalEntityId, legalEntityId),
      eq(establishment.headOffice, true),
    ));
  if (heads.some(head => head.id !== except)) throw refuse('domain_rule_violated', 'head_office_taken', ['headOffice']);
}

function view(ctx: OperationContext, row: EstablishmentRow, entity: LegalEntityRow, on: LocalDate, attributes: EstablishmentAttributes | null): EstablishmentView {
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    legalEntityName: entity.tradeName ?? entity.legalName,
    country: entity.country,
    registrationKind: row.registrationKind,
    registrationNumber: row.registrationNumber,
    registrationFormatted: formatIdentifier(entity, row.registrationKind, row.registrationNumber),
    headOffice: row.headOffice,
    openedOn: row.openedOn,
    deactivatedOn: row.deactivatedOn,
    active: activeOn(row.deactivatedOn, todayIn(ctx, attributes?.timeZone ?? entity.timeZone)),
    version: row.version,
    on,
    attributes,
    jurisdiction: attributes
      ? { country: entity.country, subdivision: attributes.subdivision, municipalityCode: attributes.municipalityCode }
      : null,
  };
}

async function viewOf(ctx: OperationContext, row: EstablishmentRow, on?: LocalDate): Promise<EstablishmentView> {
  const entity = await findLegalEntity(ctx, row.legalEntityId);
  const date = on ?? todayIn(ctx, entity.timeZone);
  return view(ctx, row, entity, date, await attributesOn(ctx, row.id, date));
}

async function insertEstablishment(ctx: CommandContext, input: EstablishmentInput & { id?: Id }): Promise<EstablishmentView> {
  const entity = await findLegalEntity(ctx, input.legalEntityId);
  const openedOn = input.openedOn ?? todayIn(ctx, entity.timeZone);
  if (!activeOn(entity.deactivatedOn, openedOn)) throw refuse('domain_rule_violated', 'legal_entity_inactive', ['legalEntityId']);
  const registration = checkRegistration(entity, input.registrationKind, input.registrationNumber);
  const attributes = normaliseAttributes(entity, input, openedOn);
  if (await findByKey(ctx, entity.id, registration.value)) throw refuse('domain_rule_violated', 'duplicate_registration_number', ['registrationNumber']);
  if (input.headOffice) await refuseSecondHeadOffice(ctx, entity.id, null);
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(establishment).values({
    id,
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    registrationKind: registration.kind,
    registrationNumber: registration.value,
    headOffice: input.headOffice ?? false,
    openedOn,
  }).returning();
  await recordAuditEvent(ctx, { action: 'structure.establishment.created', subject: { kind: establishmentKind, id, legalEntityId: entity.id } });
  const entry = await establishmentAttributesTimeline.change(ctx, { subjectId: id, from: openedOn, value: attributes });
  return view(ctx, row!, entity, openedOn, { ...pickAttributes(entry.value), from: entry.from, to: entry.to });
}

interface EstablishmentChange extends Partial<EstablishmentAttributesInput> {
  readonly headOffice?: boolean;
  /** The day the new attributes take effect; today in the Legal Entity's zone by default. */
  readonly from?: LocalDate | null;
  readonly reason?: string;
}

async function updateEstablishment(ctx: CommandContext, row: EstablishmentRow, change: EstablishmentChange): Promise<EstablishmentView> {
  const entity = await findLegalEntity(ctx, row.legalEntityId);
  const from = change.from ?? todayIn(ctx, entity.timeZone);
  if (from < row.openedOn) throw refuse('domain_rule_violated', 'before_opening', ['from'], { openedOn: row.openedOn });
  const current = await attributesOn(ctx, row.id, from);
  if (!current) throw refuse('domain_rule_violated', 'before_opening', ['from'], { openedOn: row.openedOn });
  const provided = Object.fromEntries(Object.entries(change).filter(([key, value]) => value !== undefined && (ATTRIBUTES as readonly string[]).includes(key)));
  const next = normaliseAttributes(entity, { ...current, ...provided } as EstablishmentAttributesInput, from);
  const changedAttributes = differences(pickAttributes(current), next, ATTRIBUTES);
  const headOfficeChanged = change.headOffice !== undefined && change.headOffice !== row.headOffice;
  if (changedAttributes.length === 0 && !headOfficeChanged) throw refuse('domain_rule_violated', 'nothing_changed', null);

  const changes: { table: typeof establishment | typeof establishmentAttributes; id: Id; fields: AuditField[] }[] = [];
  if (headOfficeChanged) {
    if (change.headOffice) await refuseSecondHeadOffice(ctx, row.legalEntityId, row.id);
    changes.push({ table: establishment, id: row.id, fields: [{ column: establishment.headOffice, from: row.headOffice, to: change.headOffice! }] });
  }
  const [updated] = await ctx.tx.update(establishment)
    .set({ headOffice: change.headOffice ?? row.headOffice, version: sql`${establishment.version} + 1` })
    .where(eq(establishment.id, row.id))
    .returning();
  if (changedAttributes.length > 0) {
    const entry = await establishmentAttributesTimeline.change(ctx, { subjectId: row.id, from, value: next, reason: change.reason });
    changes.push({ table: establishmentAttributes, id: entry.id, fields: changedAttributes.map(key => establishmentAttributes[key]) });
  }
  await recordAuditEvent(ctx, {
    action: 'structure.establishment.changed',
    subject: { kind: establishmentKind, id: row.id, legalEntityId: row.legalEntityId },
    reason: change.reason,
    changes,
  });
  return view(ctx, updated!, entity, from, await attributesOn(ctx, row.id, from));
}

/** Creates an Establishment of a Legal Entity, with its attributes from its opening day. */
export const createEstablishment = defineCommand('structure.createEstablishment', async (ctx, input: EstablishmentInput & { id?: Id }) =>
  insertEstablishment(ctx, input),
);

/**
 * Changes an Establishment: the head-office flag at once, and its attributes from a date (a
 * Change of its Timeline; a date in the future is allowed). Send the version last read.
 */
export const changeEstablishment = defineCommand('structure.changeEstablishment', async (ctx, input: EstablishmentChange & { id: Id }) => {
  const row = await findEstablishment(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  return updateEstablishment(ctx, row, input);
});

/** Deactivates an Establishment from a date; refused while one of its Work Locations is in use then. */
export const deactivateEstablishment = defineCommand('structure.deactivateEstablishment', async (ctx, input: { id: Id; on?: LocalDate }) => {
  const row = await findEstablishment(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.deactivatedOn !== null) throw refuse('domain_rule_violated', 'already_deactivated', null);
  const entity = await findLegalEntity(ctx, row.legalEntityId);
  const on = input.on ?? todayIn(ctx, entity.timeZone);
  if (on <= row.openedOn) throw refuse('domain_rule_violated', 'before_opening', ['on'], { openedOn: row.openedOn });
  const places = await ctx.tx.select({ deactivatedOn: workLocation.deactivatedOn }).from(workLocation)
    .where(and(eq(workLocation.organizationId, ctx.organization.id), eq(workLocation.establishmentId, row.id)));
  if (places.some(place => activeOn(place.deactivatedOn, on))) throw refuse('domain_rule_violated', 'has_active_work_locations', null);
  const [updated] = await ctx.tx.update(establishment)
    .set({ deactivatedOn: on, version: sql`${establishment.version} + 1` })
    .where(eq(establishment.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'structure.establishment.deactivated',
    subject: { kind: establishmentKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: establishment, id: row.id, fields: [{ column: establishment.deactivatedOn, from: null, to: on }] }],
  });
  return view(ctx, updated!, entity, on, await attributesOn(ctx, row.id, on));
});

type KeyedInput = EstablishmentInput & { readonly from?: LocalDate | null };

async function planFor(ctx: OperationContext, input: KeyedInput) {
  const entity = await findLegalEntity(ctx, input.legalEntityId);
  const registration = checkRegistration(entity, input.registrationKind, input.registrationNumber);
  const row = await findByKey(ctx, entity.id, registration.value);
  if (!row) return { entity, row: null, fields: [] as string[] };
  const from = input.from ?? todayIn(ctx, entity.timeZone);
  const current = await attributesOn(ctx, row.id, from);
  const next = normaliseAttributes(entity, input, from);
  const fields: string[] = current ? differences(pickAttributes(current), next, ATTRIBUTES) : [...ATTRIBUTES];
  if (input.headOffice !== undefined && input.headOffice !== row.headOffice) fields.push('headOffice');
  return { entity, row, fields };
}

/** What saving this Establishment by its natural key would do, without writing anything. */
export const planEstablishment = defineQuery('structure.planEstablishment', async (ctx, input: KeyedInput): Promise<SavePlan> => {
  const { row, fields } = await planFor(ctx, input);
  if (!row) return { outcome: 'create' };
  return fields.length === 0
    ? { outcome: 'unchanged', id: row.id, version: row.version }
    : { outcome: 'update', id: row.id, version: row.version, fields };
});

/**
 * Creates or updates an Establishment by its natural key (Legal Entity and registration number),
 * for import; changed attributes take effect on `from` (today by default). When nothing differs it
 * writes nothing and reports `unchanged` (see `saveLegalEntity`).
 */
export const saveEstablishment = defineCommand('structure.saveEstablishment', async (ctx, input: KeyedInput & { id?: Id }): Promise<SaveResult<EstablishmentView>> => {
  const { row, fields } = await planFor(ctx, input);
  if (!row) return { outcome: 'created', record: await insertEstablishment(ctx, input) };
  if (fields.length === 0) return { outcome: 'unchanged', record: await viewOf(ctx, row) };
  return { outcome: 'updated', record: await updateEstablishment(ctx, row, input) };
});

/** One Establishment with its attributes on a date (today by default) and their history. */
export const getEstablishment = defineQuery('structure.establishment', async (ctx, input: { id: Id; on?: LocalDate }): Promise<EstablishmentDetail> => {
  const row = await findEstablishment(ctx, input.id);
  const history = await establishmentAttributesTimeline.history(ctx, { subjectId: row.id });
  return {
    ...(await viewOf(ctx, row, input.on)),
    history: history.rows.map(entry => ({
      ...pickAttributes(entry.value),
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      recordedAt: entry.recordedAt,
    })),
  };
});

/**
 * The Organization's Establishments, of one Legal Entity or all, each with its attributes on `on`
 * (today in its Legal Entity's zone by default); only those in use unless `includeInactive`.
 */
export const listEstablishments = defineQuery('structure.establishments', async (ctx, input: { legalEntityId?: Id; on?: LocalDate; includeInactive?: boolean }) => {
  const rows = await ctx.tx.select({ establishment, legalEntity }).from(establishment)
    .innerJoin(legalEntity, and(eq(legalEntity.organizationId, establishment.organizationId), eq(legalEntity.id, establishment.legalEntityId)))
    .where(and(
      eq(establishment.organizationId, ctx.organization.id),
      input.legalEntityId ? eq(establishment.legalEntityId, input.legalEntityId) : undefined,
    ))
    .orderBy(asc(legalEntity.legalName), asc(establishment.registrationNumber));
  const byDate = new Map<LocalDate, Id[]>();
  for (const row of rows) {
    const date = input.on ?? todayIn(ctx, row.legalEntity.timeZone);
    byDate.set(date, [...(byDate.get(date) ?? []), row.establishment.id]);
  }
  const readings = new Map<Id, EstablishmentAttributes | null>();
  for (const [date, ids] of byDate) {
    for (const [id, reading] of await establishmentAttributesTimeline.atMany(ctx, { subjectIds: ids, date })) {
      readings.set(id, reading.state === 'known' ? { ...pickAttributes(reading.value), from: reading.from, to: reading.to } : null);
    }
  }
  return rows
    .map(row => view(ctx, row.establishment, row.legalEntity, input.on ?? todayIn(ctx, row.legalEntity.timeZone), readings.get(row.establishment.id) ?? null))
    .filter(item => input.includeInactive || item.active);
});
