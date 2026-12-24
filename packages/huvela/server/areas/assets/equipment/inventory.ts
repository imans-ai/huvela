/**
 * Asset Types and Assets: the inventory. An Asset Type is the rules of one item of the
 * `assets.asset_type` Catalog; an Asset is one individually tracked thing with a tag unique per
 * Organization. Quantity-tracked types have no Asset rows: their Custodies record what was
 * delivered and returned, and shelf stock is not kept (the log defers it). Personal protective
 * equipment is not modelled here.
 *
 * Changing types needs `huvela.assets.configure`; changing Assets `huvela.assets.manage`; reading
 * `huvela.assets.view`. An Asset's holder and history are read through the access module.
 */
import { and, asc, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { field, readAboutHolders } from './access';
import { isNamedProtectiveType } from './classification';
import { type AssetState, type Condition, type CustodyState, type HolderKind, type ReturnReason, type Tracking, TRACKINGS, canRetire } from './domain/model';
import { noPermission, notFound, refuse } from './errors';
import { type HolderCard, holderCards } from './holders';
import { ASSETS_CONFIGURE, ASSETS_MANAGE, ASSETS_VIEW, assetKind, assetTypeCatalog, assetTypeKind, assetsToday, custodyKind } from './kinds';
import { assetsAsset, assetsCustody, assetsReturn, assetsType } from './schema';
import { text } from './shared';

// ---------------------------------------------------------------------------------------------
// Asset Types

export interface AssetTypeView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly tracking: Tracking;
  readonly returnable: boolean;
  readonly termRequired: boolean;
  readonly inspectionOnReturn: boolean;
  readonly requiresApproval: boolean;
  readonly custodianPersonId: Id | null;
  readonly active: boolean;
  readonly version: number;
}

type AssetTypeRow = typeof assetsType.$inferSelect;

const typeView = (row: AssetTypeRow): AssetTypeView => ({
  id: row.id,
  code: row.code,
  name: row.name,
  tracking: row.tracking,
  returnable: row.returnable,
  termRequired: row.termRequired,
  inspectionOnReturn: row.inspectionOnReturn,
  requiresApproval: row.requiresApproval,
  custodianPersonId: row.custodianPersonId,
  active: row.active,
  version: row.version,
});

export interface SaveAssetTypeInput {
  /** Absent: a new type. */
  readonly id?: Id | null;
  /** A code of the `assets.asset_type` Catalog; fixed once the type exists. */
  readonly code: string;
  readonly name: string;
  readonly tracking: Tracking;
  readonly classification?: 'ordinary' | 'protective';
  readonly returnable?: boolean;
  readonly termRequired?: boolean;
  readonly inspectionOnReturn?: boolean;
  readonly requiresApproval?: boolean;
  readonly custodianPersonId?: Id | null;
  readonly active?: boolean;
}

/** The Asset Type row, or `not_found`; with `lock`, locked until the command commits. */
export async function findAssetType(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AssetTypeRow> {
  const query = ctx.tx.select().from(assetsType).where(and(eq(assetsType.organizationId, ctx.organization.id), eq(assetsType.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('asset_type');
  return row;
}

/** Inserts or changes a type with its audit event; the command and the demo seed come here. */
export async function writeAssetType(ctx: CommandContext, input: SaveAssetTypeInput & { readonly newId?: Id }): Promise<AssetTypeRow> {
  const name = text(input.name);
  if (name === null) throw refuse('invalid_input', 'name_required', ['name']);
  if (input.classification === 'protective') throw refuse('domain_rule_violated', 'protective_type', ['classification']);
  if (input.active !== false && await isNamedProtectiveType(ctx, { code: input.code, name })) {
    throw refuse('domain_rule_violated', 'protective_type', ['name']);
  }
  if (!(TRACKINGS as readonly string[]).includes(input.tracking)) throw refuse('invalid_input', 'tracking_invalid', ['tracking']);
  const values = {
    name,
    tracking: input.tracking,
    returnable: input.returnable ?? true,
    termRequired: input.termRequired ?? true,
    inspectionOnReturn: input.inspectionOnReturn ?? true,
    requiresApproval: input.requiresApproval ?? false,
    custodianPersonId: input.custodianPersonId ?? null,
    active: input.active ?? true,
  };
  if (input.id) {
    const row = await findAssetType(ctx, input.id, { lock: true });
    ctx.expectVersion(row.version);
    if (row.tracking !== values.tracking) {
      const [used] = await ctx.tx.select({ id: assetsCustody.id }).from(assetsCustody)
        .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.assetTypeId, row.id))).limit(1);
      if (used) throw refuse('domain_rule_violated', 'tracking_in_use', ['tracking']);
    }
    const [updated] = await ctx.tx.update(assetsType).set({ ...values, version: row.version + 1 })
      .where(and(eq(assetsType.organizationId, ctx.organization.id), eq(assetsType.id, row.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'assets.asset_type.changed',
      subject: { kind: assetTypeKind, id: row.id },
      changes: [{ table: assetsType, id: row.id, fields: [assetsType.name, { column: assetsType.tracking, from: row.tracking, to: values.tracking }, { column: assetsType.active, from: row.active, to: values.active }] }],
    });
    return updated!;
  }
  const code = input.code.trim();
  const catalog = await catalogItems(ctx, { kind: assetTypeCatalog.key });
  if (!catalog.items.some(item => item.code === code)) throw refuse('invalid_input', 'asset_type_code_unknown', ['code']);
  const [taken] = await ctx.tx.select({ id: assetsType.id }).from(assetsType)
    .where(and(eq(assetsType.organizationId, ctx.organization.id), eq(assetsType.code, code)));
  if (taken) throw refuse('domain_rule_violated', 'asset_type_code_taken', ['code']);
  const [created] = await ctx.tx.insert(assetsType).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    code,
    ...values,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.asset_type.created',
    subject: { kind: assetTypeKind, id: created!.id },
    changes: [{ table: assetsType, id: created!.id, fields: [{ column: assetsType.code, to: code }, assetsType.name, { column: assetsType.tracking, to: values.tracking }] }],
  });
  return created!;
}

export const saveAssetType = defineCommand('assets.saveAssetType', async (ctx, input: SaveAssetTypeInput): Promise<AssetTypeView> => {
  if (!ctx.can(ASSETS_CONFIGURE)) throw noPermission(ASSETS_CONFIGURE);
  return typeView(await writeAssetType(ctx, input));
});

/** Every Asset Type by name; inactive ones too when asked. */
export const assetTypes = defineQuery('assets.assetTypes', async (ctx, input: { includeInactive?: boolean }): Promise<AssetTypeView[]> => {
  const rows = await ctx.tx.select().from(assetsType)
    .where(and(eq(assetsType.organizationId, ctx.organization.id), ...(input.includeInactive ? [] : [eq(assetsType.active, true)])))
    .orderBy(asc(assetsType.name));
  return rows.map(typeView);
});

// ---------------------------------------------------------------------------------------------
// Assets

type AssetRow = typeof assetsAsset.$inferSelect;

export interface AssetView {
  readonly id: Id;
  readonly assetTypeId: Id;
  readonly assetTypeName: string;
  readonly tag: string;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly workLocationId: Id | null;
  readonly state: AssetState;
  readonly notes: string | null;
  /** The holder of the open Custody, when the viewer may see it; `hidden` when outside their population. */
  readonly holder: AssetHolder | null;
  readonly version: number;
}

export type AssetHolder
  = | { readonly kind: 'relationship'; readonly card: HolderCard | null; readonly custodyId: Id; readonly expectedReturn: LocalDate | null }
    | { readonly kind: 'work_location'; readonly workLocationId: Id; readonly custodyId: Id }
    | { readonly kind: 'hidden' };

export interface SaveAssetInput {
  readonly id?: Id | null;
  readonly assetTypeId: Id;
  readonly tag: string;
  readonly serialNumber?: string | null;
  readonly model?: string | null;
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly workLocationId?: Id | null;
  readonly notes?: string | null;
  /** Only for an Asset back from repair or found again: `available`. Other states follow the steps that set them. */
  readonly state?: 'available' | null;
}

/** The Asset row, or `not_found`; with `lock`, locked until the command commits. */
export async function findAsset(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AssetRow> {
  const query = ctx.tx.select().from(assetsAsset).where(and(eq(assetsAsset.organizationId, ctx.organization.id), eq(assetsAsset.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('asset');
  return row;
}

/** Moves an Asset to a state, raising its version; the caller records the audit event of its own step. */
export async function setAssetState(ctx: CommandContext, row: AssetRow, state: AssetState, extra: Partial<typeof assetsAsset.$inferInsert> = {}): Promise<AssetRow> {
  const [updated] = await ctx.tx.update(assetsAsset)
    .set({ state, ...(state !== 'reserved' ? { reservedForProvisionId: null } : {}), ...extra, version: row.version + 1 })
    .where(and(eq(assetsAsset.organizationId, ctx.organization.id), eq(assetsAsset.id, row.id)))
    .returning();
  return updated!;
}

/** Inserts or changes an Asset with its audit event; the command, the import sheet and the demo seed come here. */
export async function writeAsset(ctx: CommandContext, input: SaveAssetInput & { readonly newId?: Id }): Promise<AssetRow> {
  const tag = text(input.tag);
  if (tag === null) throw refuse('invalid_input', 'tag_required', ['tag']);
  const type = await findAssetType(ctx, input.assetTypeId);
  if (type.tracking !== 'individual') throw refuse('invalid_input', 'asset_type_by_quantity', ['assetTypeId']);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const [taken] = await ctx.tx.select({ id: assetsAsset.id }).from(assetsAsset)
    .where(and(eq(assetsAsset.organizationId, ctx.organization.id), eq(assetsAsset.tag, tag)));
  if (taken && taken.id !== input.id) throw refuse('domain_rule_violated', 'tag_taken', ['tag']);
  const values = {
    assetTypeId: type.id,
    tag,
    serialNumber: text(input.serialNumber),
    model: text(input.model),
    legalEntityId: input.legalEntityId,
    establishmentId: input.establishmentId ?? null,
    workLocationId: input.workLocationId ?? null,
    notes: text(input.notes),
  };
  if (input.id) {
    const row = await findAsset(ctx, input.id, { lock: true });
    ctx.expectVersion(row.version);
    let state = row.state;
    if (input.state === 'available') {
      if (row.state !== 'in_repair' && row.state !== 'missing') throw refuse('domain_rule_violated', 'state_not_restorable', ['state']);
      const [open] = await ctx.tx.select({ id: assetsCustody.id }).from(assetsCustody)
        .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.assetId, row.id), eq(assetsCustody.state, 'open')));
      state = open ? 'in_custody' : 'available';
    }
    const [updated] = await ctx.tx.update(assetsAsset).set({ ...values, state, version: row.version + 1 })
      .where(and(eq(assetsAsset.organizationId, ctx.organization.id), eq(assetsAsset.id, row.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'assets.asset.changed',
      subject: { kind: assetKind, id: row.id, legalEntityId: values.legalEntityId },
      changes: [{ table: assetsAsset, id: row.id, fields: [assetsAsset.tag, assetsAsset.serialNumber, { column: assetsAsset.state, from: row.state, to: state }] }],
    });
    return updated!;
  }
  const [created] = await ctx.tx.insert(assetsAsset).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    ...values,
    state: 'available',
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.asset.created',
    subject: { kind: assetKind, id: created!.id, legalEntityId: values.legalEntityId },
    changes: [{ table: assetsAsset, id: created!.id, fields: [{ column: assetsAsset.tag, to: tag }, assetsAsset.serialNumber, { column: assetsAsset.assetTypeId, to: type.id }] }],
  });
  return created!;
}

export const saveAsset = defineCommand('assets.saveAsset', async (ctx, input: SaveAssetInput): Promise<AssetView> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await writeAsset(ctx, input);
  return (await assetViews(ctx, [row]))[0]!;
});

/** Retires an Asset nobody holds (sold, scrapped, given away), with a reason. */
export const retireAsset = defineCommand('assets.retireAsset', async (ctx, input: { id: Id; reason: string }): Promise<AssetView> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findAsset(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (!canRetire(row.state)) throw refuse('domain_rule_violated', row.state === 'retired' ? 'asset_retired' : 'asset_held');
  const updated = await setAssetState(ctx, row, 'retired', { retiredAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'assets.asset.retired',
    subject: { kind: assetKind, id: row.id, legalEntityId: row.legalEntityId },
    reason,
    changes: [{ table: assetsAsset, id: row.id, fields: [{ column: assetsAsset.state, from: row.state, to: 'retired' }] }],
  });
  return (await assetViews(ctx, [updated]))[0]!;
});

interface OpenCustodyRow {
  id: Id;
  assetId: Id | null;
  holderKind: HolderKind;
  relationshipId: Id | null;
  workLocationId: Id | null;
  expectedReturn: LocalDate | null;
}

/** The open Custodies of some Assets, keyed by Asset, as the viewer may see them. */
async function openCustodies(ctx: OperationContext, assetIds: readonly Id[]): Promise<Map<Id, OpenCustodyRow | 'hidden'>> {
  const out = new Map<Id, OpenCustodyRow | 'hidden'>();
  if (assetIds.length === 0) return out;
  const all = await ctx.tx.select({ id: assetsCustody.id, assetId: assetsCustody.assetId }).from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.assetId, [...assetIds]), eq(assetsCustody.state, 'open')));
  for (const row of all) if (row.assetId) out.set(row.assetId, 'hidden');
  if (all.length === 0) return out;
  const visible = await readAboutHolders<OpenCustodyRow>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: custodyKind,
    anchors: assetsCustody,
    tables: assetsCustody,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsCustody.id,
      assetId: assetsCustody.assetId,
      holderKind: assetsCustody.holderKind,
      relationshipId: assetsCustody.relationshipId,
      workLocationId: assetsCustody.workLocationId,
      expectedReturn: assetsCustody.expectedReturn,
      ...select,
    }).from(assetsCustody).where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.id, all.map(row => row.id)), where)),
  });
  for (const row of visible) {
    const assetId = field(row, 'assetId');
    const holderKind = field(row, 'holderKind');
    if (assetId === null || holderKind === null) continue;
    out.set(assetId, {
      id: row.id,
      assetId,
      holderKind,
      relationshipId: field(row, 'relationshipId'),
      workLocationId: field(row, 'workLocationId'),
      expectedReturn: field(row, 'expectedReturn'),
    });
  }
  return out;
}

export async function assetViews(ctx: OperationContext, rows: readonly AssetRow[]): Promise<AssetView[]> {
  const types = new Map((await ctx.tx.select().from(assetsType).where(eq(assetsType.organizationId, ctx.organization.id))).map(row => [row.id, row]));
  const custodies = await openCustodies(ctx, rows.map(row => row.id));
  const relationshipIds = [...custodies.values()].flatMap(custody => (custody !== 'hidden' && custody.relationshipId ? [custody.relationshipId] : []));
  const cards = await holderCards(ctx, relationshipIds, assetsToday(ctx));
  return rows.map((row) => {
    const custody = custodies.get(row.id);
    let holder: AssetHolder | null = null;
    if (custody === 'hidden') holder = { kind: 'hidden' };
    else if (custody?.holderKind === 'relationship' && custody.relationshipId) {
      holder = { kind: 'relationship', card: cards.get(custody.relationshipId) ?? null, custodyId: custody.id, expectedReturn: custody.expectedReturn };
    }
    else if (custody?.holderKind === 'work_location' && custody.workLocationId) holder = { kind: 'work_location', workLocationId: custody.workLocationId, custodyId: custody.id };
    return {
      id: row.id,
      assetTypeId: row.assetTypeId,
      assetTypeName: types.get(row.assetTypeId)?.name ?? '',
      tag: row.tag,
      serialNumber: row.serialNumber,
      model: row.model,
      legalEntityId: row.legalEntityId,
      establishmentId: row.establishmentId,
      workLocationId: row.workLocationId,
      state: row.state,
      notes: row.notes,
      holder,
      version: row.version,
    };
  });
}

export interface InventoryFilter {
  readonly assetTypeId?: Id | null;
  readonly state?: AssetState | null;
  readonly legalEntityId?: Id | null;
  readonly workLocationId?: Id | null;
  /** Matches the tag, the serial number or the model. */
  readonly search?: string | null;
}

/** The Assets matching the filters, by tag, with their holder as the viewer may see it. */
export const inventory = defineQuery('assets.inventory', async (ctx, input: InventoryFilter): Promise<AssetView[]> => {
  if (!ctx.can(ASSETS_VIEW)) throw noPermission(ASSETS_VIEW);
  const conditions: SQL[] = [eq(assetsAsset.organizationId, ctx.organization.id)];
  if (input.assetTypeId) conditions.push(eq(assetsAsset.assetTypeId, input.assetTypeId));
  if (input.state) conditions.push(eq(assetsAsset.state, input.state));
  if (input.legalEntityId) conditions.push(eq(assetsAsset.legalEntityId, input.legalEntityId));
  if (input.workLocationId) conditions.push(eq(assetsAsset.workLocationId, input.workLocationId));
  const search = text(input.search);
  if (search !== null) {
    const pattern = `%${search.replace(/[%_\\]/g, char => `\\${char}`)}%`;
    conditions.push(or(ilike(assetsAsset.tag, pattern), ilike(assetsAsset.serialNumber, pattern), ilike(assetsAsset.model, pattern))!);
  }
  const rows = await ctx.tx.select().from(assetsAsset).where(and(...conditions)).orderBy(asc(assetsAsset.tag)).limit(500);
  return assetViews(ctx, rows);
});

/** One entry of an Asset's Custody history, as the viewer may see it. */
export interface CustodyHistoryEntry {
  readonly custodyId: Id;
  readonly holderKind: HolderKind | null;
  readonly holder: HolderCard | null;
  readonly workLocationId: Id | null;
  readonly deliveredAt: string | null;
  readonly conditionOut: Condition | null;
  readonly state: CustodyState | null;
  readonly returnedAt: string | null;
  readonly conditionIn: Condition | null;
  readonly reason: ReturnReason | null;
  /** True when the access module withheld who held it. */
  readonly hidden: boolean;
}

export interface AssetDetail extends AssetView {
  readonly history: readonly CustodyHistoryEntry[];
}

/** One Asset with its Custody history, most recent first. */
export const asset = defineQuery('assets.asset', async (ctx, input: { id: Id }): Promise<AssetDetail> => {
  if (!ctx.can(ASSETS_VIEW)) throw noPermission(ASSETS_VIEW);
  const row = await findAsset(ctx, input.id);
  const [view] = await assetViews(ctx, [row]);
  const ids = await ctx.tx.select({ id: assetsCustody.id }).from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.assetId, row.id)))
    .orderBy(desc(assetsCustody.createdAt));
  type HistoryRow = { id: Id; holderKind: HolderKind; relationshipId: Id | null; workLocationId: Id | null; conditionOut: Condition; state: CustodyState; createdAt: string };
  const visible = ids.length === 0
    ? []
    : await readAboutHolders<HistoryRow>(ctx, {
        capability: ASSETS_VIEW,
        subjectKind: custodyKind,
        anchors: assetsCustody,
        tables: assetsCustody,
        query: ({ where, select }) => ctx.tx.select({
          id: assetsCustody.id,
          holderKind: assetsCustody.holderKind,
          relationshipId: assetsCustody.relationshipId,
          workLocationId: assetsCustody.workLocationId,
          conditionOut: assetsCustody.conditionOut,
          state: assetsCustody.state,
          createdAt: assetsCustody.createdAt,
          ...select,
        }).from(assetsCustody).where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.id, ids.map(item => item.id)), where)),
      });
  const byId = new Map(visible.map(item => [item.id, item]));
  const returns = ids.length === 0
    ? []
    : await ctx.tx.select().from(assetsReturn)
        .where(and(eq(assetsReturn.organizationId, ctx.organization.id), inArray(assetsReturn.custodyId, ids.map(item => item.id))));
  const cards = await holderCards(ctx, visible.flatMap((item) => {
    const id = field(item, 'relationshipId');
    return id ? [id] : [];
  }), assetsToday(ctx));
  const history = ids.map(({ id }): CustodyHistoryEntry => {
    const seen = byId.get(id);
    const back = returns.find(item => item.custodyId === id);
    if (!seen) return { custodyId: id, holderKind: null, holder: null, workLocationId: null, deliveredAt: null, conditionOut: null, state: null, returnedAt: null, conditionIn: null, reason: null, hidden: true };
    const relationshipId = field(seen, 'relationshipId');
    return {
      custodyId: id,
      holderKind: field(seen, 'holderKind'),
      holder: relationshipId ? cards.get(relationshipId) ?? null : null,
      workLocationId: field(seen, 'workLocationId'),
      deliveredAt: field(seen, 'createdAt'),
      conditionOut: field(seen, 'conditionOut'),
      state: field(seen, 'state'),
      returnedAt: back?.receivedAt ?? null,
      conditionIn: back?.condition ?? null,
      reason: back?.reason ?? null,
      hidden: false,
    };
  });
  return { ...view!, history };
});
