/**
 * Tables that exist only in a test file (a fixture aggregate to exercise a kernel mechanism),
 * created on this file's database from their Drizzle definitions with drizzle-kit, the same
 * generator that writes the committed migrations.
 */
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { sql } from 'drizzle-orm';
import { testDatabase } from './database';

const created = new Set<string>();

/** Creates the given tables (built with `tenantTable`) once on this test file's database. */
export async function createFixtureTables(tables: Record<string, unknown>): Promise<void> {
  const missing = Object.fromEntries(Object.entries(tables).filter(([name]) => !created.has(name)));
  if (Object.keys(missing).length === 0) return;
  const { db } = await testDatabase();
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(missing));
  for (const statement of statements.filter(item => !/^CREATE SCHEMA/i.test(item.trim()))) await db.execute(sql.raw(statement));
  for (const name of Object.keys(missing)) created.add(name);
}
