/**
 * Kits: what a relationship should get, by closed predicates over its facts (Legal Entity,
 * Establishment, Work Location, unit subtree, Job, work arrangement, relationship kind, Worker
 * Category). Resolution is additive: the union of matching Kits, the higher quantity or level per
 * line, with provenance. A predicate whose fact is `unknown` makes its Kit "unresolved": its lines
 * are proposed and flagged for a person to decide.
 *
 * `saveKit` needs `huvela.assets.configure`; `kitFor` is a read for the Custodian's provisioning
 * and for the Journey Actions. A Kit line naming a Work Resource is refused until the `work-access`
 * group lands; the table and the merge already carry them.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { unitDescendants } from '../../org';
import { traits } from '../../people';
import { type KitDefinition, type KitFacts, type KitLine, type KitPredicates, type KitResolution, NO_PREDICATES, resolveKits } from './domain/kits';
import { noPermission, notFound, refuse } from './errors';
import { placementFacts, relationshipAnchors } from './holders';
import { ASSETS_CONFIGURE, ASSETS_MANAGE, ASSETS_VIEW, kitKind } from './kinds';
import { resourceLevels } from './ports';
import { assetsKit, assetsKitLine, assetsType } from './schema';
import { text } from './shared';

export interface KitView {
  readonly id: Id;
  readonly name: string;
  readonly predicates: KitPredicates;
  readonly lines: readonly (KitLine & { readonly id: Id })[];
  readonly active: boolean;
  readonly version: number;
}

export interface SaveKitInput {
  readonly id?: Id | null;
  readonly name: string;
  readonly predicates?: Partial<KitPredicates> | null;
  readonly lines: readonly KitLine[];
  readonly active?: boolean;
}

type KitRow = typeof assetsKit.$inferSelect;
type KitLineRow = typeof assetsKitLine.$inferSelect;

function lineOf(row: KitLineRow): (KitLine & { readonly id: Id }) | null {
  if (row.assetTypeId && row.quantity) return { id: row.id, kind: 'asset_type', assetTypeId: row.assetTypeId, quantity: row.quantity };
  if (row.workResourceId && row.level) return { id: row.id, kind: 'work_resource', workResourceId: row.workResourceId, level: row.level };
  return null;
}

async function kitViews(ctx: OperationContext, rows: readonly KitRow[]): Promise<KitView[]> {
  if (rows.length === 0) return [];
  const lines = await ctx.tx.select().from(assetsKitLine)
    .where(and(eq(assetsKitLine.organizationId, ctx.organization.id), inArray(assetsKitLine.kitId, rows.map(row => row.id))))
    .orderBy(asc(assetsKitLine.createdAt));
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    predicates: row.predicates,
    lines: lines.filter(line => line.kitId === row.id).flatMap((line) => {
      const found = lineOf(line);
      return found ? [found] : [];
    }),
    active: row.active,
    version: row.version,
  }));
}

const unique = <T>(values: readonly T[] | undefined): T[] => [...new Set(values ?? [])];

function predicatesOf(input: Partial<KitPredicates> | null | undefined): KitPredicates {
  return {
    legalEntityIds: unique(input?.legalEntityIds),
    establishmentIds: unique(input?.establishmentIds),
    workLocationIds: unique(input?.workLocationIds),
    unitIds: unique(input?.unitIds),
    jobIds: unique(input?.jobIds),
    arrangements: unique(input?.arrangements),
    relationshipKinds: unique(input?.relationshipKinds),
    workerCategories: unique(input?.workerCategories),
  };
}

/** Writes a Kit and replaces its lines, with the audit event; the command and the demo seed come here. */
export async function writeKit(ctx: CommandContext, input: SaveKitInput & { readonly newId?: Id }): Promise<KitRow> {
  const name = text(input.name);
  if (name === null) throw refuse('invalid_input', 'name_required', ['name']);
  if (input.lines.length === 0) throw refuse('invalid_input', 'kit_lines_required', ['lines']);
  const seen = new Set<string>();
  for (const [index, line] of input.lines.entries()) {
    const key = line.kind === 'asset_type' ? `t:${line.assetTypeId}` : `r:${line.workResourceId}`;
    if (seen.has(key)) throw refuse('invalid_input', 'kit_line_repeated', ['lines', String(index)]);
    seen.add(key);
    if (line.kind === 'asset_type') {
      if (!Number.isInteger(line.quantity) || line.quantity < 1) throw refuse('invalid_input', 'quantity_invalid', ['lines', String(index), 'quantity']);
      const [type] = await ctx.tx.select({ id: assetsType.id }).from(assetsType)
        .where(and(eq(assetsType.organizationId, ctx.organization.id), eq(assetsType.id, line.assetTypeId)));
      if (!type) throw refuse('invalid_input', 'asset_type_unknown', ['lines', String(index), 'assetTypeId']);
    }
    else {
      const rank = await resourceLevels(ctx, [line.workResourceId]);
      if (rank(line.workResourceId, line.level.trim()) < 0) throw refuse('invalid_input', 'work_resource_unavailable', ['lines', String(index), 'workResourceId']);
    }
  }
  const predicates = predicatesOf(input.predicates);
  let row: KitRow;
  if (input.id) {
    const [found] = await ctx.tx.select().from(assetsKit).where(and(eq(assetsKit.organizationId, ctx.organization.id), eq(assetsKit.id, input.id))).for('update');
    if (!found) throw notFound('kit');
    ctx.expectVersion(found.version);
    const [updated] = await ctx.tx.update(assetsKit).set({ name, predicates, active: input.active ?? found.active, version: found.version + 1 })
      .where(and(eq(assetsKit.organizationId, ctx.organization.id), eq(assetsKit.id, found.id))).returning();
    await ctx.tx.delete(assetsKitLine).where(and(eq(assetsKitLine.organizationId, ctx.organization.id), eq(assetsKitLine.kitId, found.id)));
    row = updated!;
  }
  else {
    const [created] = await ctx.tx.insert(assetsKit).values({
      organizationId: ctx.organization.id,
      ...(input.newId ? { id: input.newId } : {}),
      name,
      predicates,
      active: input.active ?? true,
    }).returning();
    row = created!;
  }
  const lineIds = input.lines.map(() => newId());
  await ctx.tx.insert(assetsKitLine).values(input.lines.map((line, index) => ({
    organizationId: ctx.organization.id,
    id: lineIds[index]!,
    kitId: row.id,
    ...(line.kind === 'asset_type'
      ? { assetTypeId: line.assetTypeId, quantity: line.quantity }
      : { workResourceId: line.workResourceId, level: line.level.trim() }),
  })));
  await recordAuditEvent(ctx, {
    action: input.id ? 'assets.kit.changed' : 'assets.kit.created',
    subject: { kind: kitKind, id: row.id },
    changes: [
      { table: assetsKit, id: row.id, fields: [assetsKit.name, assetsKit.predicates, assetsKit.active] },
      ...input.lines.map((line, index) => ({
        table: assetsKitLine,
        id: lineIds[index]!,
        fields: line.kind === 'asset_type'
          ? [{ column: assetsKitLine.assetTypeId, to: line.assetTypeId }, { column: assetsKitLine.quantity, to: line.quantity }]
          : [{ column: assetsKitLine.workResourceId, to: line.workResourceId }, { column: assetsKitLine.level, to: line.level.trim() }],
      })),
    ],
  });
  return row;
}

export const saveKit = defineCommand('assets.saveKit', async (ctx, input: SaveKitInput): Promise<KitView> => {
  if (!ctx.can(ASSETS_CONFIGURE)) throw noPermission(ASSETS_CONFIGURE);
  return (await kitViews(ctx, [await writeKit(ctx, input)]))[0]!;
});

/** Every Kit by name, inactive ones too when asked. */
export const kits = defineQuery('assets.kits', async (ctx, input: { includeInactive?: boolean }): Promise<KitView[]> => {
  if (!ctx.can(ASSETS_VIEW) && !ctx.can(ASSETS_CONFIGURE)) throw noPermission(ASSETS_VIEW);
  const rows = await ctx.tx.select().from(assetsKit)
    .where(and(eq(assetsKit.organizationId, ctx.organization.id), ...(input.includeInactive ? [] : [eq(assetsKit.active, true)])))
    .orderBy(asc(assetsKit.name));
  return kitViews(ctx, rows);
});

/** The facts of a relationship on a date as the Kit predicates read them. */
export async function kitFactsOf(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<KitFacts> {
  const anchors = await relationshipAnchors(ctx, relationshipId, on);
  const placement = await placementFacts(ctx, relationshipId, on);
  const traitsOf = await traits(ctx, { relationshipId, date: on });
  return {
    legalEntityId: anchors.legalEntityId,
    establishmentId: placement.setting === 'unknown' ? 'unknown' : placement.setting.establishmentId,
    workLocationId: placement.setting === 'unknown' ? 'unknown' : placement.setting.workLocationId,
    unitsInScope: placement.assignment === 'unknown' ? 'unknown' : [placement.assignment.unitId],
    jobId: placement.assignment === 'unknown' ? 'unknown' : placement.assignment.jobId,
    arrangement: placement.setting === 'unknown' ? 'unknown' : placement.setting.arrangement,
    relationshipKind: traitsOf.kind,
    workerCategory: traitsOf.category,
  };
}

/**
 * The Kits for a relationship's facts on a date and their merged lines; with `facts` the caller
 * gives the facts (a move resolves against the facts after the Movement).
 */
export async function resolveKitFor(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; facts?: KitFacts }): Promise<KitResolution> {
  const factsOf = input.facts ?? await kitFactsOf(ctx, input.relationshipId, input.date);
  const views = await kitViews(ctx, await ctx.tx.select().from(assetsKit)
    .where(and(eq(assetsKit.organizationId, ctx.organization.id), eq(assetsKit.active, true)))
    .orderBy(asc(assetsKit.name)));
  const definitions: KitDefinition[] = [];
  for (const view of views) {
    const unitIds = view.predicates.unitIds.length > 0
      ? unique([...view.predicates.unitIds, ...await unitDescendants(ctx, { unitIds: view.predicates.unitIds, on: input.date })])
      : [];
    definitions.push({ id: view.id, name: view.name, predicates: { ...NO_PREDICATES, ...view.predicates, unitIds }, lines: view.lines });
  }
  const resourceIds = unique(views.flatMap(view => view.lines.flatMap(line => (line.kind === 'work_resource' ? [line.workResourceId] : []))));
  const rank = await resourceLevels(ctx, resourceIds);
  return resolveKits(definitions, factsOf, rank);
}

/** What the Kits give a relationship on a date (the Custodian's preview; the provisioning actions). */
export const kitFor = defineQuery('assets.kitFor', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<KitResolution> => {
  if (!ctx.can(ASSETS_VIEW) && !ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_VIEW);
  return resolveKitFor(ctx, input);
});
