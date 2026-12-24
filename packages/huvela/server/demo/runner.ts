/**
 * Loads the shared story into an empty Organization once, in development or an opted-in build.
 *
 * - Refuses when demo mode is off. Absent entirely from a default production bundle.
 * - Runs only when the Organization has no demo marker and no registered probe (the structure
 *   module's "has a Legal Entity") finds data; otherwise it changes nothing.
 * - Inserts the reference defaults first, then, in one transaction: marks the Organization as a
 *   demo Organization with the anchor date (today in São Paulo, kept inside dataset coverage) and
 *   runs every module's seed in dependency order. A seed writes what happened before the load
 *   with `at` (`./past.ts`), inside its own turn, so the order stays the same.
 */
import { sql } from 'drizzle-orm';
import { exemptFromAudit } from '../kernel/audit';
import { HuvelaError, loggable } from '../kernel/errors';
import { type Context, defineCommand, demoEnabled } from '../kernel/http';
import { demoMarker, ensureDefaults, existingData, markDemoOrganization } from '../kernel/seeding';
import { LocalDate, TimeZone, today } from '../kernel/time';
import type { DemoSeed } from '.';
import { orderSeeds } from './domain/order';
import { anchorWithin, bindStory } from './domain/story';
import { demoSeeds } from './seeds';
import { story } from './story';

/** Raised whenever the story's cast or structure would change for an Organization that already holds it. */
export const DEMO_STORY_VERSION = 1;

/** The zone whose "today" becomes the anchor: the group's head office. */
const ANCHOR_ZONE = TimeZone.parse('America/Sao_Paulo');

/**
 * The span the anchor is kept inside, so that every dated rule the story touches has a dataset
 * version. Bounded by the datasets the Country Packs ship; move it when they gain a year.
 */
const ANCHOR_COVERAGE = { from: LocalDate.parse('2026-01-01'), to: LocalDate.parse('2027-12-31') };

export interface DemoSeedEntry {
  readonly module: string;
  readonly demo: DemoSeed | null;
}

/** The story was loaded, with the anchor date and the modules whose seeds ran, in order. */
export interface DemoLoaded { readonly status: 'loaded'; readonly anchor: LocalDate; readonly modules: readonly string[] }
/** The Organization already holds the story. */
export interface DemoAlreadyLoaded { readonly status: 'already_demo'; readonly anchor: LocalDate }
/** The Organization holds data of its own (the probes that said so); nothing was loaded. */
export interface DemoRefused { readonly status: 'holds_data'; readonly probes: readonly string[] }

export type DemoLoadResult = DemoLoaded | DemoAlreadyLoaded | DemoRefused;

const load = defineCommand('demo.load', async (ctx, input: { seeds: readonly (DemoSeedEntry & { demo: DemoSeed })[] }): Promise<DemoLoadResult> => {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`huvela.seeding.demo:${ctx.organization.id}`}, 0))`);
  const marker = await demoMarker(ctx, {});
  const probes = marker ? [] : await existingData(ctx, {});
  if (marker || probes.length > 0) {
    // Nothing changes; marking the Organization below records the audit event when the story loads.
    exemptFromAudit(ctx, { reason: 'demo story not loaded' });
    return marker ? { status: 'already_demo', anchor: marker.anchor } : { status: 'holds_data', probes };
  }

  const anchor = anchorWithin(today(ctx.clock, ANCHOR_ZONE), ANCHOR_COVERAGE);
  await markDemoOrganization(ctx, { anchor, groupName: story.group.name, storyVersion: DEMO_STORY_VERSION });
  const bound = bindStory(story, { organizationId: ctx.organization.id, anchor });
  for (const entry of input.seeds) await entry.demo.seed(ctx, bound);
  return { status: 'loaded', anchor, modules: input.seeds.map(entry => entry.module) };
});

/**
 * Loads the demo story into the context's Organization if it is empty, and says what happened.
 * `seeds` defaults to every module's seed (`./seeds.ts`); tests pass their own.
 */
export async function loadDemo(ctx: Context, options: { readonly seeds?: readonly DemoSeedEntry[] } = {}): Promise<DemoLoadResult> {
  if (!demoEnabled()) throw new HuvelaError('unsupported', { message: 'The demo story requires an enabled demo installation' });
  const entries: readonly DemoSeedEntry[] = options.seeds ?? demoSeeds;
  const present = entries.filter((entry): entry is DemoSeedEntry & { demo: DemoSeed } => entry.demo !== null);
  // A dependency on a listed module whose seed is `null` has nothing to wait for. A name that is not
  // listed at all is an error (`orderSeeds`), so a typo is caught.
  const seeded = new Set(present.map(entry => entry.module));
  const listed = new Set(entries.map(entry => entry.module));
  const seeds = orderSeeds(present.map(entry => ({
    ...entry,
    dependsOn: entry.demo.dependsOn.filter(module => seeded.has(module) || !listed.has(module)),
  })));
  await ensureDefaults(ctx);
  return load(ctx, { seeds });
}

const attempts = new Map<string, Promise<DemoLoadResult | null>>();

/**
 * `loadDemo` at most once per Organization in this process, for the development middleware: every
 * concurrent request of the first page load waits for the same attempt. A failure is logged and
 * not retried until the server restarts, so a broken seed does not run on every request.
 */
export function ensureDemoLoaded(ctx: Context): Promise<DemoLoadResult | null> {
  const organizationId = ctx.organization.id;
  let attempt = attempts.get(organizationId);
  if (!attempt) {
    attempt = loadDemo(ctx).catch((error: unknown) => {
      console.error(`[huvela] The demo story could not be loaded into Organization ${organizationId}`, loggable(error));
      return null;
    });
    attempts.set(organizationId, attempt);
  }
  return attempt;
}
