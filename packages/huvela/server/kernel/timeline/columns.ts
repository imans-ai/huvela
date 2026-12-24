/**
 * The Timeline column set (ADR 0006): what turns an owner's typed table into a Timeline. The owner
 * declares only its value columns and references; the kernel adds the rest and is the only writer.
 */
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn, type PgColumnBuilderBase, type PgTableExtraConfigValue, check, index, text,
} from 'drizzle-orm/pg-core';
import {
  type AnyTenantTable, type TenantTableHelpers, classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable,
} from '../../db/schema/columns';

/** A Change (reality changed on a date) or a Correction (a value was recorded wrongly). */
export const ROW_KINDS = ['change', 'correction'] as const;
export type RowKind = (typeof ROW_KINDS)[number];

function timelineColumns() {
  return {
    /** The subject whose fact this is. The owner adds the reference to the subject's table. */
    subjectId: idColumn('subject_id').notNull(),
    /** First day the value holds. */
    validFrom: localDateColumn('valid_from').notNull(),
    /** First day it no longer holds; null when it holds with no end. */
    validTo: localDateColumn('valid_to'),
    /** When the row started to be believed (the injected clock). */
    recordedAt: instantColumn('recorded_at').notNull(),
    /** The Host User or machine principal that recorded it. */
    recordedBy: classified(text('recorded_by').notNull(), 'directory'),
    kind: enumColumn('kind', ROW_KINDS).notNull(),
    reason: text('reason'),
    /** When the row stopped being believed; null while it is. */
    supersededAt: instantColumn('superseded_at'),
    /** The row that replaced it, if one did. */
    supersededBy: idColumn('superseded_by'),
    /** Origin: the Movement that decided the value. The owner adds the reference. */
    movementId: idColumn('movement_id'),
    /** Origin: the Import Run that loaded the value. The owner adds the reference. */
    importRunId: idColumn('import_run_id'),
  };
}

type TimelineColumns = ReturnType<typeof timelineColumns>;

/** The keys the kernel owns in a Timeline table: the tenant columns and the Timeline column set. */
export const TIMELINE_KEYS = [
  'id', 'organizationId', 'createdAt', ...Object.keys(timelineColumns()) as (keyof TimelineColumns)[],
] as const;
export type TimelineKey = 'id' | 'organizationId' | 'createdAt' | keyof TimelineColumns;

type ReservedTimeline = { [K in TimelineKey]?: never };

/** Any table built by `timelineTable`. */
export type AnyTimelineTable = AnyTenantTable & { [K in keyof TimelineColumns]: AnyPgColumn };

const timelineTables = new WeakSet<object>();

/** Whether a table was built by `timelineTable`. */
export const isTimelineTable = (table: unknown): table is AnyTimelineTable => typeof table === 'object' && table !== null && timelineTables.has(table);

/**
 * A tenant table that is a Timeline: `columns` are the owner's value columns, and the kernel adds
 * `subject_id`, `valid_from`, `valid_to`, `recorded_at`, `recorded_by`, `kind`, `reason`,
 * `superseded_at`, `superseded_by` and the origin (`movement_id`, `import_run_id`), with checks
 * for a non-empty interval and at most one origin, and an index by subject and date.
 *
 * ```ts
 * export const peopleAssignment = timelineTable('people_assignment', {
 *   unitId: idColumn('unit_id').notNull(),
 *   jobId: idColumn('job_id').notNull(),
 * }, (table, { reference }) => [reference(table.subjectId, peopleRelationship), reference(table.unitId, orgUnit)]);
 * ```
 *
 * Its migration then installs the overlap re-check: `SELECT "huvela"."make_timeline"('"huvela"."<table>"');`.
 */
export function timelineTable<TName extends string, TColumns extends Record<string, PgColumnBuilderBase> & ReservedTimeline>(
  name: TName,
  columns: TColumns,
  extra?: (table: Record<string, AnyPgColumn> & { [K in TimelineKey | keyof TColumns]: AnyPgColumn }, helpers: TenantTableHelpers) => PgTableExtraConfigValue[],
) {
  for (const key of TIMELINE_KEYS) {
    if (Object.hasOwn(columns, key)) throw new TypeError(`Timeline ${name} cannot define "${key}": the Timeline column set adds it`);
  }
  const column = (key: string) => sql`${sql.identifier(key)}`;
  const table = tenantTable(name, { ...timelineColumns(), ...columns } as TimelineColumns & TColumns, (self, helpers) => [
    check(`${name}_valid_interval_check`, sql`${column('valid_to')} is null or ${column('valid_to')} > ${column('valid_from')}`),
    check(`${name}_one_origin_check`, sql`${column('movement_id')} is null or ${column('import_run_id')} is null`),
    check(`${name}_supersession_check`, sql`${column('superseded_by')} is null or ${column('superseded_at')} is not null`),
    index(`${name}_subject_idx`).on(self.organizationId!, self.subjectId!, self.validFrom!),
    ...(extra ? extra(self as never, helpers) : []),
  ]);
  timelineTables.add(table);
  return table;
}
