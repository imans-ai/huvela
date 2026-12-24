/**
 * The in-memory database of a test file: PGlite (Postgres compiled to wasm) with every committed
 * migration applied the way a Host applies them (`applyAppMigrations`, the App Kit's own runner).
 *
 * One database per test file: Vitest gives each file its own module registry, so the promise
 * below is created once per file and shared by every test context the file builds. Contexts
 * stay apart because each has its own Organization.
 *
 * A file that must run on a PostgreSQL server (CI's PostgreSQL job, `test/db/postgres.test.ts`)
 * opens a new database there with `openPostgresTestDatabase` and hands it to `useTestDatabase`
 * before it builds a context.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { AppDatabase } from '@imans/app-kit';
import { type AppMigration, applyAppMigrations } from '@imans/app-kit/server';
import { drizzle } from 'drizzle-orm/pglite';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle/', import.meta.url));

/** Every committed migration (`drizzle/NNNN_*.sql`), in the order a Host applies them. */
export function committedMigrations(): AppMigration[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter(file => /^\d{4}_.+\.sql$/.test(file))
    .sort()
    .map(file => ({ name: file.replace(/\.sql$/, ''), sql: readFileSync(`${MIGRATIONS_DIR}${file}`, 'utf8') }));
}

/**
 * The part of the committed migrations that creates `tables`, with their keys and indexes: a drift
 * check over a few tables is quick, where the whole schema takes minutes to introspect.
 */
export function migrationOf(tables: readonly string[]): AppMigration[] {
  const known = tables.join('|');
  const creates = new RegExp(`(?:CREATE TABLE|ALTER TABLE ONLY| ON) huvela\\.(?:${known})(?![a-z0-9_])`);
  const refersElsewhere = new RegExp(`REFERENCES huvela\\.(?!(?:${known})\\()`);
  return committedMigrations().map(({ name, sql }) => ({
    name,
    sql: ['CREATE SCHEMA IF NOT EXISTS huvela;', ...sql.split('--> statement-breakpoint')
      .filter(statement => creates.test(statement) && !refersElsewhere.test(statement) && !/CREATE TRIGGER/.test(statement))].join('\n--> statement-breakpoint\n'),
  }));
}

/** The database the test contexts of a file share. */
export interface TestDatabase {
  readonly driver: 'pglite' | 'node-postgres';
  readonly db: AppDatabase;
  readonly appliedMigrations: readonly string[];
}

export interface PgliteTestDatabase extends TestDatabase {
  readonly driver: 'pglite';
  readonly pg: PGlite;
}

export interface PostgresTestDatabase extends TestDatabase {
  readonly driver: 'node-postgres';
  /** Ends the connections and drops the database. */
  close(): Promise<void>;
}

/** A new, empty in-memory database with the committed migrations applied. */
export async function openTestDatabase(): Promise<PgliteTestDatabase> {
  const pg = new PGlite();
  const db = drizzle(pg) as unknown as AppDatabase;
  const { applied } = await applyAppMigrations(db, { schemaName: 'huvela', migrations: committedMigrations() });
  return { driver: 'pglite', pg, db, appliedMigrations: applied };
}

/**
 * A new, empty database on the PostgreSQL server at `url` (which names a database the role may
 * create others from), with the committed migrations applied through a pool, as the Host's
 * node-postgres driver applies them.
 */
export async function openPostgresTestDatabase(url: string): Promise<PostgresTestDatabase> {
  const [{ default: pg }, { drizzle: drizzleNodePostgres }] = await Promise.all([import('pg'), import('drizzle-orm/node-postgres')]);
  const name = `huvela_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`create database "${name}"`);
  await admin.end();
  const target = new URL(url);
  target.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: target.toString(), max: 10 });
  const db = drizzleNodePostgres(pool) as unknown as AppDatabase;
  const { applied } = await applyAppMigrations(db, { schemaName: 'huvela', migrations: committedMigrations() });
  return {
    driver: 'node-postgres',
    db,
    appliedMigrations: applied,
    async close() {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: url });
      await cleanup.connect();
      await cleanup.query(`drop database if exists "${name}"`);
      await cleanup.end();
    },
  };
}

let shared: Promise<TestDatabase> | undefined;

/** This test file's database, opened on first use. */
export function testDatabase(): Promise<TestDatabase> {
  shared ??= openTestDatabase();
  return shared;
}

/** Makes `database` this test file's database; call it before the file builds a context. */
export function useTestDatabase(database: Promise<TestDatabase>): void {
  if (shared) throw new TypeError('This test file already opened its database');
  shared = database;
}
