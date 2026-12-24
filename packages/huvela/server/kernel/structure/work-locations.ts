/**
 * Work Locations (ADR 0004): optional places where work physically happens, remote included. A
 * Work Location may belong to an Establishment; its own jurisdiction and time zone, when it has
 * them, win over the Establishment's in an employment context.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { type LocalDate, TimeZone } from '../time';
import type { Jurisdiction } from './domain/context';
import { attributesOn, findEstablishment } from './establishments';
import { activeOn, todayIn, workLocationKind } from './kinds';
import { findLegalEntity } from './legal-entities';
import { countryCode, differences, notFound, optionalText, refuse, requiredText } from './rules';
import { type Address, type WorkLocationKind, establishment, legalEntity, workLocation } from './schema';

export interface WorkLocationInput {
  readonly establishmentId?: Id | null;
  readonly kind: WorkLocationKind;
  readonly name: string;
  readonly address?: Address | null;
  /** The place's own jurisdiction; the Establishment's country when a subdivision is given without one. */
  readonly country?: string | null;
  readonly subdivision?: string | null;
  readonly municipalityCode?: string | null;
  /** The place's own zone; the Establishment's applies when left out. */
  readonly timeZone?: TimeZone | null;
}

export interface WorkLocationView {
  readonly id: Id;
  readonly establishmentId: Id | null;
  readonly establishmentName: string | null;
  readonly legalEntityId: Id | null;
  readonly kind: WorkLocationKind;
  readonly name: string;
  readonly address: Address | null;
  /** The place's own jurisdiction; `null` when it has none (the Establishment's applies). */
  readonly jurisdiction: Jurisdiction | null;
  readonly timeZone: TimeZone | null;
  /** The zone its dates are read in: its own, else its Establishment's, else its Legal Entity's. */
  readonly effectiveTimeZone: TimeZone | null;
  readonly deactivatedOn: LocalDate | null;
  readonly active: boolean;
  readonly version: number;
}

type WorkLocationRow = typeof workLocation.$inferSelect;
type WorkLocationValues = Omit<WorkLocationRow, 'id' | 'organizationId' | 'createdAt' | 'deactivatedOn' | 'version'>;

const CHANGEABLE = ['establishmentId', 'kind', 'name', 'address', 'country', 'subdivision', 'municipalityCode', 'timeZone'] as const;

/** A Work Location of the Organization, or `not_found`. */
export async function findWorkLocation(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<WorkLocationRow> {
  const query = ctx.tx.select().from(workLocation)
    .where(and(eq(workLocation.organizationId, ctx.organization.id), eq(workLocation.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('work_location');
  return row;
}

/** The jurisdiction a Work Location row has of its own. */
export function workLocationJurisdiction(row: WorkLocationRow): Jurisdiction | null {
  return row.country ? { country: row.country, subdivision: row.subdivision, municipalityCode: row.municipalityCode } : null;
}

async function normalise(ctx: OperationContext, input: WorkLocationInput): Promise<WorkLocationValues> {
  let establishmentCountry: string | null = null;
  if (input.establishmentId) {
    const place = await findEstablishment(ctx, input.establishmentId);
    const entity = await findLegalEntity(ctx, place.legalEntityId);
    if (!activeOn(place.deactivatedOn, todayIn(ctx, entity.timeZone))) {
      throw refuse('domain_rule_violated', 'establishment_inactive', ['establishmentId']);
    }
    establishmentCountry = entity.country;
  }
  const subdivision = optionalText(input.subdivision)?.toUpperCase() ?? null;
  const municipalityCode = optionalText(input.municipalityCode);
  const given = optionalText(input.country);
  const country = given ? countryCode(given) : (subdivision || municipalityCode ? establishmentCountry : null);
  if (!country && (subdivision || municipalityCode)) throw refuse('invalid_input', 'country', ['country']);
  const address = input.address
    ? {
        street: requiredText(input.address.street, 'address.street'),
        number: optionalText(input.address.number),
        complement: optionalText(input.address.complement),
        district: optionalText(input.address.district),
        city: requiredText(input.address.city, 'address.city'),
        postalCode: optionalText(input.address.postalCode),
      }
    : null;
  return {
    establishmentId: input.establishmentId ?? null,
    kind: input.kind,
    name: requiredText(input.name, 'name'),
    address,
    country,
    subdivision,
    municipalityCode,
    timeZone: input.timeZone ? TimeZone.parse(input.timeZone) : null,
  };
}

async function viewOf(ctx: OperationContext, row: WorkLocationRow): Promise<WorkLocationView> {
  let establishmentName: string | null = null;
  let legalEntityId: Id | null = null;
  let fallbackZone: TimeZone | null = null;
  if (row.establishmentId) {
    const place = await findEstablishment(ctx, row.establishmentId);
    const entity = await findLegalEntity(ctx, place.legalEntityId);
    const attributes = await attributesOn(ctx, place.id, todayIn(ctx, entity.timeZone));
    establishmentName = attributes?.name ?? null;
    legalEntityId = entity.id;
    fallbackZone = attributes?.timeZone ?? entity.timeZone;
  }
  const zone = row.timeZone ?? fallbackZone;
  return {
    id: row.id,
    establishmentId: row.establishmentId,
    establishmentName,
    legalEntityId,
    kind: row.kind,
    name: row.name,
    address: row.address ?? null,
    jurisdiction: workLocationJurisdiction(row),
    timeZone: row.timeZone,
    effectiveTimeZone: zone,
    deactivatedOn: row.deactivatedOn,
    active: activeOn(row.deactivatedOn, todayIn(ctx, zone ?? TimeZone.utc)),
    version: row.version,
  };
}

function auditFields(row: WorkLocationRow, next: WorkLocationValues, fields: readonly (keyof WorkLocationValues)[]): AuditField[] {
  return fields.map((field) => {
    const column = workLocation[field];
    if (field === 'address') return column;
    return { column, from: row[field] as string | null, to: next[field] as string | null };
  });
}

async function insertWorkLocation(ctx: CommandContext, input: WorkLocationInput & { id?: Id }): Promise<WorkLocationView> {
  const values = await normalise(ctx, input);
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(workLocation).values({ id, organizationId: ctx.organization.id, ...values }).returning();
  const view = await viewOf(ctx, row!);
  await recordAuditEvent(ctx, {
    action: 'structure.work_location.created',
    subject: { kind: workLocationKind, id, ...(view.legalEntityId ? { legalEntityId: view.legalEntityId } : {}) },
  });
  return view;
}

/** Creates a Work Location, of an Establishment or on its own (remote work). */
export const createWorkLocation = defineCommand('structure.createWorkLocation', async (ctx, input: WorkLocationInput & { id?: Id }) =>
  insertWorkLocation(ctx, input),
);

/** Changes a Work Location. Send the version last read. */
export const changeWorkLocation = defineCommand('structure.changeWorkLocation', async (ctx, input: { id: Id } & Partial<WorkLocationInput>) => {
  const { id, ...changes } = input;
  const row = await findWorkLocation(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  const provided = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  const next = await normalise(ctx, { ...row, ...provided } as WorkLocationInput);
  const fields = differences(row, next, CHANGEABLE);
  if (fields.length === 0) throw refuse('domain_rule_violated', 'nothing_changed', null);
  const [updated] = await ctx.tx.update(workLocation)
    .set({ ...next, version: sql`${workLocation.version} + 1` })
    .where(eq(workLocation.id, row.id))
    .returning();
  const view = await viewOf(ctx, updated!);
  await recordAuditEvent(ctx, {
    action: 'structure.work_location.changed',
    subject: { kind: workLocationKind, id: row.id, ...(view.legalEntityId ? { legalEntityId: view.legalEntityId } : {}) },
    changes: [{ table: workLocation, id: row.id, fields: auditFields(row, next, fields) }],
  });
  return view;
});

/** Deactivates a Work Location from a date (today in its zone by default). */
export const deactivateWorkLocation = defineCommand('structure.deactivateWorkLocation', async (ctx, input: { id: Id; on?: LocalDate }) => {
  const row = await findWorkLocation(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.deactivatedOn !== null) throw refuse('domain_rule_violated', 'already_deactivated', null);
  const current = await viewOf(ctx, row);
  const on = input.on ?? todayIn(ctx, current.effectiveTimeZone ?? TimeZone.utc);
  const [updated] = await ctx.tx.update(workLocation)
    .set({ deactivatedOn: on, version: sql`${workLocation.version} + 1` })
    .where(eq(workLocation.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'structure.work_location.deactivated',
    subject: { kind: workLocationKind, id: row.id, ...(current.legalEntityId ? { legalEntityId: current.legalEntityId } : {}) },
    changes: [{ table: workLocation, id: row.id, fields: [{ column: workLocation.deactivatedOn, from: null, to: on }] }],
  });
  return viewOf(ctx, updated!);
});

export const getWorkLocation = defineQuery('structure.workLocation', async (ctx, input: { id: Id }) =>
  viewOf(ctx, await findWorkLocation(ctx, input.id)),
);

/** The Organization's Work Locations, of one Establishment or all; only those in use unless `includeInactive`. */
export const listWorkLocations = defineQuery('structure.workLocations', async (ctx, input: { establishmentId?: Id; includeInactive?: boolean }) => {
  const rows = await ctx.tx.select({ workLocation }).from(workLocation)
    .leftJoin(establishment, and(eq(establishment.organizationId, workLocation.organizationId), eq(establishment.id, workLocation.establishmentId)))
    .leftJoin(legalEntity, and(eq(legalEntity.organizationId, establishment.organizationId), eq(legalEntity.id, establishment.legalEntityId)))
    .where(and(
      eq(workLocation.organizationId, ctx.organization.id),
      input.establishmentId ? eq(workLocation.establishmentId, input.establishmentId) : undefined,
    ))
    .orderBy(asc(legalEntity.legalName), asc(workLocation.name), asc(workLocation.id));
  const views: WorkLocationView[] = [];
  for (const row of rows) views.push(await viewOf(ctx, row.workLocation));
  return views.filter(item => input.includeInactive || item.active);
});
