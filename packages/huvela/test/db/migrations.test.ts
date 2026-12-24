/**
 * The committed migrations: they apply on an empty in-memory database, and they agree with the
 * schema declared in code (the drift check).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { huvelaSchema, idColumn, tenantTable } from '../../server/db/schema/columns';
import * as schema from '../../server/db/schema';
import { committedMigrations, migrationOf, openTestDatabase, schemaDrift, schemaDriftAgainst } from '../support';

const META_DIR = fileURLToPath(new URL('../../drizzle/meta/', import.meta.url));

describe('the committed migrations', () => {
  let database: Awaited<ReturnType<typeof openTestDatabase>>;
  beforeAll(async () => {
    database = await openTestDatabase();
  });
  afterAll(async () => {
    await database?.pg.close();
  });

  it('are numbered, and apply on an empty database', () => {
    const migrations = committedMigrations();
    expect(migrations.map(migration => migration.name)).toContain('0001_initial_schema');
    expect(database.appliedMigrations).toEqual(migrations.map(migration => migration.name));
  });

  it('agree with the schema declared in code', async () => {
    expect(await schemaDriftAgainst(database.pg, schema)).toEqual([]);
  // Drizzle introspects each table separately; the full schema takes several minutes in PGlite.
  }, 600_000);
});

describe('the snapshot baseline of drizzle-kit', () => {
  const journal = JSON.parse(readFileSync(join(META_DIR, '_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
  const last = journal.entries.at(-1);

  it('lists committed migrations under their own numbers, and keeps the snapshot of the last', () => {
    const committed = committedMigrations().map(migration => migration.name);
    for (const entry of journal.entries) {
      expect(committed).toContain(entry.tag);
      expect(entry.tag.startsWith(`${String(entry.idx).padStart(4, '0')}_`), entry.tag).toBe(true);
    }
    expect(last).toBeDefined();
    expect(readdirSync(META_DIR).filter(file => file.endsWith('_snapshot.json'))).toEqual([`${last!.tag.slice(0, 4)}_snapshot.json`]);
  });

  // A migration written by hand after the baseline leaves the snapshot behind it until the baseline
  // is refreshed (`scripts/db-baseline.mjs`), and this check waits.
  // A hand-written migration may carry a number below the journal's last (one reserved earlier), so
  // the check waits while any committed migration is missing from the journal.
  const listed = new Set(journal.entries.map(entry => entry.tag));
  const current = committedMigrations().every(migration => listed.has(migration.name));
  it.runIf(current)('agrees with the schema declared in code, so `pnpm db:generate` starts from it', async () => {
    const snapshot = JSON.parse(readFileSync(join(META_DIR, `${last!.tag.slice(0, 4)}_snapshot.json`), 'utf8'));
    const statements = await generateMigration(snapshot, generateDrizzleJson(schema, snapshot.id, ['huvela'], 'snake_case'));
    expect(statements).toEqual([]);
  }, 60_000);
});

describe('the drift check', () => {
  // Exercise the real introspector with only the migrations relevant to each regression.
  const numbering = migrationOf(['idempotency_key', 'number_series']);
  const withOutbox = migrationOf(['idempotency_key', 'number_series', 'outbox_event', 'outbox_delivery']);

  it('fails when a table in code has no migration', async () => {
    const unmigrated = tenantTable('drift_unmigrated', { label: text('label') });
    const drift = await schemaDrift({ huvelaSchema, idempotencyKey: schema.idempotencyKey, numberSeries: schema.numberSeries, unmigrated }, numbering);
    expect(drift.join('\n')).toMatch(/CREATE TABLE "huvela"\."drift_unmigrated"/);
  });

  it('fails when a table in code differs from its migration', async () => {
    const changed = tenantTable('number_series', {
      series: text('series').notNull(),
      scope: text('scope').notNull(),
      lastValue: integer('last_value').notNull(),
      step: integer('step'),
    });
    const drift = await schemaDrift({ huvelaSchema, idempotencyKey: schema.idempotencyKey, numberSeries: changed }, numbering);
    expect(drift.join('\n')).toMatch(/ADD COLUMN "step"/);
  });

  it('fails when a reference differs from its migration', async () => {
    const changed = tenantTable('outbox_delivery', {
      eventId: idColumn('event_id').notNull(),
      subscriber: text('subscriber').notNull(),
      status: text('status').notNull(),
      attempts: integer('attempts').notNull(),
    }, (table, { reference }) => [reference(table.eventId, schema.outboxEvent, { onDelete: 'cascade' })]);
    const drift = await schemaDrift({ huvelaSchema, idempotencyKey: schema.idempotencyKey, numberSeries: schema.numberSeries, outboxEvent: schema.outboxEvent, outboxDelivery: changed }, withOutbox);
    expect(drift.join('\n')).toMatch(/ADD CONSTRAINT "outbox_delivery_event_id_fk" FOREIGN KEY .* ON DELETE cascade/);
  });

  it('recognizes an empty array default without hiding a changed default', async () => {
    const arrayDefaults = huvelaSchema.table('drift_array_defaults', {
      unchanged: text('unchanged').array().default(sql`'{}'::text[]`),
      changed: text('changed').array().default(sql`'{}'::text[]`),
    });
    const drift = await schemaDrift({ huvelaSchema, arrayDefaults }, [{
      name: '0001_array_defaults',
      sql: `CREATE SCHEMA huvela;
        CREATE TABLE huvela.drift_array_defaults (
          unchanged text[] DEFAULT '{}'::text[], changed text[] DEFAULT '{old}'::text[]
        );`,
    }]);
    expect(drift).toEqual([
      'ALTER TABLE "huvela"."drift_array_defaults" ALTER COLUMN "changed" SET DEFAULT \'{}\'::text[];',
    ]);
  });
});
