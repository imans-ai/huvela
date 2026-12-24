/**
 * Cost Centres (ADR 0016 item 7): their own list, a code unique per Organization, an optional
 * parent, an optional Legal Entity restriction and the dates they are active. Not effective-dated:
 * a rename applies to the whole history, and every change is audited with its values.
 *
 * Deactivating (an end date) is refused while anything points at the centre on or after that date:
 * a unit whose default it is, an active child, or what the usage port reports (relationships'
 * allocations). A centre that was ever used is never deleted.
 */
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { costCentreCycle } from './domain/allocation';
import { checkedEntity, entitiesById } from './legal-entities';
import { notFound, orgCostCentreKind, recordCode, refuse, refuseWhileUsed, requiredText, structureToday } from './kinds';
import { lockOrganisationDesign } from './settings';
import { orgCostCentre, orgUnit, orgUnitVersion } from './schema';

export interface CostCentreInput {
  readonly code: string;
  readonly name: string;
  readonly parentId?: Id | null;
  readonly legalEntityId?: Id | null;
  /** Today by default. */
  readonly activeFrom?: LocalDate | null;
  /** First day it is no longer active; null keeps it active. */
  readonly activeUntil?: LocalDate | null;
}

export interface CostCentreView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly parentId: Id | null;
  readonly parentCode: string | null;
  readonly legalEntityId: Id | null;
  readonly legalEntityName: string | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  /** Active on the date read (today by default). */
  readonly active: boolean;
  readonly version: number;
}

type CostCentreRow = typeof orgCostCentre.$inferSelect;

/** Whether a centre is active on a date. */
export const centreActiveOn = (row: Pick<CostCentreRow, 'activeFrom' | 'activeUntil'>, on: LocalDate): boolean =>
  row.activeFrom <= on && (row.activeUntil === null || on < row.activeUntil);

async function allCentres(ctx: OperationContext): Promise<CostCentreRow[]> {
  return ctx.tx.select().from(orgCostCentre).where(eq(orgCostCentre.organizationId, ctx.organization.id)).orderBy(asc(orgCostCentre.code));
}

/** A centre of the Organization, or `not_found`. */
export async function findCostCentre(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CostCentreRow> {
  const query = ctx.tx.select().from(orgCostCentre).where(and(eq(orgCostCentre.organizationId, ctx.organization.id), eq(orgCostCentre.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('org_cost_centre');
  return row;
}

function views(rows: readonly CostCentreRow[], entities: Map<Id, { name: string }>, on: LocalDate): CostCentreView[] {
  const codes = new Map(rows.map(row => [row.id, row.code]));
  return rows.map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
    parentCode: row.parentId ? codes.get(row.parentId) ?? null : null,
    legalEntityId: row.legalEntityId,
    legalEntityName: row.legalEntityId ? entities.get(row.legalEntityId)?.name ?? null : null,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    active: centreActiveOn(row, on),
    version: row.version,
  }));
}

async function viewOf(ctx: OperationContext, id: Id): Promise<CostCentreView> {
  const rows = await allCentres(ctx);
  const found = views(rows, await entitiesById(ctx), structureToday(ctx)).find(view => view.id === id);
  if (!found) throw notFound('org_cost_centre');
  return found;
}

interface Normalised {
  readonly code: string;
  readonly name: string;
  readonly parentId: Id | null;
  readonly legalEntityId: Id | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
}

async function normalise(ctx: CommandContext, input: CostCentreInput, current: CostCentreRow | null): Promise<Normalised> {
  const entity = await checkedEntity(ctx, input.legalEntityId === undefined ? current?.legalEntityId : input.legalEntityId);
  const activeFrom = input.activeFrom ?? current?.activeFrom ?? structureToday(ctx);
  const activeUntil = input.activeUntil === undefined ? current?.activeUntil ?? null : input.activeUntil;
  if (activeUntil !== null && activeUntil <= activeFrom) throw refuse('invalid_input', 'active_dates', ['activeUntil']);
  return {
    code: recordCode(input.code),
    name: requiredText(input.name, 'name'),
    parentId: (input.parentId === undefined ? current?.parentId : input.parentId) ?? null,
    legalEntityId: entity?.id ?? null,
    activeFrom,
    activeUntil,
  };
}

async function checkParentAndChildren(ctx: CommandContext, id: Id, next: Normalised): Promise<void> {
  const rows = await allCentres(ctx);
  if (next.parentId !== null) {
    const parent = rows.find(row => row.id === next.parentId);
    if (!parent) throw refuse('invalid_input', 'cost_centre_unknown', ['parentId']);
    const parents = new Map(rows.map(row => [row.id, row.parentId]));
    if (costCentreCycle(parents, id, next.parentId)) throw refuse('domain_rule_violated', 'cost_centre_cycle', ['parentId']);
    if (parent.legalEntityId !== null && parent.legalEntityId !== next.legalEntityId) {
      throw refuse('domain_rule_violated', 'parent_centre_legal_entity', ['legalEntityId']);
    }
  }
  const children = rows.filter(row => row.parentId === id);
  if (next.legalEntityId !== null && children.some(child => child.legalEntityId !== next.legalEntityId)) {
    throw refuse('domain_rule_violated', 'child_centres_legal_entity', ['legalEntityId']);
  }
  if (next.activeUntil !== null && children.some(child => child.activeUntil === null || child.activeUntil > next.activeUntil!)) {
    throw refuse('domain_rule_violated', 'cost_centre_has_active_children', ['activeUntil']);
  }
}

/** Refuses an end date while a unit still takes the centre as its default on or after it. */
async function refuseWhileDefault(ctx: CommandContext, id: Id, until: LocalDate): Promise<void> {
  const [row] = await ctx.tx.select({ unitId: orgUnitVersion.subjectId }).from(orgUnitVersion)
    .innerJoin(orgUnit, and(eq(orgUnit.organizationId, orgUnitVersion.organizationId), eq(orgUnit.id, orgUnitVersion.subjectId)))
    .where(and(
      eq(orgUnitVersion.organizationId, ctx.organization.id),
      eq(orgUnitVersion.defaultCostCentreId, id),
      isNull(orgUnitVersion.supersededAt),
      or(isNull(orgUnitVersion.validTo), gt(orgUnitVersion.validTo, until)),
      or(isNull(orgUnit.closedOn), gt(orgUnit.closedOn, until)),
    ))
    .limit(1);
  if (row) throw refuse('domain_rule_violated', 'cost_centre_default_of_unit', ['activeUntil']);
}

async function refuseDuplicateCode(ctx: CommandContext, code: string, except: Id | null): Promise<void> {
  const [taken] = await ctx.tx.select({ id: orgCostCentre.id }).from(orgCostCentre)
    .where(and(eq(orgCostCentre.organizationId, ctx.organization.id), eq(orgCostCentre.code, code)));
  if (taken && taken.id !== except) throw refuse('domain_rule_violated', 'duplicate_cost_centre_code', ['code'], { code });
}

const FIELDS = ['code', 'name', 'parentId', 'legalEntityId', 'activeFrom', 'activeUntil'] as const;

/**
 * Creates a Cost Centre (without `id`; `newId` chooses its id, for the demo and import) or changes
 * one (with `id` and the version last read).
 */
export const saveCostCentre = defineCommand('org.saveCostCentre', async (ctx, input: CostCentreInput & { id?: Id; newId?: Id }): Promise<CostCentreView> => {
  await lockOrganisationDesign(ctx);
  if (!input.id) {
    const id = input.newId ?? newId();
    const next = await normalise(ctx, input, null);
    await refuseDuplicateCode(ctx, next.code, null);
    await checkParentAndChildren(ctx, id, next);
    await ctx.tx.insert(orgCostCentre).values({ id, organizationId: ctx.organization.id, ...next });
    await recordAuditEvent(ctx, { action: 'org.cost_centre.created', subject: { kind: orgCostCentreKind, id, ...(next.legalEntityId ? { legalEntityId: next.legalEntityId } : {}) } });
    return viewOf(ctx, id);
  }
  const row = await findCostCentre(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const next = await normalise(ctx, input, row);
  const fields: AuditField[] = FIELDS
    .filter(key => row[key] !== next[key])
    .map(key => ({ column: orgCostCentre[key], from: row[key], to: next[key] }));
  if (fields.length === 0) throw refuse('domain_rule_violated', 'nothing_changed', null);
  if (next.code !== row.code) await refuseDuplicateCode(ctx, next.code, row.id);
  await checkParentAndChildren(ctx, row.id, next);
  if (next.activeUntil !== null && next.activeUntil !== row.activeUntil) {
    await refuseWhileDefault(ctx, row.id, next.activeUntil);
    await refuseWhileUsed(ctx, 'cost_centre', row.id, next.activeUntil);
  }
  await ctx.tx.update(orgCostCentre).set({ ...next, version: sql`${orgCostCentre.version} + 1` }).where(eq(orgCostCentre.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'org.cost_centre.changed',
    subject: { kind: orgCostCentreKind, id: row.id, ...(next.legalEntityId ? { legalEntityId: next.legalEntityId } : {}) },
    changes: [{ table: orgCostCentre, id: row.id, fields }],
  });
  return viewOf(ctx, row.id);
});

/**
 * The Organization's Cost Centres by code, with whether each is active on `on` (today by default):
 * only those active then unless `includeInactive`; only those usable for a Legal Entity (its own
 * and unrestricted ones) when one is given.
 */
export const listCostCentres = defineQuery('org.costCentres', async (ctx, input: { on?: LocalDate | null; legalEntityId?: Id | null; includeInactive?: boolean }): Promise<CostCentreView[]> => {
  const on = input.on ?? structureToday(ctx);
  return views(await allCentres(ctx), await entitiesById(ctx), on)
    .filter(view => input.includeInactive || view.active)
    .filter(view => !input.legalEntityId || view.legalEntityId === null || view.legalEntityId === input.legalEntityId);
});
