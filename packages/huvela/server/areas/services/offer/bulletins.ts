import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { audienceMatches, defineAudience, describeAudience } from '../../../kernel/audience';
import { accessContext } from '../../../kernel/access';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { deskByKey } from '../desk/desks';
import type { CatalogViewer } from './catalog';
import { LABEL_LOCALES, type LabelLocale, type ServiceLabels } from './domain/catalog';
import { notFound, noPermission, refuse } from './errors';
import { SERVICES_CONFIGURE, SERVICES_FOR_ME, servicesToday } from './kinds';
import { linkedService } from './registry';
import { BULLETIN_KINDS, BULLETIN_SURFACES, servicesBulletin, servicesDeskService } from './schema';

type BulletinRow = typeof servicesBulletin.$inferSelect;
export const bulletinKind = defineSubjectKind('services_bulletin');

export interface BulletinView {
  readonly surface: BulletinRow['surface'];
  readonly key?: string;
  readonly kind: BulletinRow['kind'];
  readonly texts: ServiceLabels;
}

export interface SaveBulletinInput {
  readonly surface: BulletinRow['surface'];
  readonly key?: string;
  readonly kind: BulletinRow['kind'];
  readonly from: LocalDate;
  readonly until: LocalDate;
  readonly texts: Readonly<Record<string, unknown>>;
  readonly audience: unknown;
}

export async function writeBulletin(ctx: CommandContext, input: SaveBulletinInput): Promise<BulletinRow> {
  const table = servicesBulletin;
  const org = ctx.organization.id;
  const key = input.key ?? '';
  if (!BULLETIN_SURFACES.includes(input.surface) || (input.surface === 'catalog') !== (key === '')) throw refuse('invalid_input', 'bulletin_surface', ['surface']);
  if (!BULLETIN_KINDS.includes(input.kind)) throw refuse('invalid_input', 'bulletin_kind', ['kind']);
  const from = LocalDate.parse(input.from);
  const until = LocalDate.parse(input.until);
  if (LocalDate.compare(from, until) > 0) throw refuse('invalid_input', 'bulletin_period', ['until']);
  const texts: ServiceLabels = {};
  for (const [locale, value] of Object.entries(input.texts)) {
    if (!(LABEL_LOCALES as readonly string[]).includes(locale) || typeof value !== 'string' || [...value.trim()].length > 200) throw refuse('invalid_input', 'bulletin_text', ['texts', locale]);
    if (value.trim()) texts[locale as LabelLocale] = value.trim();
  }
  if (Object.keys(texts).length === 0) throw refuse('invalid_input', 'bulletin_text', ['texts']);
  if (input.surface === 'desk' && !await deskByKey(ctx, key)) throw refuse('invalid_input', 'bulletin_surface', ['key']);
  if (input.surface === 'service' && !linkedService(key)) {
    const [service] = await ctx.tx.select({ id: servicesDeskService.id }).from(servicesDeskService)
      .where(and(eq(servicesDeskService.organizationId, org), eq(servicesDeskService.key, key)));
    if (!service) throw notFound('service');
  }
  // Serialize first creation as well as replacement for this Organization/surface.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtext(${org}), hashtext(${`services.bulletin:${input.surface}:${key}`}))`);
  const where = and(eq(table.organizationId, org), eq(table.surface, input.surface), eq(table.key, key));
  const [previous] = await ctx.tx.select().from(table).where(where);
  ctx.expectVersion(previous?.version ?? 0);
  const audience = await defineAudience(ctx, { owner: 'services', definition: input.audience });
  const changes = { kind: input.kind, from, until, texts, audienceVersionId: audience.version, version: (previous?.version ?? 0) + 1 };
  const [saved] = previous
    ? await ctx.tx.update(table).set(changes).where(where).returning()
    : await ctx.tx.insert(table).values({ organizationId: org, surface: input.surface, key, ...changes }).returning();
  await recordAuditEvent(ctx, { action: 'services.bulletin.saved', subject: { kind: bulletinKind, id: saved!.id }, changes: [{ table, id: saved!.id, fields: [table.surface, table.key, table.kind, table.from, table.until, table.texts, table.audienceVersionId, table.version] }] });
  return saved!;
}

/** One Bulletin per surface, with an inclusive local-date window and an Audience version. */
export const saveBulletin = defineCommand('services.saveBulletin', async (ctx, input: SaveBulletinInput) => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  return writeBulletin(ctx, input);
});

export async function addressedBulletins(ctx: OperationContext, viewer: Pick<CatalogViewer, 'personId' | 'stage' | 'on' | 'asked'>, applies: (row: BulletinRow) => boolean): Promise<BulletinView[]> {
  if (!viewer.personId || (viewer.stage !== 'worker' && viewer.stage !== 'former')) return [];
  const table = servicesBulletin;
  const rows = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), lte(table.from, viewer.on), gte(table.until, viewer.on))).orderBy(table.surface, table.key);
  const out: BulletinView[] = [];
  for (const row of rows) {
    if (!applies(row)) continue;
    const target = viewer.asked ? { relationshipId: viewer.asked } : { personId: viewer.personId };
    if (await audienceMatches(ctx, { version: row.audienceVersionId, on: viewer.on, ...target })) {
      out.push({ surface: row.surface, ...(row.key ? { key: row.key } : {}), kind: row.kind, texts: row.texts });
    }
  }
  return out;
}

export function catalogBulletins(ctx: OperationContext, viewer: CatalogViewer, keys: ReadonlySet<string>) {
  if (!ctx.can(SERVICES_FOR_ME)) return [];
  return addressedBulletins(ctx, viewer, row => row.surface === 'catalog' || (row.surface === 'service' && keys.has(row.key)));
}

/** The For me landing only shows general notices, never notices for a Desk or Service. */
export const myServiceBulletins = defineQuery('services.myServiceBulletins', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(SERVICES_FOR_ME)) return { items: [] };
  const { personId, stage } = await accessContext(ctx);
  return { items: await addressedBulletins(ctx, { personId, stage, on: servicesToday(ctx), asked: null }, row => row.surface === 'catalog') };
});

export const bulletinSettings = defineQuery('services.bulletinSettings', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const table = servicesBulletin;
  const rows = await ctx.tx.select().from(table).where(eq(table.organizationId, ctx.organization.id)).orderBy(table.surface, table.key);
  const items = await Promise.all(rows.map(async ({ audienceVersionId, ...row }) => ({ ...row, audience: await describeAudience(ctx, { version: audienceVersionId }) })));
  return { items };
});
