/**
 * Reading the two logs back (ADR 0011), for the screens that show them (the governance area's
 * audit viewer and access-log viewer). Values were never stored, so none can be shown: an audit
 * event names the changed fields and, for a field of no sensitive class, its values; an access-log
 * entry names the classes read.
 *
 * Both reads keep what the caller may see: a row about no Person is shown to anyone the caller lets
 * read the log; a row about Persons only when `scope` (the access kernel's population, which the
 * caller builds) admits every Person it names. Reading the access log is itself written to the
 * access log, with the reason the reader gave, because it says who looked at whose data.
 *
 * The caller checks the Host Permission; this module does not know it.
 */
import { type SQL, and, count, desc, eq, gte, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { type AnyPgColumn, pgTable, uuid } from 'drizzle-orm/pg-core';
import type { DataClass } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { Id, defineSubjectKind, subjectKinds } from '../ids';
import { Instant } from '../time';
import { type AccessKind, writeAccessLog } from './access-log';
import { type StoredRowChange, accessLog, auditEvent } from './schema';

/** The columns a row of a log is about, for the caller's population predicate. */
export interface LoggedSubject {
  readonly person: AnyPgColumn;
  readonly relationship?: AnyPgColumn | null;
  readonly legalEntity?: AnyPgColumn | null;
}

/** The caller's population over a row's subject columns (`population` of the access kernel). */
export type LogScope = (subject: LoggedSubject) => Promise<SQL>;

export interface LogFilter {
  /** The Host User or machine principal who acted or read. */
  readonly actorId?: string | null;
  /** Any of these actors (as `actorId`). */
  readonly actorIds?: readonly string[] | null;
  /** Access log only: entries of these Data Classes and these kinds of access. */
  readonly dataClasses?: readonly DataClass[] | null;
  readonly accesses?: readonly AccessKind[] | null;
  /** Audit events only: any of these exact actions. */
  readonly actions?: readonly string[] | null;
  /** Words each found in the action, the reason, the operation or the actor's label (audit) or the entry point, rule or reason (access log). */
  readonly q?: string | null;
  /** The Person the row is about. */
  readonly personId?: Id | null;
  /** Audit events only: the subject's kind, and its id. */
  readonly subjectKind?: string | null;
  readonly subjectId?: Id | null;
  /** Audit events only: actions starting with this (`privacy.`, `privacy.legal_hold.placed`). */
  readonly action?: string | null;
  /** From this instant (inclusive) to that one (exclusive). */
  readonly from?: Instant | null;
  readonly to?: Instant | null;
  /** The `next` of the previous page. */
  readonly after?: string | null;
  /** A page by number (from 1) instead of `after`; the page then carries the `total`. */
  readonly page?: number | null;
  /** Default 50, at most 200. */
  readonly limit?: number;
}

export interface LogPage<T> {
  readonly items: readonly T[];
  /** Pass as `after` for the next, older page; `null` on the last page. */
  readonly next: string | null;
  /** How many rows match over every page, when the page was asked by number. */
  readonly total?: number;
}

/** What the filters of a log viewer offer: the actors and the actions found in the rows the caller may see. */
export interface LogFacets {
  readonly actors: readonly { readonly id: string; readonly kind: 'user' | 'machine' | 'unattributed'; readonly label: string | null }[];
  readonly actions: readonly string[];
}

export interface AuditTrailEntry {
  readonly id: Id;
  readonly occurredAt: Instant;
  /** `unattributed`: recorded through an Unattributed Source; nobody identified acted. */
  readonly actorKind: 'user' | 'machine' | 'unattributed';
  /** The Host User or machine principal; for an `unattributed` event, the door's operation. */
  readonly actorId: string;
  readonly actsAsUserId: string | null;
  readonly actorLabel: string | null;
  readonly action: string;
  readonly subjectKind: string;
  readonly subjectId: Id;
  readonly legalEntityId: Id | null;
  readonly personId: Id | null;
  readonly reason: string | null;
  readonly operation: string;
  readonly correlationId: string;
  readonly changes: readonly StoredRowChange[];
}

export interface AccessLogView {
  readonly id: Id;
  readonly occurredAt: Instant;
  readonly actorKind: 'user' | 'machine';
  readonly actorId: string;
  readonly actsAsUserId: string | null;
  readonly grantId: Id | null;
  readonly rule: string | null;
  readonly entryPoint: string;
  readonly access: AccessKind;
  readonly dataClass: DataClass;
  readonly subjectKind: string;
  readonly subjectIds: readonly Id[] | null;
  readonly personIds: readonly Id[] | null;
  readonly subjectCount: number;
  readonly reason: string | null;
}

/** How a read of the access log is named in the access log. */
const accessLogEntryKind = subjectKinds.register(defineSubjectKind('access_log_entry'), 'audit');

/** One Person named by an access-log entry, as a stand-in table the population predicate can refer to. */
const loggedPerson = pgTable('logged_person', { personId: uuid('person_id') });

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function pageSize(limit: number | undefined): number {
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit ?? DEFAULT_LIMIT)));
}

/** Rows strictly older than the cursor `<instant>|<id>`, newest first. */
function olderThan(cursor: string | null | undefined, occurred: AnyPgColumn, id: AnyPgColumn): SQL | undefined {
  if (!cursor) return undefined;
  const at = cursor.lastIndexOf('|');
  if (at <= 0) return undefined;
  const instant = cursor.slice(0, at);
  const rowId = cursor.slice(at + 1);
  if (!Instant.is(instant) || !Id.is(rowId)) return undefined;
  return or(lt(occurred, instant), and(eq(occurred, instant), lt(id, rowId)));
}

function page<T extends { id: Id; occurredAt: Instant }>(rows: T[], size: number): LogPage<T> {
  const items = rows.slice(0, size);
  const last = items.at(-1);
  return { items, next: rows.length > size && last ? `${last.occurredAt}|${last.id}` : null };
}

/** The offset of a page asked by number. */
const offsetOf = (filter: LogFilter, size: number) => (filter.page ? (Math.max(1, Math.trunc(filter.page)) - 1) * size : 0);

/** Every word of the search found in one of the columns, case ignored. */
function searched(q: string | null | undefined, columns: readonly AnyPgColumn[]): SQL | undefined {
  const words = (q ?? '').trim().split(/\s+/).filter(word => word !== '').slice(0, 8);
  if (words.length === 0) return undefined;
  const escaped = (word: string) => `%${word.replace(/[\\%_]/g, character => `\\${character}`)}%`;
  return and(...words.map(word => or(...columns.map(column => ilike(column, escaped(word))))));
}

/** One of the actors, acting or acting as. */
function byActors(filter: LogFilter, actor: AnyPgColumn, actsAs: AnyPgColumn): SQL | undefined {
  const ids = [...(filter.actorId ? [filter.actorId] : []), ...(filter.actorIds ?? [])];
  if (ids.length === 0) return undefined;
  return or(inArray(actor, ids), inArray(actsAs, ids));
}

function auditConditions(ctx: OperationContext, filter: LogFilter, visible: SQL | undefined): (SQL | undefined)[] {
  return [
    eq(auditEvent.organizationId, ctx.organization.id),
    visible,
    byActors(filter, auditEvent.actorId, auditEvent.actsAsUserId),
    filter.personId ? eq(auditEvent.personId, filter.personId) : undefined,
    filter.subjectKind ? sql`${auditEvent.subjectKind} = ${filter.subjectKind}` : undefined,
    filter.subjectId ? eq(auditEvent.subjectId, filter.subjectId) : undefined,
    filter.action ? sql`starts_with(${auditEvent.action}, ${filter.action})` : undefined,
    filter.actions && filter.actions.length > 0 ? inArray(auditEvent.action, [...filter.actions]) : undefined,
    searched(filter.q, [auditEvent.action, auditEvent.reason, auditEvent.operation, auditEvent.actorLabel]),
    filter.from ? gte(auditEvent.occurredAt, filter.from) : undefined,
    filter.to ? lt(auditEvent.occurredAt, filter.to) : undefined,
  ];
}

/** The Organization's audit events, newest first, filtered and kept to what `scope` admits. */
export async function auditTrail(ctx: OperationContext, filter: LogFilter, scope: LogScope): Promise<LogPage<AuditTrailEntry>> {
  const size = pageSize(filter.limit);
  const visible = await auditVisible(scope);
  const where = auditConditions(ctx, filter, visible);
  const rows = await ctx.tx.select({
    id: auditEvent.id,
    occurredAt: auditEvent.occurredAt,
    actorKind: auditEvent.actorKind,
    actorId: auditEvent.actorId,
    actsAsUserId: auditEvent.actsAsUserId,
    actorLabel: auditEvent.actorLabel,
    action: auditEvent.action,
    subjectKind: auditEvent.subjectKind,
    subjectId: auditEvent.subjectId,
    legalEntityId: auditEvent.legalEntityId,
    personId: auditEvent.personId,
    reason: auditEvent.reason,
    operation: auditEvent.operation,
    correlationId: auditEvent.correlationId,
    changes: auditEvent.changes,
  }).from(auditEvent)
    .where(and(...where, filter.page ? undefined : olderThan(filter.after, auditEvent.occurredAt, auditEvent.id)))
    .orderBy(desc(auditEvent.occurredAt), desc(auditEvent.id))
    .limit(size + 1)
    .offset(offsetOf(filter, size));
  const found = page(rows as AuditTrailEntry[], size);
  if (!filter.page) return found;
  const [counted] = await ctx.tx.select({ total: count() }).from(auditEvent).where(and(...where));
  return { ...found, total: counted?.total ?? 0 };
}

/** A row about no Person, or about a Person `scope` admits. */
async function auditVisible(scope: LogScope): Promise<SQL | undefined> {
  return or(isNull(auditEvent.personId), await scope({
    person: auditEvent.personId,
    relationship: auditEvent.employmentRelationshipId,
    legalEntity: auditEvent.legalEntityId,
  }));
}

const MAX_FACETS = 500;

/** The actors and the actions of the audit events `scope` admits, for the viewer's filters. */
export async function auditFacets(ctx: OperationContext, scope: LogScope): Promise<LogFacets> {
  const where = and(eq(auditEvent.organizationId, ctx.organization.id), await auditVisible(scope));
  const actor = sql<string>`coalesce(${auditEvent.actsAsUserId}, ${auditEvent.actorId})`;
  const actors = await ctx.tx.selectDistinct({ id: actor, kind: auditEvent.actorKind, label: auditEvent.actorLabel }).from(auditEvent).where(where).orderBy(actor).limit(MAX_FACETS);
  const actions = await ctx.tx.selectDistinct({ action: auditEvent.action }).from(auditEvent).where(where).orderBy(auditEvent.action).limit(MAX_FACETS);
  const seen = new Set<string>();
  return {
    actors: actors.filter(row => !seen.has(row.id) && seen.add(row.id)).map(row => ({ id: row.id, kind: row.kind, label: row.label ?? null })),
    actions: actions.map(row => row.action),
  };
}

/** The readers of the access-log entries `scope` admits, for the viewer's filters. */
export async function accessLogFacets(ctx: OperationContext, scope: LogScope): Promise<LogFacets> {
  const actor = sql<string>`coalesce(${accessLog.actsAsUserId}, ${accessLog.actorId})`;
  const actors = await ctx.tx.selectDistinct({ id: actor, kind: accessLog.actorKind }).from(accessLog)
    .where(and(eq(accessLog.organizationId, ctx.organization.id), await accessVisible(scope)))
    .orderBy(actor)
    .limit(MAX_FACETS);
  const seen = new Set<string>();
  return { actors: actors.filter(row => !seen.has(row.id) && seen.add(row.id)).map(row => ({ id: row.id, kind: row.kind, label: null })), actions: [] };
}

/** An entry naming no Person, or only Persons `scope` admits. */
async function accessVisible(scope: LogScope): Promise<SQL> {
  const admitted = await scope({ person: loggedPerson.personId });
  return sql`not exists (select 1 from (select value::uuid as person_id from jsonb_array_elements_text(${accessLog.personIds})) as "logged_person" where not (${admitted}))`;
}

/**
 * The Organization's access-log entries, newest first, filtered and kept to what `scope` admits (an
 * entry naming Persons is shown only when every one of them is admitted). The read is written to
 * the access log with `reason`, which is required.
 */
export async function accessLogEntries(ctx: OperationContext, filter: LogFilter, options: { scope: LogScope; reason: string }): Promise<LogPage<AccessLogView>> {
  const size = pageSize(filter.limit);
  const where = [
    eq(accessLog.organizationId, ctx.organization.id),
    await accessVisible(options.scope),
    byActors(filter, accessLog.actorId, accessLog.actsAsUserId),
    filter.personId ? sql`${accessLog.personIds} @> ${JSON.stringify([filter.personId])}::jsonb` : undefined,
    filter.dataClasses && filter.dataClasses.length > 0 ? inArray(accessLog.dataClass, [...filter.dataClasses]) : undefined,
    filter.accesses && filter.accesses.length > 0 ? inArray(accessLog.access, [...filter.accesses]) : undefined,
    searched(filter.q, [accessLog.entryPoint, accessLog.rule, accessLog.reason]),
    filter.from ? gte(accessLog.occurredAt, filter.from) : undefined,
    filter.to ? lt(accessLog.occurredAt, filter.to) : undefined,
  ];
  const rows = await ctx.tx.select({
    id: accessLog.id,
    occurredAt: accessLog.occurredAt,
    actorKind: accessLog.actorKind,
    actorId: accessLog.actorId,
    actsAsUserId: accessLog.actsAsUserId,
    grantId: accessLog.grantId,
    rule: accessLog.rule,
    entryPoint: accessLog.entryPoint,
    access: accessLog.access,
    dataClass: accessLog.dataClass,
    subjectKind: accessLog.subjectKind,
    subjectIds: accessLog.subjectIds,
    personIds: accessLog.personIds,
    subjectCount: accessLog.subjectCount,
    reason: accessLog.reason,
  }).from(accessLog)
    .where(and(...where, filter.page ? undefined : olderThan(filter.after, accessLog.occurredAt, accessLog.id)))
    .orderBy(desc(accessLog.occurredAt), desc(accessLog.id))
    .limit(size + 1)
    .offset(offsetOf(filter, size));
  const found = page(rows as AccessLogView[], size);
  const [counted] = filter.page ? await ctx.tx.select({ total: count() }).from(accessLog).where(and(...where)) : [];
  const result = filter.page ? { ...found, total: counted?.total ?? 0 } : found;
  await writeAccessLog(ctx, {
    allowedBy: { rule: 'audit.access_log_read' },
    access: 'read',
    dataClasses: ['directory'],
    subjects: {
      kind: accessLogEntryKind,
      ids: result.items.length > 0 ? result.items.map(item => item.id) : [],
      personIds: [...new Set(result.items.flatMap(item => item.personIds ?? []))],
      query: {
        actorId: filter.actorId ?? null,
        actorIds: filter.actorIds && filter.actorIds.length > 0 ? [...filter.actorIds] : null,
        personId: filter.personId ?? null,
        q: filter.q ?? null,
        from: filter.from ?? null,
        to: filter.to ?? null,
      },
    },
    reason: options.reason,
  });
  return result;
}
