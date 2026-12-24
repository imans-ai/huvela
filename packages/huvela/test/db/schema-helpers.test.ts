import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { eq } from 'drizzle-orm';
import { getTableConfig, text } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  huvelaSchema, classified, dataClassesOf, durationColumn, enumColumn, idColumn, instantColumn, isTenantTable,
  localDateColumn, localTimeColumn, moneyColumns, rateColumn, subjectColumns, tenantTable, timeZoneColumn,
} from '../../server/db/schema/columns';
import { deterministicId } from '../../server/kernel/ids';
import { Duration, Money, Rate } from '../../server/kernel/quantities';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../server/kernel/time';

/**
 * The schema helpers of ADR 0013, checked on the SQL drizzle-kit generates from them and on a
 * real (in-memory) Postgres. The tables are fixtures that exist only in this file.
 */
const REQUEST_STATES = ['draft', 'submitted', 'approved'] as const;

const fixtureParent = tenantTable('fixture_parent', {
  label: text('label').notNull(),
});

const fixtureChild = tenantTable('fixture_child', {
  parentId: idColumn('parent_id').notNull(),
  state: enumColumn('state', REQUEST_STATES).notNull(),
  effectiveOn: localDateColumn('effective_on').notNull(),
  punchedAt: instantColumn('punched_at'),
  shownTime: localTimeColumn('shown_time'),
  zone: timeZoneColumn('zone'),
  nightHour: durationColumn('night_hour'),
  contributionRate: rateColumn('contribution_rate', { scale: 4 }),
  ...classified(moneyColumns('baseSalary', { scale: 2 }), 'compensation'),
  taxId: classified(text('tax_id'), 'personal_identity'),
  ...subjectColumns(),
}, (table, { reference }) => [reference(table.parentId, fixtureParent, { onDelete: 'cascade' })]);

const schema = { huvelaSchema, fixtureParent, fixtureChild };

async function migrationSql(): Promise<string[]> {
  return generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
}

describe('tenant tables', () => {
  it('always carry the id, the Organization, the unique pair and the creation instant', () => {
    const config = getTableConfig(fixtureParent);
    expect(config.schema).toBe('huvela');
    const columns = Object.fromEntries(config.columns.map(column => [column.name, column]));
    expect(columns.id?.primary).toBe(true);
    expect(columns.id?.getSQLType()).toBe('uuid');
    expect(columns.organization_id?.notNull).toBe(true);
    expect(columns.created_at?.getSQLType()).toBe('timestamp with time zone');
    expect(config.uniqueConstraints.map(constraint => constraint.columns.map(column => column.name))).toEqual([['organization_id', 'id']]);
    expect(isTenantTable(fixtureParent)).toBe(true);
  });

  it('generate time-ordered ids by default', () => {
    const id = getTableConfig(fixtureParent).columns.find(column => column.name === 'id')?.defaultFn?.();
    expect(String(id)[14]).toBe('7');
  });

  it('cannot be built without the Organization or the unique pair', () => {
    expect(() => tenantTable('fixture_bad', { organizationId: text('org') } as never)).toThrow(/organizationId/);
    expect(() => tenantTable('fixture_bad', { id: text('id') } as never)).toThrow(/"id"/);
    expect(() => tenantTable('fixture_bad', { tenant: text('organization_id') })).toThrow(/organization_id/);
    expect(() => tenantTable('Fixture-Bad', {})).toThrow(/snake_case/);
  });

  it('make every foreign key composite with the Organization', () => {
    const [foreignKey] = getTableConfig(fixtureChild).foreignKeys;
    const reference = foreignKey!.reference();
    expect(reference.columns.map(column => column.name)).toEqual(['organization_id', 'parent_id']);
    expect(reference.foreignColumns.map(column => column.name)).toEqual(['organization_id', 'id']);
    expect(foreignKey!.onDelete).toBe('cascade');
  });

  it('refuse a reference to a table without the Organization', () => {
    const plain = huvelaSchema.table('fixture_plain', { id: idColumn('id').primaryKey() });
    const referrer = tenantTable('fixture_referrer', { plainId: idColumn('plain_id') }, (table, { reference }) => [reference(table.plainId, plain as never)]);
    expect(() => getTableConfig(referrer)).toThrow(/without the Organization/);
    const selfish = tenantTable('fixture_selfish', {}, (table, { reference }) => [reference(table.organizationId, fixtureParent)]);
    expect(() => getTableConfig(selfish)).toThrow(/organization_id/);
  });

  it('remember the Data Classes of their classified columns', () => {
    expect(dataClassesOf(fixtureChild)).toEqual({
      base_salary_amount: ['compensation'],
      base_salary_currency: ['compensation'],
      tax_id: ['personal_identity'],
    });
    expect(dataClassesOf(fixtureParent)).toEqual({});
    expect(() => classified(text('x'), 'gossip' as never)).toThrow(/Data Class/);
  });
});

describe('the generated SQL', () => {
  it('has the check constraint of an enumeration, matching its list', async () => {
    const statements = (await migrationSql()).join('\n');
    expect(statements).toContain(`CONSTRAINT "fixture_child_state_check" CHECK ("state" in ('draft', 'submitted', 'approved'))`);
    expect(statements).not.toMatch(/CREATE TYPE/);
    expect(statements).toContain('"state" text NOT NULL');
  });

  it('has the composite unique pair, the composite foreign key and the typed columns', async () => {
    const statements = (await migrationSql()).join('\n');
    expect(statements).toContain(`CONSTRAINT "fixture_child_organization_id_id_unique" UNIQUE("organization_id","id")`);
    expect(statements).toMatch(/FOREIGN KEY \("organization_id","parent_id"\) REFERENCES "huvela"\."fixture_parent"\("organization_id","id"\) ON DELETE cascade/);
    for (const column of ['"effective_on" date', '"punched_at" timestamp with time zone', '"shown_time" time', '"night_hour" integer', '"contribution_rate" numeric(20, 4)', '"base_salary_amount" numeric(20, 2)', '"subject_kind" text NOT NULL', '"person_id" uuid']) {
      expect(statements).toContain(column);
    }
  });

  it('refuses an enumeration that is empty, repeated or not made of codes', () => {
    expect(() => enumColumn('state', [] as unknown as ['a'])).toThrow();
    expect(() => enumColumn('state', ['a', 'a'])).toThrow();
    expect(() => enumColumn('state', ['Draft'])).toThrow();
  });
});

describe('on Postgres', () => {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  const parentA = deterministicId('fixture', 'parent-a');
  const parentB = deterministicId('fixture', 'parent-b');

  beforeAll(async () => {
    for (const statement of await migrationSql()) await pg.exec(statement);
    await db.insert(fixtureParent).values([
      { id: parentA, organizationId: 'org-a', label: 'A' },
      { id: parentB, organizationId: 'org-b', label: 'B' },
    ]);
  });

  afterAll(() => pg.close());

  const child = (organizationId: string, parentId: typeof parentA, state: string = 'draft') => ({
    organizationId,
    parentId,
    state: state as 'draft',
    effectiveOn: LocalDate.parse('2024-02-29'),
    punchedAt: Instant.parse('2026-11-14T22:00:00-04:00'),
    shownTime: LocalTime.parse('22:00'),
    zone: TimeZone.parse('America/Manaus'),
    nightHour: Duration.of({ minutes: 52, seconds: 30 }),
    contributionRate: Rate.parse('0.075'),
    baseSalaryAmount: Money.parse('4321.5', 'BRL').toDecimalString(),
    baseSalaryCurrency: Money.parse('1', 'BRL').currency.code,
    subjectKind: 'legal_entity' as never,
    subjectId: parentA,
  });

  it('round-trips every kernel type exactly', async () => {
    const [inserted] = await db.insert(fixtureChild).values(child('org-a', parentA)).returning();
    const [row] = await db.select().from(fixtureChild).where(eq(fixtureChild.id, inserted!.id));
    expect(row!.effectiveOn).toBe('2024-02-29');
    expect(row!.punchedAt).toBe('2026-11-15T02:00:00.000Z');
    expect(row!.shownTime).toBe('22:00:00');
    expect(row!.zone).toBe('America/Manaus');
    expect(row!.nightHour!.toSeconds()).toBe(3150);
    expect(row!.contributionRate!.equals(Rate.parse('0.075'))).toBe(true);
    expect(Money.parse(row!.baseSalaryAmount!, row!.baseSalaryCurrency!).toDecimalString()).toBe('4321.50');
    expect(Instant.is(row!.createdAt)).toBe(true);
  });

  it('refuses a reference to another Organization\'s row', async () => {
    await expect(db.insert(fixtureChild).values(child('org-a', parentB))).rejects.toThrow();
  });

  it('refuses a code outside the enumeration', async () => {
    await expect(db.insert(fixtureChild).values(child('org-a', parentA, 'archived'))).rejects.toThrow();
  });

  it('refuses an amount or a rate that the column would round', async () => {
    await expect(db.insert(fixtureChild).values({ ...child('org-a', parentA), baseSalaryAmount: '10.005' })).rejects.toThrow(/round/);
    await expect(db.insert(fixtureChild).values({ ...child('org-a', parentA), contributionRate: Rate.parse('0.07501') })).rejects.toThrow(/round/);
  });
});
