/**
 * The committed migrations and the kernel's per-subject locks on a PostgreSQL server ("CI only:
 * migrations on PGlite and on PostgreSQL"). PGlite runs one transaction at a time, so only a real
 * server shows that concurrent writers keep number allocation (`numbering`), Timeline writes
 * (`timeline`) and the evidence chain (`audit`) correct.
 *
 * Runs when `HUVELA_TEST_POSTGRES_URL` names a database the role may create others from (CI's
 * PostgreSQL job); skipped otherwise. Each run creates its own database and drops it at the end.
 */
import { sql } from 'drizzle-orm';
import { integer } from 'drizzle-orm/pg-core';
import { applyAppMigrations } from '@imans/app-kit/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyEvidenceChain } from '../../server/kernel/audit';
import { defineCommand } from '../../server/kernel/http';
import { type Id, deterministicId } from '../../server/kernel/ids';
import { defineNumberSeries, nextNumber } from '../../server/kernel/numbering';
import { defineDefaults, ensureDefaults, registerDefaults } from '../../server/kernel/seeding';
import { LocalDate } from '../../server/kernel/time';
import { defineTimeline, timelineTable } from '../../server/kernel/timeline';
import {
  type PostgresTestDatabase, type TestContext, committedMigrations, createFixtureTables, createTestContext, openPostgresTestDatabase,
  recordTestAuditEvent, testSubjectKind, useTestDatabase,
} from '../support';

const url = process.env.HUVELA_TEST_POSTGRES_URL?.trim() || null;
// CI's PostgreSQL job sets this, so a lost URL fails the job instead of skipping every test.
if (!url && process.env.HUVELA_REQUIRE_POSTGRES === '1') throw new Error('HUVELA_TEST_POSTGRES_URL is not set');
const database: Promise<PostgresTestDatabase> | null = url ? openPostgresTestDatabase(url) : null;
if (database) useTestDatabase(database);

const protocol = defineNumberSeries({ code: 'test.pg_protocol', scope: ['year'], format: '{year}/{seq:5}' });

const take = defineCommand('test.takePgNumber', async (ctx, input: { year: number }) => {
  await recordTestAuditEvent(ctx);
  return nextNumber(ctx, protocol, { year: input.year });
});

const pgWeeklyHours = timelineTable('test_pg_weekly_hours', { hours: integer('hours').notNull() });
const weeklyHours = defineTimeline({ name: 'test.pg_weekly_hours', table: pgWeeklyHours, subject: testSubjectKind });

const d = (text: string) => LocalDate.parse(text);
let subjects = 0;
const newSubject = (): Id => deterministicId('postgres-test', `subject-${(subjects += 1)}`);

let t: TestContext;

describe.runIf(database)('on PostgreSQL', () => {
  beforeAll(async () => {
    t = await createTestContext();
    await createFixtureTables({ pgWeeklyHours });
    await t.db.execute(sql`select "huvela"."make_timeline"('"huvela"."test_pg_weekly_hours"')`);
  }, 120_000);

  afterAll(async () => {
    await (await database!).close();
  });

  describe('the committed migrations', () => {
    it('apply on an empty database, in order, and a second run applies nothing', async () => {
      const { appliedMigrations, db } = await database!;
      expect(appliedMigrations).toEqual(committedMigrations().map(migration => migration.name));
      const again = await applyAppMigrations(db, { schemaName: 'huvela', migrations: committedMigrations() });
      expect(again.applied).toEqual([]);
    });
  });

  describe('number allocation', () => {
    it('never gives concurrent writers the same number, from the first number of a scope on', async () => {
      const numbers = await Promise.all(Array.from({ length: 40 }, () => take(t.ctx, { year: 2026 })));
      expect([...numbers].sort()).toEqual(Array.from({ length: 40 }, (_, i) => `2026/${String(i + 1).padStart(5, '0')}`));
    });

    it('keeps the series of two Organizations apart under concurrent writers', async () => {
      const other = await t.otherOrganization();
      const [mine, theirs] = await Promise.all([
        Promise.all(Array.from({ length: 10 }, () => take(t.ctx, { year: 2030 }))),
        Promise.all(Array.from({ length: 10 }, () => take(other.ctx, { year: 2030 }))),
      ]);
      const expected = Array.from({ length: 10 }, (_, i) => `2030/${String(i + 1).padStart(5, '0')}`);
      expect([...mine].sort()).toEqual(expected);
      expect([...theirs].sort()).toEqual(expected);
    });
  });

  it('seeds reference defaults once across concurrent PostgreSQL transactions', async () => {
    const other = await t.otherOrganization();
    let inserts = 0;
    const unregister = registerDefaults('fixture-postgres', defineDefaults([{
      key: 'one', version: 1,
      async insert(ctx) {
        inserts += 1;
        // Hold the winning transaction open while other connections try to seed.
        await ctx.tx.execute(sql`select pg_sleep(0.1)`);
      },
    }]));
    try {
      const applied = await Promise.all(Array.from({ length: 8 }, () => ensureDefaults(other.ctx)));
      expect(applied.flat()).toEqual([{ module: 'fixture-postgres', key: 'one', version: 1 }]);
      expect(inserts).toBe(1);
    }
    finally {
      unregister();
    }
  });

  describe('Timeline writes', () => {
    it('let concurrent writers of one subject create no overlap', async () => {
      const subjectId = newSubject();
      await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
      const months = ['2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'];
      const results = await Promise.allSettled([
        ...months.map((from, i) => weeklyHours.change(t.ctx, { subjectId, from: d(from), value: { hours: 30 + i } })),
        ...months.map((from, i) => weeklyHours.change(t.ctx, { subjectId, from: d(from), value: { hours: 20 + i } })),
      ]);
      expect(results.filter(result => result.status === 'rejected')).toEqual([]);
      const { rows } = await weeklyHours.history(t.ctx, { subjectId });
      expect(rows.map(row => [row.from, row.to])).toEqual([
        ['2026-01-01', '2026-02-01'],
        ...months.map((from, i) => [from, months[i + 1] ?? null]),
      ]);
    }, 60_000);

    it('let writers of different subjects run side by side', async () => {
      const ids = Array.from({ length: 12 }, () => newSubject());
      await Promise.all(ids.map(subjectId => weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } })));
      await Promise.all(ids.map(subjectId => weeklyHours.change(t.ctx, { subjectId, from: d('2026-06-01'), value: { hours: 36 } })));
      for (const subjectId of ids) {
        const { rows } = await weeklyHours.history(t.ctx, { subjectId });
        expect(rows.map(row => [row.from, row.to])).toEqual([['2026-01-01', '2026-06-01'], ['2026-06-01', null]]);
      }
    }, 60_000);
  });

  describe('the evidence chain', () => {
    it('stays unbroken after all those concurrent commands', async () => {
      expect(await verifyEvidenceChain(t.ctx, {})).toMatchObject({ valid: true });
    });
  });
});
