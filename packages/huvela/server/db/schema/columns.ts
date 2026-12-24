/**
 * The schema helpers every Huvela table is written with (ADR 0013). A module's `schema.ts`
 * imports this file and nothing else from `server/db`.
 *
 * - `tenantTable(name, columns, extra?)`: a table in the `huvela` schema with `id` (UUID v7 from
 *   the `ids` kernel), `organization_id`, `unique (organization_id, id)` and `created_at`. Its
 *   `extra` callback receives `reference(column, target)`, which builds the composite foreign key
 *   `(organization_id, column) → target (organization_id, id)`; a target without the
 *   Organization is refused.
 * - Columns that read and write the kernel's types: `idColumn`, `instantColumn`,
 *   `localDateColumn`, `localTimeColumn`, `timeZoneColumn`, `rateColumn`, `durationColumn`,
 *   `moneyColumns` (amount with an explicit scale plus currency).
 * - `enumColumn(name, values)`: a `text` column typed by a `const` list; the table gets the check
 *   constraint generated from the same list. No Postgres enum types.
 * - `subjectColumns()`: a reference to a subject of any module, `(subject_kind, subject_id)`
 *   with the anchor columns `legal_entity_id`, `person_id`, `employment_relationship_id`.
 * - `classified(column, ...dataClasses)`: tags a column with its Data Classes, read back with
 *   `dataClassesOf(table)` by the access projection and the Processing Registry check.
 *
 * `huvelaSchema` is the Postgres schema Huvela owns (the manifest's `dbSchema`): nothing outside it
 * is ever created, so a Host can drop `huvela` and be rid of the app.
 */
import { type SQL, ColumnBuilder, getTableColumns, is, sql } from 'drizzle-orm';
import {
  type AnyPgColumn, type ForeignKeyBuilder, type PgColumnBuilderBase, type PgTable, type PgTableExtraConfigValue,
  type UpdateDeleteAction, check, customType, foreignKey, pgSchema, text, unique, uuid,
} from 'drizzle-orm/pg-core';
import { type Id, type SubjectKind, newId } from '../../kernel/ids';
import { type CurrencyCode, Duration, Rate } from '../../kernel/quantities';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../kernel/time';
import { type DataClass, isDataClass } from './data-classes';

export { DATA_CLASSES, SENSITIVE_DATA_CLASSES, isDataClass, isSensitiveDataClass } from './data-classes';
export type { DataClass, ErasureScope, ProcessingDeclaration, ProcessingReader } from './data-classes';

export const huvelaSchema = pgSchema('huvela');

// ---------------------------------------------------------------------------------------------
// Tags a builder carries until its table is built

/** Check constraints a column brings with it, keyed by its builder: `(column) => condition`. */
const columnChecks = new WeakMap<object, (column: SQL) => SQL>();
const columnClasses = new WeakMap<object, readonly DataClass[]>();

function withCheck<T extends object>(builder: T, condition: (column: SQL) => SQL): T {
  columnChecks.set(builder, condition);
  return builder;
}

// ---------------------------------------------------------------------------------------------
// Columns of the kernel's types

/** A UUID column holding an `Id`. */
export const idColumn = (name: string) => uuid(name).$type<Id>();

/** `timestamptz` read and written as an `Instant` (`"2026-11-14T13:05:00.000Z"`). */
export const instantColumn = customType<{ data: Instant; driverData: string }>({
  dataType: () => 'timestamp with time zone',
  toDriver: value => Instant.parse(value),
  fromDriver: (value: unknown) => (value instanceof Date ? Instant.fromEpochMilliseconds(value.getTime()) : Instant.parse(String(value))),
});

/** `date` read and written as a `LocalDate` (`"2026-11-14"`). */
export const localDateColumn = customType<{ data: LocalDate; driverData: string }>({
  dataType: () => 'date',
  toDriver: value => LocalDate.parse(value),
  fromDriver: value => LocalDate.parse(String(value)),
});

/** `time` (without zone) read and written as a `LocalTime` (`"22:00:00"`). */
export const localTimeColumn = customType<{ data: LocalTime; driverData: string }>({
  dataType: () => 'time',
  toDriver: value => LocalTime.parse(value),
  fromDriver: value => LocalTime.parse(String(value)),
});

/** `text` holding an IANA `TimeZone`. */
export const timeZoneColumn = customType<{ data: TimeZone; driverData: string }>({
  dataType: () => 'text',
  toDriver: value => TimeZone.parse(value),
  fromDriver: value => TimeZone.parse(String(value)),
});

/** `integer` seconds read and written as a `Duration`. */
export const durationColumn = customType<{ data: Duration; driverData: number }>({
  dataType: () => 'integer',
  toDriver: value => value.toSeconds(),
  fromDriver: value => Duration.seconds(Number(value)),
});

const PRECISION = 20;

/** A decimal string that fits `numeric(precision, scale)` exactly; Postgres would round silently. */
function fitDecimal(text: string, scale: number, what: string): string {
  const match = /^-?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match || (match[2] ?? '').length > scale || match[1]!.replace(/^0+(?=\d)/, '').length > PRECISION - scale) {
    throw new RangeError(`${what} ${text} does not fit numeric(${PRECISION}, ${scale}); round it through a policy first`);
  }
  return text;
}

function assertScale(scale: number): void {
  if (!Number.isSafeInteger(scale) || scale < 0 || scale > 12) throw new RangeError(`A column scale is an integer from 0 to 12, not ${scale}`);
}

/** A `numeric` fraction with an explicit scale, read and written as a `Rate`; refuses a rate that would not fit. */
export function rateColumn(name: string, options: { scale: number }) {
  assertScale(options.scale);
  return customType<{ data: Rate; driverData: string }>({
    dataType: () => `numeric(${PRECISION}, ${options.scale})`,
    toDriver: value => fitDecimal(value.toDecimalString(), options.scale, 'Rate'),
    fromDriver: value => Rate.parse(String(value)),
  })(name);
}

const decimalAmount = (name: string, scale: number) => customType<{ data: string; driverData: string }>({
  dataType: () => `numeric(${PRECISION}, ${scale})`,
  toDriver: value => fitDecimal(value, scale, 'Amount'),
  fromDriver: value => String(value),
})(name);

const toSnake = (key: string) => key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

type MoneyAmount<P extends string> = { [K in `${P}Amount`]: ReturnType<typeof decimalAmount> };
type MoneyCurrency<P extends string> = { [K in `${P}Currency`]: ReturnType<typeof currencyColumn> };
type MoneyColumns<P extends string> = MoneyAmount<P> & MoneyCurrency<P>;

function currencyColumn(name: string) {
  return withCheck(text(name).$type<CurrencyCode>(), column => sql`${column} ~ '^[A-Z]{3}$'`);
}

/**
 * Money as two columns: `<prefix>Amount` (`numeric` with the explicit `scale`, as the decimal
 * string `Money.toDecimalString()` writes and `Money.parse(amount, currency)` reads) and
 * `<prefix>Currency` (an ISO 4217 code, checked). An amount with more places than `scale` is
 * refused rather than rounded by the database.
 *
 * `...moneyColumns('baseSalary', { scale: 2 })` gives `base_salary_amount` and `base_salary_currency`.
 */
export function moneyColumns<P extends string>(prefix: P, options: { scale: number }): MoneyColumns<P> {
  assertScale(options.scale);
  if (!/^[a-z][a-zA-Z0-9]*$/.test(prefix)) throw new TypeError(`A money column prefix is camelCase, not "${prefix}"`);
  const snake = toSnake(prefix);
  return {
    [`${prefix}Amount`]: decimalAmount(`${snake}_amount`, options.scale),
    [`${prefix}Currency`]: currencyColumn(`${snake}_currency`),
  } as MoneyColumns<P>;
}

const CODE = /^[a-z][a-z0-9_]*$/;

/**
 * A `text` column whose values are the codes of a `const` list, typed as their union; the table
 * gets `check (<column> in (...))` generated from the same list.
 *
 * ```ts
 * export const REQUEST_STATES = ['draft', 'submitted', 'approved'] as const;
 * state: enumColumn('state', REQUEST_STATES).notNull(),
 * ```
 * Labels are i18n keys `huvela.<area>.<enumeration>.<code>`.
 */
export function enumColumn<const T extends readonly [string, ...string[]]>(name: string, values: T) {
  if (values.length === 0 || new Set(values).size !== values.length || !values.every(value => CODE.test(value))) {
    throw new TypeError(`An enumeration is a non-empty list of distinct snake_case codes: ${values.join(', ')}`);
  }
  const list = sql.raw(values.map(value => `'${value}'`).join(', '));
  return withCheck(text(name).$type<T[number]>(), column => sql`${column} in (${list})`);
}

/** Tag a column with the Data Classes of the personal data it holds (one or more). */
export function classified<T extends PgColumnBuilderBase>(column: T, ...dataClasses: [DataClass, ...DataClass[]]): T;
/** Tag every column of a group (such as `moneyColumns(...)`) with the same Data Classes. */
export function classified<T extends Record<string, PgColumnBuilderBase>>(columns: T, ...dataClasses: [DataClass, ...DataClass[]]): T;
export function classified(target: object, ...dataClasses: DataClass[]): object {
  if (dataClasses.length === 0 || !dataClasses.every(isDataClass)) throw new TypeError(`Unknown Data Class among: ${dataClasses.join(', ')}`);
  const classes = Object.freeze([...new Set(dataClasses)]);
  const builders = is(target, ColumnBuilder) ? [target] : Object.values(target);
  for (const builder of builders) {
    if (!is(builder, ColumnBuilder)) throw new TypeError('classified() takes a column or a group of columns');
    columnClasses.set(builder, classes);
  }
  return target;
}

/**
 * The columns that refer to "a subject of any module" (ADR 0013): `subject_kind` (a registered
 * code, see `subjectKinds` in the `ids` kernel), `subject_id`, and the anchors `legal_entity_id`,
 * `person_id` and `employment_relationship_id` that keep access, partitioning and export plain SQL.
 */
export function subjectColumns() {
  return {
    subjectKind: withCheck(text('subject_kind').$type<SubjectKind>().notNull(), column => sql`${column} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*$'`),
    subjectId: idColumn('subject_id').notNull(),
    legalEntityId: idColumn('legal_entity_id'),
    personId: idColumn('person_id'),
    employmentRelationshipId: idColumn('employment_relationship_id'),
  };
}

// ---------------------------------------------------------------------------------------------
// Tenant tables

function tenantColumns() {
  return {
    id: idColumn('id').primaryKey().$defaultFn(() => newId()),
    organizationId: text('organization_id').notNull(),
    createdAt: instantColumn('created_at').notNull().default(sql`now()`),
  };
}

type TenantColumns = ReturnType<typeof tenantColumns>;
const RESERVED_KEYS = ['id', 'organizationId', 'createdAt'] as const;
const RESERVED_NAMES = new Set(['id', 'organization_id', 'created_at']);
type Reserved = { [K in (typeof RESERVED_KEYS)[number]]?: never };

const tenantTables = new WeakSet<object>();
const tableClasses = new WeakMap<object, Readonly<Record<string, readonly DataClass[]>>>();

/** Any table built by `tenantTable`. */
export type AnyTenantTable = PgTable & { id: AnyPgColumn; organizationId: AnyPgColumn; createdAt: AnyPgColumn };

type ExtraColumns = Record<string, AnyPgColumn>;

export interface TenantTableHelpers {
  /**
   * The composite foreign key `(organization_id, column) → target (organization_id, id)`, so the
   * database refuses a reference that crosses Organizations. `target` must be a tenant table.
   */
  reference(column: AnyPgColumn, target: AnyTenantTable, options?: { onDelete?: UpdateDeleteAction; name?: string }): ForeignKeyBuilder;
}

/**
 * A table of one Organization's rows. Adds `id uuid primary key` (UUID v7 by default),
 * `organization_id text not null`, `created_at timestamptz not null default now()`,
 * `unique (organization_id, id)` and the check constraints of its enumeration columns. The three
 * columns are reserved: a module cannot redefine them, so no tenant table exists without the
 * Organization and the unique pair.
 */
export function tenantTable<TName extends string, TColumns extends Record<string, PgColumnBuilderBase> & Reserved>(
  name: TName,
  columns: TColumns,
  extra?: (table: ExtraColumns & { [K in keyof (TenantColumns & TColumns)]: AnyPgColumn }, helpers: TenantTableHelpers) => PgTableExtraConfigValue[],
) {
  if (!CODE.test(name)) throw new TypeError(`A table name is snake_case, not "${name}"`);
  for (const key of RESERVED_KEYS) {
    if (Object.hasOwn(columns, key)) throw new TypeError(`Table ${name} cannot define "${key}": tenantTable adds it`);
  }
  const checked = Object.entries(columns).flatMap(([key, builder]) => {
    const condition = columnChecks.get(builder);
    return condition ? [{ key, condition }] : [];
  });

  const table = huvelaSchema.table(name, { ...tenantColumns(), ...columns } as TenantColumns & TColumns, (self) => {
    const built = self as unknown as ExtraColumns;
    const helpers: TenantTableHelpers = {
      reference(column, target, options = {}) {
        if (!tenantTables.has(target)) {
          throw new TypeError(`Table ${name} references a table without the Organization; a reference is always (organization_id, id) of a tenant table`);
        }
        if (column.name === 'organization_id') throw new TypeError(`Table ${name} references through organization_id itself`);
        const builder = foreignKey({
          name: options.name ?? `${name}_${column.name}_fk`,
          columns: [built.organizationId, column] as unknown as [AnyPgColumn, AnyPgColumn],
          foreignColumns: [target.organizationId, target.id] as unknown as [AnyPgColumn, AnyPgColumn],
        });
        if (options.onDelete) builder.onDelete(options.onDelete);
        return builder;
      },
    };
    return [
      // Table names are ASCII; match PostgreSQL's 63-byte identifier limit.
      unique(`${name}_organization_id_id_unique`.slice(0, 63)).on(built.organizationId!, built.id!),
      ...checked.map(({ key, condition }) => {
        const columnName = built[key]!.name;
        return check(`${name}_${columnName}_check`, condition(sql`${sql.identifier(columnName)}`));
      }),
      ...(extra ? extra(self as never, helpers) : []),
    ];
  });

  const names = new Map<string, string>();
  const classes: Record<string, readonly DataClass[]> = {};
  for (const [key, column] of Object.entries(getTableColumns(table) as unknown as Record<string, AnyPgColumn>)) {
    const previous = names.get(column.name);
    if (previous !== undefined || (RESERVED_NAMES.has(column.name) && !(RESERVED_KEYS as readonly string[]).includes(key))) {
      throw new TypeError(`Table ${name} defines column "${column.name}" twice (${previous ?? column.name}, ${key})`);
    }
    names.set(column.name, key);
    const tagged = key in columns ? columnClasses.get(columns[key]!) : undefined;
    if (tagged) classes[column.name] = tagged;
  }
  tenantTables.add(table);
  tableClasses.set(table, Object.freeze(classes));
  return table;
}

/** Whether a table was built by `tenantTable`. */
export const isTenantTable = (table: unknown): table is AnyTenantTable => typeof table === 'object' && table !== null && tenantTables.has(table);

/** The Data Classes of a tenant table's classified columns, keyed by SQL column name. */
export function dataClassesOf(table: AnyTenantTable): Readonly<Record<string, readonly DataClass[]>> {
  const classes = tableClasses.get(table);
  if (!classes) throw new TypeError('dataClassesOf() reads tables built by tenantTable');
  return classes;
}
