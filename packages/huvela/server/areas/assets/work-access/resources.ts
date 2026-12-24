/**
 * Work Resources: the catalogue of what a person may be given access to, with ordered levels, who
 * approves, the resource owner, the review interval and the provisioner. Huvela's own Grants and
 * the Person-user Link are not Work Resources (ADR 0085). Changing them needs
 * `huvela.work_access.configure`.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { noPermission, notFound, refuse } from '../equipment/errors';
import { text } from '../equipment/shared';
import { APPROVALS, type Approval, type ResourceLevel, levelRank } from './domain/model';
import { ASSETS_REQUEST, WORK_ACCESS_CONFIGURE, WORK_ACCESS_FULFIL, WORK_ACCESS_VIEW, resourceKindCatalog, workResourceKind } from './kinds';
import { provisionerKeys } from './ports';
import { assetsWorkResource } from './schema';

export type WorkResourceRow = typeof assetsWorkResource.$inferSelect;

export interface WorkResourceView {
  readonly id: Id;
  readonly name: string;
  readonly kind: string;
  readonly levels: readonly ResourceLevel[];
  readonly approval: Approval;
  readonly ownerPersonId: Id | null;
  readonly custodianPersonId: Id | null;
  readonly reviewIntervalDays: number | null;
  readonly provisionerKey: string;
  readonly legalEntityIds: readonly Id[];
  readonly active: boolean;
  readonly version: number;
}

export const resourceView = (row: WorkResourceRow): WorkResourceView => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  levels: row.levels,
  approval: row.approval,
  ownerPersonId: row.ownerPersonId,
  custodianPersonId: row.custodianPersonId,
  reviewIntervalDays: row.reviewIntervalDays,
  provisionerKey: row.provisionerKey,
  legalEntityIds: row.legalEntityIds,
  active: row.active,
  version: row.version,
});

export interface SaveWorkResourceInput {
  readonly id?: Id | null;
  readonly name: string;
  readonly kind: string;
  readonly levels: readonly ResourceLevel[];
  readonly approval: Approval;
  readonly ownerPersonId?: Id | null;
  readonly custodianPersonId?: Id | null;
  readonly reviewIntervalDays?: number | null;
  readonly provisionerKey?: string | null;
  readonly legalEntityIds?: readonly Id[];
  readonly active?: boolean;
}

export async function findWorkResource(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<WorkResourceRow> {
  const query = ctx.tx.select().from(assetsWorkResource).where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), eq(assetsWorkResource.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('work_resource');
  return row;
}

/** Writes a Work Resource with its audit event; the command and the demo seed come here. */
export async function writeWorkResource(ctx: CommandContext, input: SaveWorkResourceInput & { readonly newId?: Id }): Promise<WorkResourceRow> {
  const name = text(input.name);
  if (name === null) throw refuse('invalid_input', 'name_required', ['name']);
  const catalog = await catalogItems(ctx, { kind: resourceKindCatalog.key });
  if (!catalog.items.some(item => item.code === input.kind)) throw refuse('invalid_input', 'resource_kind_unknown', ['kind']);
  if (!(APPROVALS as readonly string[]).includes(input.approval)) throw refuse('invalid_input', 'approval_invalid', ['approval']);
  if ((input.approval === 'resource_owner' || input.approval === 'both') && !input.ownerPersonId) throw refuse('invalid_input', 'owner_required', ['ownerPersonId']);
  const levels = input.levels.map(level => ({ code: level.code.trim(), label: level.label.trim() })).filter(level => level.code !== '');
  if (levels.length === 0) throw refuse('invalid_input', 'levels_required', ['levels']);
  if (new Set(levels.map(level => level.code)).size !== levels.length) throw refuse('invalid_input', 'level_repeated', ['levels']);
  const interval = input.reviewIntervalDays ?? null;
  if (interval !== null && (!Number.isInteger(interval) || interval < 7 || interval > 730)) throw refuse('invalid_input', 'review_interval_invalid', ['reviewIntervalDays']);
  const provisionerKey = input.provisionerKey ?? 'manual';
  if (!provisionerKeys().includes(provisionerKey)) throw refuse('invalid_input', 'provisioner_unknown', ['provisionerKey']);
  const values = {
    name,
    kind: input.kind,
    levels,
    approval: input.approval,
    ownerPersonId: input.ownerPersonId ?? null,
    custodianPersonId: input.custodianPersonId ?? null,
    reviewIntervalDays: interval,
    provisionerKey,
    legalEntityIds: [...new Set(input.legalEntityIds ?? [])],
    active: input.active ?? true,
  };
  if (input.id) {
    const row = await findWorkResource(ctx, input.id, { lock: true });
    ctx.expectVersion(row.version);
    const [updated] = await ctx.tx.update(assetsWorkResource).set({ ...values, version: row.version + 1 })
      .where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), eq(assetsWorkResource.id, row.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'assets.work_resource.changed',
      subject: { kind: workResourceKind, id: row.id },
      changes: [{ table: assetsWorkResource, id: row.id, fields: [assetsWorkResource.name, { column: assetsWorkResource.approval, from: row.approval, to: values.approval }, assetsWorkResource.levels, assetsWorkResource.active] }],
    });
    return updated!;
  }
  const [created] = await ctx.tx.insert(assetsWorkResource).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    ...values,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.work_resource.created',
    subject: { kind: workResourceKind, id: created!.id },
    changes: [{ table: assetsWorkResource, id: created!.id, fields: [assetsWorkResource.name, { column: assetsWorkResource.approval, to: values.approval }] }],
  });
  return created!;
}

export const saveWorkResource = defineCommand('assets.saveWorkResource', async (ctx, input: SaveWorkResourceInput): Promise<WorkResourceView> => {
  if (!ctx.can(WORK_ACCESS_CONFIGURE)) throw noPermission(WORK_ACCESS_CONFIGURE);
  return resourceView(await writeWorkResource(ctx, input));
});

/** The Work Resources by name; inactive ones too when asked. Readable by anyone who may ask for access. */
export const workResources = defineQuery('assets.workResources', async (ctx, input: { includeInactive?: boolean }): Promise<WorkResourceView[]> => {
  if (![WORK_ACCESS_VIEW, WORK_ACCESS_FULFIL, WORK_ACCESS_CONFIGURE, ASSETS_REQUEST].some(code => ctx.can(code))) throw noPermission(WORK_ACCESS_VIEW);
  const rows = await ctx.tx.select().from(assetsWorkResource)
    .where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), ...(input.includeInactive ? [] : [eq(assetsWorkResource.active, true)])))
    .orderBy(asc(assetsWorkResource.name));
  return rows.map(resourceView);
});

/** The ranking of levels of some resources, for the Kit merge (registered with the equipment group). */
export async function rankLevels(ctx: OperationContext, workResourceIds: readonly Id[]): Promise<(workResourceId: Id, level: string) => number> {
  const rows = workResourceIds.length === 0
    ? []
    : await ctx.tx.select({ id: assetsWorkResource.id, levels: assetsWorkResource.levels }).from(assetsWorkResource)
        .where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), inArray(assetsWorkResource.id, [...workResourceIds])));
  const byId = new Map(rows.map(row => [row.id, row.levels]));
  return (workResourceId, level) => levelRank(byId.get(workResourceId) ?? [], level);
}
