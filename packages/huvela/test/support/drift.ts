/**
 * Schema drift: a table changed in code without a migration, or a migration written by hand that
 * differs from the code. This applies the committed SQL to an empty database and asks drizzle-kit
 * what it would still have to do to reach the schema declared in code. Nothing means they agree. It
 * also covers the SQL drizzle-kit's snapshots do not see.
 *
 * drizzle-kit's introspection may list the columns of a multi-column unique constraint, or of a
 * composite foreign key (every `reference()`), in another order than the code and then proposes to
 * drop and re-add it. A pair like that is not drift and is left out when the database already has
 * the same constraint: a unique over the same set of columns, or a foreign key with the same
 * columns, in the same order, to the same table, with the same actions.
 */
import { PGlite } from '@electric-sql/pglite';
import type { AppMigration } from '@imans/app-kit/server';
import { pushSchema } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import { committedMigrations } from './database';

const DROP = /^ALTER TABLE "huvela"\."(\w+)" DROP CONSTRAINT "(\w+)";\s*$/;
const ADD = /^ALTER TABLE "huvela"\."(\w+)" ADD CONSTRAINT "(\w+)" (.*);\s*$/;
const UNIQUE = /^UNIQUE(?: NULLS NOT DISTINCT)? ?\(([^)]*)\)$/;
const FOREIGN_KEY = /^FOREIGN KEY ?\(([^)]*)\) REFERENCES "?huvela"?\."?(\w+)"? ?\(([^)]*)\)(.*)$/i;
const EMPTY_TEXT_ARRAY = /^ALTER TABLE "huvela"\."(\w+)" ALTER COLUMN "(\w+)" SET DEFAULT '\{\}'::text\[\];\s*$/;

const columnList = (list: string) => list.split(',').map(column => column.trim().replace(/^"|"$/g, ''));
const columnSet = (list: string) => columnList(list).sort().join(',');

/** A constraint's definition in a form that compares equal for the same constraint. */
function canonical(definition: string): string | null {
  const unique = UNIQUE.exec(definition);
  if (unique) return `unique ${columnSet(unique[1]!)}`;
  const foreignKey = FOREIGN_KEY.exec(definition);
  if (!foreignKey) return null;
  const action = (kind: string) => new RegExp(`ON ${kind} (NO ACTION|RESTRICT|CASCADE|SET NULL|SET DEFAULT)`, 'i').exec(foreignKey[4]!)?.[1]?.toLowerCase() ?? 'no action';
  return `foreign key (${columnList(foreignKey[1]!).join(',')}) ${foreignKey[2]}(${columnList(foreignKey[3]!).join(',')}) delete ${action('DELETE')} update ${action('UPDATE')}`;
}

async function withoutReorderedConstraints(pg: PGlite, statements: string[]): Promise<string[]> {
  const ignored = new Set<number>();
  for (const [index, statement] of statements.entries()) {
    const drop = DROP.exec(statement);
    if (!drop) continue;
    const addIndex = statements.findIndex(other => ADD.exec(other)?.slice(1, 3).join('.') === `${drop[1]}.${drop[2]}`);
    if (addIndex === -1) continue;
    const { rows } = await pg.query<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1 and conrelid = $2::regclass`,
      [drop[2], `huvela.${drop[1]}`],
    );
    const existing = canonical(rows[0]?.def ?? '');
    if (existing !== null && existing === canonical(ADD.exec(statements[addIndex]!)![3]!)) {
      ignored.add(index).add(addIndex);
    }
  }
  return statements.filter((_statement, index) => !ignored.has(index));
}

async function withoutEquivalentArrayDefaults(pg: PGlite, statements: string[]): Promise<string[]> {
  const drift: string[] = [];
  for (const statement of statements) {
    const match = EMPTY_TEXT_ARRAY.exec(statement);
    if (match) {
      // drizzle-kit 0.31.11 misreads the empty array while splitting its elements.
      // Only discard the proposal if Postgres already has this exact typed default.
      const { rows } = await pg.query<{ def: string }>(`
        select pg_get_expr(d.adbin, d.adrelid) as def
        from pg_attrdef d
        join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
        where d.adrelid = $1::regclass and a.attname = $2
      `, [`huvela.${match[1]}`, match[2]]);
      if (rows[0]?.def === '\'{}\'::text[]') continue;
    }
    drift.push(statement);
  }
  return drift;
}

/** Compare an already migrated database without applying the proposed SQL. */
export async function schemaDriftAgainst(pg: PGlite, schema: Record<string, unknown>): Promise<string[]> {
  const { statementsToExecute } = await pushSchema(schema, drizzle(pg) as never, ['huvela'], ['!__migrations']);
  return withoutEquivalentArrayDefaults(pg, await withoutReorderedConstraints(pg, statementsToExecute));
}

/** The statements that would bring the migrated database to `schema`; empty when there is no drift. */
export async function schemaDrift(schema: Record<string, unknown>, migrations: readonly AppMigration[] = committedMigrations()): Promise<string[]> {
  const pg = new PGlite();
  try {
    for (const migration of migrations) {
      for (const statement of migration.sql.split('--> statement-breakpoint')) {
        if (statement.trim() !== '') await pg.exec(statement);
      }
    }
    // Awaited here, so the database is not closed while the check still queries it.
    return await schemaDriftAgainst(pg, schema);
  }
  finally {
    await pg.close();
  }
}
