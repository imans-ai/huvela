/**
 * The Agenda Source registry (ADR 0033): areas, and the kernel over a pack's statutory calendar,
 * register their sources at boot from composition files; the read asks the sources that answer a
 * family and drops the families a non-authoritative source lost to an authoritative one.
 */
import { sql } from 'drizzle-orm';
import type { OperationContext } from '../http';
import { type Answering, answering } from './domain/agenda';
import { AGENDA_FAMILIES, type AgendaSourceDefinition } from './ports';

const SOURCE_CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/** A registered source, frozen. */
export type AgendaSource = Readonly<AgendaSourceDefinition> & { readonly registered: true };

const sources = new Map<string, AgendaSource>();
let cached: Answering | null = null;

/**
 * Registers an Agenda Source from the owning module's composition file. Refuses a malformed code
 * or family, and a family already answered by a source of the same standing (one source per
 * family; an authoritative source replaces a non-authoritative one). Registering the same code
 * again replaces it (the composition root may run more than once). Returns the unregistration, for
 * tests.
 */
export function registerAgendaSource(definition: AgendaSourceDefinition): () => void {
  if (!SOURCE_CODE.test(definition.code)) throw new TypeError(`An agenda source is named <module>.<snake_case>, not "${definition.code}"`);
  if (definition.families.length === 0) throw new TypeError(`Agenda source ${definition.code} answers no family`);
  for (const family of definition.families) {
    if (!(AGENDA_FAMILIES as readonly string[]).includes(family) || family === 'organization') {
      throw new TypeError(`Agenda source ${definition.code}: "${family}" is not an Agenda Family a source answers`);
    }
  }
  const source = Object.freeze({ ...definition, families: Object.freeze([...definition.families]), registered: true as const });
  const others = [...sources.values()].filter(other => other.code !== source.code);
  answering([...others, source].map(claimOf));
  sources.set(source.code, source);
  cached = null;
  return () => {
    if (sources.get(source.code) === source) {
      sources.delete(source.code);
      cached = null;
    }
  };
}

const claimOf = (source: AgendaSource) => ({ code: source.code, families: source.families, authoritative: source.authoritative });

/** Which source answers each family now. */
export function answeringNow(): Answering {
  cached ??= answering([...sources.values()].map(claimOf));
  return cached;
}

/** Every registered source, by code. */
export function registeredSources(): AgendaSource[] {
  return [...sources.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** The source of a code. */
export function sourceOf(code: string): AgendaSource | undefined {
  return sources.get(code);
}

/** The families a source answers now (those it did not lose to an authoritative source). */
export function familiesAnswered(source: AgendaSource): readonly string[] {
  const now = answeringNow();
  return source.families.filter(family => now.byFamily.get(family) === source.code);
}

let savepoints = 0;

/**
 * Asks one source inside a savepoint of the read's transaction. A source that fails in the database
 * would otherwise abort the transaction and every read after it; here the savepoint is rolled back
 * and the failure is thrown for the caller to report. The source sees the same context: its queries
 * run in the savepoint because they run in the transaction.
 */
export async function askSource<T>(ctx: OperationContext, ask: () => Promise<T>): Promise<T> {
  savepoints += 1;
  const name = sql.raw(`agenda_source_${savepoints}`);
  await ctx.tx.execute(sql`SAVEPOINT ${name}`);
  try {
    const value = await ask();
    await ctx.tx.execute(sql`RELEASE SAVEPOINT ${name}`);
    return value;
  }
  catch (error) {
    await ctx.tx.execute(sql`ROLLBACK TO SAVEPOINT ${name}`);
    throw error;
  }
}
