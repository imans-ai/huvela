/**
 * Reference defaults: data production needs too (default Access Profiles, Approval Routes, Catalog
 * items), declared by each module in its `defaults.ts` and inserted into every Organization by
 * `ensureDefaults`.
 *
 * - Each item has a key and a version. A version is inserted once per Organization and recorded
 *   in the ledger; running again inserts nothing.
 * - A new version of an item is inserted beside what is there (`previousVersion` tells the module
 *   which version it follows). The runner never updates or deletes, so a row the customer edited
 *   is left alone.
 * - Items run in the composition root's boot order, inside one transaction.
 */
import { eq, sql } from 'drizzle-orm';
import { exemptFromAudit } from '../audit';
import { type CommandContext, type Context, defineCommand } from '../http';
import { seedingDefaultsLedger } from './schema';

/** One reference default of a module. */
export interface DefaultItem {
  /** Stable within the module, never reused for something else. */
  readonly key: string;
  /** A whole number from 1; raise it when the item changes. */
  readonly version: number;
  /**
   * Inserts the item through the module's own entry point, inside the runner's transaction. Insert
   * only: never update or delete a row, because the customer may have edited it.
   */
  insert(ctx: CommandContext, input: { readonly previousVersion: number | null }): Promise<void>;
}

/** What a module's `defaults.ts` exports (or `null` when it has none). */
export interface ModuleDefaults {
  readonly items: readonly DefaultItem[];
}

/** Declares a module's reference defaults, checking keys and versions. */
export function defineDefaults(items: readonly DefaultItem[]): ModuleDefaults {
  const keys = new Set<string>();
  for (const item of items) {
    if (!item.key) throw new TypeError('A reference default needs a key');
    if (keys.has(item.key)) throw new TypeError(`Two reference defaults share the key "${item.key}"`);
    if (!Number.isSafeInteger(item.version) || item.version < 1) throw new TypeError(`The version of reference default "${item.key}" is a whole number from 1`);
    keys.add(item.key);
  }
  return Object.freeze({ items: Object.freeze([...items]) });
}

const registry = new Map<string, ModuleDefaults>();
let generation = 0;
/** Organizations whose defaults are known to be current in this process, at a registry generation. */
const current = new Map<string, number>();

/**
 * Registers a module's defaults, in boot order. Called once per module when the server boots (a
 * plugin reads them from the composition root). Returns the unregistration, for tests.
 */
export function registerDefaults(module: string, defaults: ModuleDefaults | null): () => void {
  generation += 1;
  if (defaults === null || defaults.items.length === 0) {
    registry.delete(module);
    return () => {};
  }
  registry.set(module, defaults);
  return () => {
    if (registry.get(module) === defaults) {
      registry.delete(module);
      generation += 1;
    }
  };
}

export interface AppliedDefault {
  readonly module: string;
  readonly key: string;
  readonly version: number;
}

const applyDefaults = defineCommand('seeding.ensureDefaults', async (ctx, _input: Record<string, never>): Promise<AppliedDefault[]> => {
  // Bookkeeping: each default is inserted by its module's own command, which records its own audit event.
  exemptFromAudit(ctx, { reason: 'reference defaults' });
  const organizationId = ctx.organization.id;
  // Wait before reading the ledger, so a second process sees the first process's committed defaults.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`huvela.seeding.defaults:${organizationId}`}, 0))`);
  const rows = await ctx.tx.select({ module: seedingDefaultsLedger.module, key: seedingDefaultsLedger.key, version: seedingDefaultsLedger.version })
    .from(seedingDefaultsLedger)
    .where(eq(seedingDefaultsLedger.organizationId, organizationId));
  const latest = new Map<string, number>();
  for (const row of rows) {
    const id = `${row.module}\u0000${row.key}`;
    latest.set(id, Math.max(latest.get(id) ?? 0, row.version));
  }

  const applied: AppliedDefault[] = [];
  for (const [module, defaults] of registry) {
    for (const item of defaults.items) {
      const previousVersion = latest.get(`${module}\u0000${item.key}`) ?? null;
      if (previousVersion !== null && previousVersion >= item.version) continue;
      await item.insert(ctx, { previousVersion });
      await ctx.tx.insert(seedingDefaultsLedger).values({ organizationId, module, key: item.key, version: item.version });
      applied.push({ module, key: item.key, version: item.version });
    }
  }
  return applied;
});

/**
 * Inserts every registered reference default this Organization does not have yet, each version
 * once, and returns what it inserted. Cheap to call on every request: once an Organization is
 * current in this process, later calls return at once until the registered defaults change.
 */
export async function ensureDefaults(ctx: Context): Promise<readonly AppliedDefault[]> {
  const organizationId = ctx.organization.id;
  const seenAt = generation;
  if (current.get(organizationId) === seenAt) return [];
  const applied = await applyDefaults(ctx, {});
  current.set(organizationId, seenAt);
  return applied;
}
