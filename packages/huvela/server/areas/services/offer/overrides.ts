/**
 * HR's overlay on a Linked Service (ADR 0090), under `huvela.services.configure`:
 *
 * - `overrideLinkedService(ctx, { key, hidden?, labels?, category?, order?, featured?, audience? })`
 *   writes the whole overlay of one registered Linked Service (send the version you read when one
 *   exists). `audience` is an Audience definition that only narrows: the catalogue lists the
 *   Service to someone the owner allows *and* the Audience addresses; `null` removes it, absent
 *   keeps it. The route, the fulfilment and who may open it are not here at all.
 * - `linkedServiceOverlays(ctx, {})`: every registered Linked Service with the owner's defaults and
 *   HR's overlay, for the settings page.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type AudienceDescription, defineAudience, describeAudience } from '../../../kernel/audience';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Fulfilment, type Opener, SERVICE_CATEGORIES, type ServiceCategory, type ServiceLabels, type ServiceStage, cleanLabels } from './domain/catalog';
import { noPermission, notFound, refuse } from './errors';
import { type OverrideRow, findOverride, overridesOf } from './catalog';
import { SERVICES_CONFIGURE, linkedServiceKind } from './kinds';
import { linkedService, linkedServices } from './registry';
import { servicesLinkedServiceOverride } from './schema';

/** The highest order a Service may be given inside its category. */
export const MAX_ORDER = 9999;

export interface OverrideLinkedServiceInput {
  readonly key: string;
  readonly hidden?: boolean;
  /** HR's label per data locale; an empty one keeps the owner's. */
  readonly labels?: Readonly<Record<string, unknown>>;
  /** `null` keeps the owner's category. */
  readonly category?: string | null;
  /** `null` keeps the registration order. */
  readonly order?: number | null;
  readonly featured?: boolean;
  /** An Audience definition that narrows; `null` removes it; absent keeps it. */
  readonly audience?: unknown;
}

export interface OverlayView {
  readonly key: string;
  readonly hidden: boolean;
  readonly labels: ServiceLabels;
  readonly category: ServiceCategory | null;
  readonly order: number | null;
  readonly featured: boolean;
  readonly audienceVersionId: Id | null;
  readonly version: number;
}

export const overlayView = (row: OverrideRow): OverlayView => ({
  key: row.serviceKey,
  hidden: row.hidden,
  labels: row.labels,
  category: row.category,
  order: row.sortOrder,
  featured: row.featured,
  audienceVersionId: row.audienceVersionId,
  version: row.version,
});

function checkCategory(category: string | null | undefined): ServiceCategory | null {
  if (category === null || category === undefined) return null;
  if (!(SERVICE_CATEGORIES as readonly string[]).includes(category)) throw refuse('invalid_input', 'unknown_category', ['category']);
  return category as ServiceCategory;
}

function checkOrder(order: number | null | undefined): number | null {
  if (order === null || order === undefined) return null;
  if (!Number.isInteger(order) || order < 0 || order > MAX_ORDER) throw refuse('invalid_input', 'order_out_of_range', ['order'], { max: MAX_ORDER });
  return order;
}

function checkLabels(labels: Readonly<Record<string, unknown>> | undefined): ServiceLabels {
  const cleaned = cleanLabels(labels ?? {});
  if ('problem' in cleaned) throw refuse('invalid_input', cleaned.problem, ['labels', cleaned.locale]);
  return cleaned.labels;
}

/** Writes an overlay without the Permission check; the command and the demo come here. */
export async function writeOverride(ctx: CommandContext, input: OverrideLinkedServiceInput): Promise<OverrideRow> {
  const service = linkedService(input.key);
  if (!service) throw notFound('service');
  const values = {
    hidden: input.hidden ?? false,
    labels: checkLabels(input.labels),
    category: checkCategory(input.category),
    sortOrder: checkOrder(input.order),
    featured: input.featured ?? false,
  };
  const existing = await findOverride(ctx, input.key, { lock: true });
  if (existing) ctx.expectVersion(existing.version);
  const audienceVersionId = input.audience === undefined
    ? existing?.audienceVersionId ?? null
    : input.audience === null
      ? null
      : (await defineAudience(ctx, { definition: input.audience, owner: 'services' })).version;
  const table = servicesLinkedServiceOverride;
  if (existing) {
    const [row] = await ctx.tx.update(table).set({ ...values, audienceVersionId, version: existing.version + 1 })
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, existing.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'services.linked_service.overridden',
      subject: { kind: linkedServiceKind, id: existing.id },
      changes: [{
        table,
        id: existing.id,
        fields: [
          { column: table.hidden, from: existing.hidden, to: values.hidden },
          { column: table.labels, from: JSON.stringify(existing.labels), to: JSON.stringify(values.labels) },
          { column: table.category, from: existing.category, to: values.category },
          { column: table.sortOrder, from: existing.sortOrder, to: values.sortOrder },
          { column: table.featured, from: existing.featured, to: values.featured },
          { column: table.audienceVersionId, from: existing.audienceVersionId, to: audienceVersionId },
        ],
      }],
    });
    return row!;
  }
  const [row] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, serviceKey: service.key, ...values, audienceVersionId }).returning();
  await recordAuditEvent(ctx, {
    action: 'services.linked_service.overridden',
    subject: { kind: linkedServiceKind, id: row!.id },
    changes: [{
      table,
      id: row!.id,
      fields: [
        { column: table.serviceKey, to: service.key },
        { column: table.hidden, to: values.hidden },
        { column: table.labels, to: JSON.stringify(values.labels) },
        { column: table.category, to: values.category },
        { column: table.sortOrder, to: values.sortOrder },
        { column: table.featured, to: values.featured },
        { column: table.audienceVersionId, to: audienceVersionId },
      ],
    }],
  });
  return row!;
}

/** Writes HR's overlay on one Linked Service. */
export const overrideLinkedService = defineCommand('services.overrideLinkedService', async (ctx, input: OverrideLinkedServiceInput): Promise<OverlayView> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  return overlayView(await writeOverride(ctx, input));
});

/** One registered Linked Service with the owner's defaults and HR's overlay. */
export interface LinkedServiceSettingView {
  readonly key: string;
  readonly owner: string;
  readonly fulfilment: Fulfilment;
  readonly labelKey: string;
  readonly summaryKey: string;
  readonly category: ServiceCategory;
  readonly route: string;
  readonly openers: readonly Opener[];
  readonly stages: readonly ServiceStage[];
  readonly replaces: string | null;
  readonly overlay: OverlayView | null;
  /** The overlay's Audience, described for the settings page. */
  readonly audience: AudienceDescription | null;
}

/** Every registered Linked Service with HR's overlay, in registration order. */
export const linkedServiceOverlays = defineQuery('services.linkedServiceOverlays', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly LinkedServiceSettingView[] }> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const overrides = await overridesOf(ctx);
  const items: LinkedServiceSettingView[] = [];
  for (const service of linkedServices()) {
    const row = overrides.get(service.key) ?? null;
    items.push({
      key: service.key,
      owner: service.owner,
      fulfilment: service.fulfilment,
      labelKey: service.labelKey,
      summaryKey: service.summaryKey,
      category: service.category,
      route: service.route,
      openers: service.openers,
      stages: service.stages,
      replaces: service.replaces ?? null,
      overlay: row ? overlayView(row) : null,
      audience: row?.audienceVersionId ? await describeAudience(ctx, { version: row.audienceVersionId }) : null,
    });
  }
  return { items };
});
