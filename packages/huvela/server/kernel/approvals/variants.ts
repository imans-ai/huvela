/**
 * Approval Routes as immutable versions (ADR 0007): the default route of each Request Type in code,
 * stored as variant `default` the first time a case uses it (and again whenever the code changes
 * it), and the Organization's Route Variants, published under Settings as numbered versions.
 *
 * - `routeFor(ctx, type, facts)`: the version a new case starts with: the first variant, in priority
 *   order, whose latest version is not retired and whose conditions hold; else the default.
 * - `publishRouteVariant`: a new version of a variant (a new variant when no key is given), checked
 *   against the Request Type's facts and the stages Country Packs require. Send the variant's
 *   current number (0 for a new one) as the expected version.
 * - `listRoutes`: every Request Type with its default route and its variants' versions.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, randomId } from '../ids';
import { isDemoOrganization } from '../seeding';
import type { Instant } from '../time';
import { type Condition, type FactType, type Facts, type RouteDefinition, checkRoute, matches } from './domain/routes';
import { actorUserId, refuse } from './engine';
import { approvalRouteVersionKind } from './kinds';
import { type RequestType, requestType, requestTypes, requiredStagesOf } from './ports';
import { approvalRouteVersion } from './schema';

type VersionRow = typeof approvalRouteVersion.$inferSelect;

const DEFAULT_VARIANT = 'default';

function hashOf(definition: RouteDefinition): string {
  return createHash('sha256').update(JSON.stringify(definition)).digest('hex');
}

async function versionsOf(ctx: OperationContext, typeKey: string): Promise<VersionRow[]> {
  return ctx.tx.select().from(approvalRouteVersion)
    .where(and(eq(approvalRouteVersion.organizationId, ctx.organization.id), eq(approvalRouteVersion.requestType, typeKey)))
    .orderBy(asc(approvalRouteVersion.variant), desc(approvalRouteVersion.number));
}

/** The latest version of each variant (the default included), in priority order. */
function latestByVariant(rows: readonly VersionRow[]): VersionRow[] {
  const latest = new Map<string, VersionRow>();
  for (const row of rows) {
    const held = latest.get(row.variant);
    if (!held || held.number < row.number) latest.set(row.variant, row);
  }
  return [...latest.values()].sort((a, b) => a.priority - b.priority || (a.variant < b.variant ? -1 : 1));
}

/** The stored default route of a Request Type as the code has it now, inserted when missing or changed. */
async function defaultVersion(ctx: OperationContext, type: RequestType, rows: readonly VersionRow[]): Promise<VersionRow> {
  const hash = hashOf(type.defaultRoute);
  const defaults = rows.filter(row => row.variant === DEFAULT_VARIANT);
  const current = defaults.find(row => row.definitionHash === hash);
  if (current) return current;
  const [inserted] = await ctx.tx.insert(approvalRouteVersion).values({
    organizationId: ctx.organization.id,
    requestType: type.key,
    variant: DEFAULT_VARIANT,
    number: Math.max(0, ...defaults.map(row => row.number)) + 1,
    name: null,
    priority: 1_000_000,
    conditions: [],
    definition: type.defaultRoute,
    definitionHash: hash,
    publishedBy: null,
  }).returning();
  return inserted!;
}

/** The route version a new case of `type` with these facts starts with. */
export async function routeFor(ctx: OperationContext, type: RequestType, facts: Facts): Promise<VersionRow> {
  const rows = await versionsOf(ctx, type.key);
  const variant = latestByVariant(rows.filter(row => row.variant !== DEFAULT_VARIANT))
    .find(row => !row.retired && matches(row.conditions, facts));
  return variant ?? defaultVersion(ctx, type, rows);
}

export interface RouteVersionView {
  readonly id: Id;
  readonly number: number;
  readonly name: string | null;
  readonly priority: number;
  readonly conditions: readonly Condition[];
  readonly definition: RouteDefinition;
  readonly retired: boolean;
  readonly note: string | null;
  readonly publishedBy: string | null;
  readonly publishedAt: Instant;
}

export interface RouteVariantView {
  readonly variant: string;
  /** The latest version's number: what a new version sends as the expected version. */
  readonly version: number;
  readonly versions: readonly RouteVersionView[];
}

export interface RequestTypeRoutesView {
  readonly key: string;
  readonly labelKey: string;
  readonly batch: boolean;
  readonly facts: Readonly<Record<string, FactType>>;
  readonly defaultRoute: RouteDefinition;
  readonly requiredStages: readonly { pack: string; key: string }[];
  readonly variants: readonly RouteVariantView[];
}

const versionView = (row: VersionRow): RouteVersionView => ({
  id: row.id,
  number: row.number,
  name: row.name,
  priority: row.priority,
  conditions: row.conditions,
  definition: row.definition,
  retired: row.retired,
  note: row.note,
  publishedBy: row.publishedBy,
  publishedAt: row.createdAt,
});

/** The Request Types this Organization may open cases of (demo-only types only on a demo Organization). */
export async function availableTypes(ctx: OperationContext): Promise<RequestType[]> {
  const demo = await isDemoOrganization(ctx);
  return requestTypes().filter(type => demo || !type.demoOnly);
}

/** Every Request Type with its default route and its Organization variants, newest version first. */
export const listRoutes = defineQuery('approvals.routes', async (ctx, _input: Record<string, never>): Promise<RequestTypeRoutesView[]> => {
  const views: RequestTypeRoutesView[] = [];
  for (const type of await availableTypes(ctx)) {
    const rows = (await versionsOf(ctx, type.key)).filter(row => row.variant !== DEFAULT_VARIANT);
    const variants = new Map<string, VersionRow[]>();
    for (const row of rows) variants.set(row.variant, [...(variants.get(row.variant) ?? []), row]);
    views.push({
      key: type.key,
      labelKey: type.labelKey,
      batch: type.batch === true,
      facts: type.facts,
      defaultRoute: type.defaultRoute,
      requiredStages: requiredStagesOf(type.key).map(item => ({ pack: item.pack, key: item.stage.key })),
      variants: [...variants.entries()].map(([variant, list]) => ({
        variant,
        version: Math.max(...list.map(row => row.number)),
        versions: list.sort((a, b) => b.number - a.number).map(versionView),
      })).sort((a, b) => (a.versions[0]!.priority - b.versions[0]!.priority) || (a.variant < b.variant ? -1 : 1)),
    });
  }
  return views;
});

export interface PublishRouteInput {
  readonly requestType: string;
  /** The variant to add a version to; absent for a new variant. */
  readonly variant?: string | null;
  readonly name: string;
  /** Lower first when several variants match. Default 100. */
  readonly priority?: number;
  readonly conditions?: readonly Condition[];
  readonly definition: RouteDefinition;
  /** A retired variant no longer matches new cases; cases already open keep it. */
  readonly retired?: boolean;
  readonly note?: string | null;
  /** A deterministic variant key, for demo data. */
  readonly key?: string;
}

const VARIANT_KEY = /^[a-z][a-z0-9_-]{0,62}$/;

/** Publishes a new immutable version of a Route Variant (send the variant's current number, 0 for a new one). */
export const publishRouteVariant = defineCommand('approvals.publishRoute', async (ctx, input: PublishRouteInput): Promise<RouteVersionView> => {
  const type = requestType(input.requestType);
  if (!type || !(await availableTypes(ctx)).includes(type)) throw refuse('invalid_input', 'unknown_request_type', 'requestType');
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'name_required', 'name');
  const conditions = input.conditions ?? [];
  const problems = checkRoute({ ...input.definition }, { facts: type.facts, requiredStages: requiredStagesOf(type.key) });
  const conditionProblems = checkRoute({ stages: [{ key: 'variant', approvers: [{ kind: 'unit_head' }], quorum: { kind: 'any' }, conditions }], fallback: { kind: 'unit_head' } }, { facts: type.facts, requiredStages: [] });
  const first = problems[0] ?? conditionProblems[0];
  if (first) throw refuse('invalid_input', `route.${first.rule}`, problems[0] ? `definition.${first.path.join('.')}` : 'conditions');
  const variant = input.variant ?? input.key ?? `variant-${randomId().slice(0, 8)}`;
  if (!VARIANT_KEY.test(variant) || variant === DEFAULT_VARIANT) throw refuse('invalid_input', 'variant_key', 'variant');
  const existing = (await versionsOf(ctx, type.key)).filter(row => row.variant === variant);
  const current = Math.max(0, ...existing.map(row => row.number));
  ctx.expectVersion(current);
  if (input.variant && existing.length === 0) throw refuse('invalid_input', 'unknown_variant', 'variant');
  const [row] = await ctx.tx.insert(approvalRouteVersion).values({
    organizationId: ctx.organization.id,
    requestType: type.key,
    variant,
    number: current + 1,
    name,
    priority: input.priority ?? 100,
    conditions,
    definition: input.definition,
    definitionHash: hashOf(input.definition),
    retired: input.retired ?? false,
    note: input.note?.trim() || null,
    publishedBy: actorUserId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_route_version.published',
    subject: { kind: approvalRouteVersionKind, id: row!.id },
    changes: [{ table: approvalRouteVersion, id: row!.id, fields: [approvalRouteVersion.definition, approvalRouteVersion.conditions, approvalRouteVersion.retired] }],
  });
  return versionView(row!);
});
