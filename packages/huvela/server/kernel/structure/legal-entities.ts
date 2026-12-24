/**
 * Legal Entities (ADR 0004): the employer. Created, changed and deactivated by command, also by
 * natural key (country and tax identifier) for import: `planLegalEntity` tells create, update and
 * unchanged apart before anything is written, and `saveLegalEntity` does what the plan says.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../audit';
import { packFor } from '../country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import type { LocalDate, TimeZone } from '../time';
import { activeOn, legalEntityKind, todayIn } from './kinds';
import {
  checkIdentifier, checkPackData, countryCode, currencyCode, differences, formatIdentifier, notFound, optionalText, refuse, requiredText,
} from './rules';
import { type PackData, establishment, legalEntity } from './schema';

export interface LegalEntityInput {
  /** ISO 3166-1 alpha-2; with the tax identifier, the natural key. */
  readonly country: string;
  /** The pack's identifier kind; the country's first kind for a Legal Entity when left out. */
  readonly taxIdKind?: string | null;
  readonly taxId: string;
  readonly legalName: string;
  readonly tradeName?: string | null;
  /** ISO 4217. */
  readonly currency: string;
  readonly timeZone: TimeZone;
  readonly packData?: PackData | null;
}

export interface LegalEntityView {
  readonly id: Id;
  readonly country: string;
  /** The Country Pack serving the country. */
  readonly pack: string;
  readonly taxIdKind: string;
  readonly taxId: string;
  /** As the pack shows it (`12.345.678/0001-95`). */
  readonly taxIdFormatted: string;
  readonly legalName: string;
  readonly tradeName: string | null;
  /** The trade name, else the legal name. */
  readonly displayName: string;
  readonly currency: string;
  readonly timeZone: TimeZone;
  readonly packData: PackData;
  readonly deactivatedOn: LocalDate | null;
  /** In use today, in its own time zone. */
  readonly active: boolean;
  readonly version: number;
}

/** Saving by natural key would create the record. */
export interface PlanCreate {
  readonly outcome: 'create';
}

/** Saving by natural key would change these fields of an existing record. */
export interface PlanUpdate {
  readonly outcome: 'update';
  readonly id: Id;
  readonly version: number;
  readonly fields: readonly string[];
}

/** Saving by natural key would change nothing. */
export interface PlanUnchanged {
  readonly outcome: 'unchanged';
  readonly id: Id;
  readonly version: number;
}

/** What saving by natural key would do. */
export type SavePlan = PlanCreate | PlanUpdate | PlanUnchanged;

export interface SaveResult<V> {
  readonly outcome: 'created' | 'updated' | 'unchanged';
  readonly record: V;
}

type LegalEntityRow = typeof legalEntity.$inferSelect;
type LegalEntityValues = Pick<LegalEntityRow, 'country' | 'taxIdKind' | 'taxId' | 'legalName' | 'tradeName' | 'currency' | 'timeZone' | 'packData'>;

const CHANGEABLE = ['taxIdKind', 'taxId', 'legalName', 'tradeName', 'currency', 'timeZone', 'packData'] as const;

export function legalEntityView(ctx: OperationContext, row: LegalEntityRow): LegalEntityView {
  return {
    id: row.id,
    country: row.country,
    pack: packFor(row).code,
    taxIdKind: row.taxIdKind,
    taxId: row.taxId,
    taxIdFormatted: formatIdentifier(row, row.taxIdKind, row.taxId),
    legalName: row.legalName,
    tradeName: row.tradeName,
    displayName: row.tradeName ?? row.legalName,
    currency: row.currency,
    timeZone: row.timeZone,
    packData: row.packData,
    deactivatedOn: row.deactivatedOn,
    active: activeOn(row.deactivatedOn, todayIn(ctx, row.timeZone)),
    version: row.version,
  };
}

/** A Legal Entity of the context's Organization, or `not_found`. */
export async function findLegalEntity(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<LegalEntityRow> {
  const query = ctx.tx.select().from(legalEntity)
    .where(and(eq(legalEntity.organizationId, ctx.organization.id), eq(legalEntity.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('legal_entity');
  return row;
}

async function findByKey(ctx: OperationContext, country: string, taxId: string): Promise<LegalEntityRow | null> {
  const [row] = await ctx.tx.select().from(legalEntity)
    .where(and(eq(legalEntity.organizationId, ctx.organization.id), eq(legalEntity.country, country), eq(legalEntity.taxId, taxId)));
  return row ?? null;
}

/** The input checked and normalised: identifier and pack data through the country's pack. */
function normalise(ctx: OperationContext, input: LegalEntityInput): LegalEntityValues {
  const country = countryCode(input.country);
  const holder = { country };
  const taxId = checkIdentifier(holder, 'legal_entity', input.taxIdKind, input.taxId, 'taxId');
  return {
    country,
    taxIdKind: taxId.kind,
    taxId: taxId.value,
    legalName: requiredText(input.legalName, 'legalName'),
    tradeName: optionalText(input.tradeName),
    currency: currencyCode(input.currency),
    timeZone: input.timeZone,
    packData: checkPackData(holder, 'legal_entity', input.packData, todayIn(ctx, input.timeZone)),
  };
}

async function refuseDuplicate(ctx: OperationContext, values: LegalEntityValues, except: Id | null): Promise<void> {
  const taken = await findByKey(ctx, values.country, values.taxId);
  if (taken && taken.id !== except) throw refuse('domain_rule_violated', 'duplicate_tax_id', ['taxId']);
}

function auditFields(row: LegalEntityRow, next: LegalEntityValues, fields: readonly (keyof LegalEntityValues)[]): AuditField[] {
  return fields.map((field) => {
    const column = legalEntity[field];
    if (field === 'packData') return column;
    return { column, from: row[field] as string | null, to: next[field] as string | null };
  });
}

async function insertLegalEntity(ctx: CommandContext, values: LegalEntityValues, id: Id): Promise<LegalEntityView> {
  await refuseDuplicate(ctx, values, null);
  const [row] = await ctx.tx.insert(legalEntity).values({ id, organizationId: ctx.organization.id, ...values }).returning();
  await recordAuditEvent(ctx, { action: 'structure.legal_entity.created', subject: { kind: legalEntityKind, id, legalEntityId: id } });
  return legalEntityView(ctx, row!);
}

async function updateLegalEntity(ctx: CommandContext, row: LegalEntityRow, values: LegalEntityValues, reason?: string): Promise<LegalEntityView> {
  const fields = differences(row, values, CHANGEABLE);
  if (fields.length === 0) throw refuse('domain_rule_violated', 'nothing_changed', null);
  if (fields.includes('taxId')) await refuseDuplicate(ctx, values, row.id);
  const [updated] = await ctx.tx.update(legalEntity)
    .set({ ...values, version: sql`${legalEntity.version} + 1` })
    .where(eq(legalEntity.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'structure.legal_entity.changed',
    subject: { kind: legalEntityKind, id: row.id, legalEntityId: row.id },
    reason,
    changes: [{ table: legalEntity, id: row.id, fields: auditFields(row, values, fields) }],
  });
  return legalEntityView(ctx, updated!);
}

const inputOf = (row: LegalEntityRow): LegalEntityInput => ({ ...row });

/** Creates a Legal Entity. `id` is for deterministic demo data; otherwise a new id is made. */
export const createLegalEntity = defineCommand('structure.createLegalEntity', async (ctx, input: LegalEntityInput & { id?: Id }) =>
  insertLegalEntity(ctx, normalise(ctx, input), input.id ?? newId()),
);

/** Changes a Legal Entity's attributes (its country never changes). Send the version last read. */
export const changeLegalEntity = defineCommand('structure.changeLegalEntity', async (ctx, input: { id: Id; reason?: string } & Partial<Omit<LegalEntityInput, 'country'>>) => {
  const { id, reason, ...changes } = input;
  const row = await findLegalEntity(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  const merged = { ...inputOf(row), ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) } as LegalEntityInput;
  return updateLegalEntity(ctx, row, normalise(ctx, { ...merged, country: row.country }), reason);
});

/**
 * Deactivates a Legal Entity from a date (today in its zone by default). Refused while one of its
 * Establishments is still in use on that date.
 */
export const deactivateLegalEntity = defineCommand('structure.deactivateLegalEntity', async (ctx, input: { id: Id; on?: LocalDate }) => {
  const row = await findLegalEntity(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.deactivatedOn !== null) throw refuse('domain_rule_violated', 'already_deactivated', null);
  const on = input.on ?? todayIn(ctx, row.timeZone);
  const open = await ctx.tx.select({ id: establishment.id, deactivatedOn: establishment.deactivatedOn }).from(establishment)
    .where(and(eq(establishment.organizationId, ctx.organization.id), eq(establishment.legalEntityId, row.id)));
  if (open.some(item => activeOn(item.deactivatedOn, on))) throw refuse('domain_rule_violated', 'has_active_establishments', null);
  const [updated] = await ctx.tx.update(legalEntity)
    .set({ deactivatedOn: on, version: sql`${legalEntity.version} + 1` })
    .where(eq(legalEntity.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'structure.legal_entity.deactivated',
    subject: { kind: legalEntityKind, id: row.id, legalEntityId: row.id },
    changes: [{ table: legalEntity, id: row.id, fields: [{ column: legalEntity.deactivatedOn, from: null, to: on }] }],
  });
  return legalEntityView(ctx, updated!);
});

/** What saving this Legal Entity by its natural key would do, without writing anything. */
export const planLegalEntity = defineQuery('structure.planLegalEntity', async (ctx, input: LegalEntityInput): Promise<SavePlan> => {
  const values = normalise(ctx, input);
  const row = await findByKey(ctx, values.country, values.taxId);
  if (!row) return { outcome: 'create' };
  const fields = differences(row, values, CHANGEABLE);
  return fields.length === 0
    ? { outcome: 'unchanged', id: row.id, version: row.version }
    : { outcome: 'update', id: row.id, version: row.version, fields };
});

/**
 * Creates or updates a Legal Entity by its natural key (country and tax identifier), for import.
 * When nothing differs it writes nothing and reports `unchanged`; it is then meant to run inside a
 * command that records its own audit event (an Import Run), or after `planLegalEntity`.
 */
export const saveLegalEntity = defineCommand('structure.saveLegalEntity', async (ctx, input: LegalEntityInput & { id?: Id }): Promise<SaveResult<LegalEntityView>> => {
  const values = normalise(ctx, input);
  const row = await findByKey(ctx, values.country, values.taxId);
  if (!row) return { outcome: 'created', record: await insertLegalEntity(ctx, values, input.id ?? newId()) };
  if (differences(row, values, CHANGEABLE).length === 0) return { outcome: 'unchanged', record: legalEntityView(ctx, row) };
  return { outcome: 'updated', record: await updateLegalEntity(ctx, row, values) };
});

export const getLegalEntity = defineQuery('structure.legalEntity', async (ctx, input: { id: Id }) =>
  legalEntityView(ctx, await findLegalEntity(ctx, input.id)),
);

/** The Organization's Legal Entities by name; only those in use unless `includeInactive`. */
export const listLegalEntities = defineQuery('structure.legalEntities', async (ctx, input: { includeInactive?: boolean }) => {
  const rows = await ctx.tx.select().from(legalEntity)
    .where(eq(legalEntity.organizationId, ctx.organization.id))
    .orderBy(asc(legalEntity.legalName), asc(legalEntity.id));
  return rows.map(row => legalEntityView(ctx, row)).filter(view => input.includeInactive || view.active);
});

/** Whether the Organization holds any Legal Entity (the demo runner's probe, the first-run check). */
export async function hasLegalEntity(ctx: OperationContext): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: legalEntity.id }).from(legalEntity)
    .where(eq(legalEntity.organizationId, ctx.organization.id))
    .limit(1);
  return row !== undefined;
}

/** The countries of the Organization's Legal Entities (the countries in use, for the Country packs page). */
export async function legalEntityCountries(ctx: OperationContext): Promise<string[]> {
  const rows = await ctx.tx.selectDistinct({ country: legalEntity.country }).from(legalEntity)
    .where(eq(legalEntity.organizationId, ctx.organization.id));
  return rows.map(row => row.country);
}
