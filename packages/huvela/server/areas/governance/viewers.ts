/**
 * The viewers an administrator and a privacy officer read to see that the system can be trusted
 * (ADR 0011): the audit trail, the access log, the verification of the Evidence Chain, and the
 * outbox deliveries given up on. All need `huvela.audit.view`.
 *
 * The logs are personal data: a row about Persons is shown only when the viewer may see every one
 * of them (the population of `huvela.people.view`); a row about no Person is shown to every viewer.
 * Neither log ever held a value of a sensitive Data Class, so none can be shown. Reading the access
 * log needs a reason and is itself written to the access log. Nothing here edits a log.
 */
import { sql } from 'drizzle-orm';
import { population } from '../../kernel/access';
import {
  type AccessKind, type AccessLogView, type AuditTrailEntry, type ChainVerification, type DataClass, type LogFilter, type LogScope, accessLogEntries, accessLogFacets, auditFacets,
  auditTrail, verifyEvidenceChain,
} from '../../kernel/audit';
import { type ListPage, type OperationContext, defineQuery, pageWindow } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { Instant, type LocalDate } from '../../kernel/time';
import { type FailedDelivery, failedDeliveries } from '../../kernel/outbox';
import { refuse } from './errors';
import { AUDIT_VIEW, PEOPLE_VIEW, requirePermission } from './permissions';
import { personNames, text, userNames } from './shared';

/** The population of the Persons the viewer may see; nothing when they may see no Person. */
function scopeOf(ctx: OperationContext): LogScope {
  return async subject => (ctx.can(PEOPLE_VIEW) ? population(ctx, { capability: PEOPLE_VIEW, subject }) : sql`false`);
}

/** Names for the actor and Person columns of a page. */
async function names(ctx: OperationContext, actors: readonly (string | null)[], persons: readonly Id[]) {
  return { users: await userNames(ctx, actors), persons: await personNames(ctx, persons) };
}

export interface AuditTrailItem extends AuditTrailEntry {
  readonly actorName: string | null;
  readonly personName: string | null;
}

export interface AccessLogItem extends AccessLogView {
  readonly actorName: string | null;
  /** The names of the Persons the entry names, in the order of `personIds`. */
  readonly personNames: readonly (string | null)[];
}

/** What both log viewers take: the list grammar's search, actors, Person, period (days, inclusive) and page. */
export interface LogListInput {
  readonly q?: string | null;
  /** Any of these actors (Host Users or machine principals), acting or acting as. */
  readonly actor?: readonly string[] | null;
  readonly personId?: Id | null;
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

export interface AuditTrailInput extends LogListInput {
  /** Any of these exact actions. */
  readonly action?: readonly string[] | null;
  readonly subjectKind?: string | null;
  readonly subjectId?: Id | null;
}

export interface AccessLogInput extends LogListInput {
  readonly dataClass?: readonly DataClass[] | null;
  readonly access?: readonly AccessKind[] | null;
  readonly reason: string;
}

/** The first instant of a day and of the day after it, as the logs are kept in UTC. */
const dayStart = (day: LocalDate): Instant => Instant.parse(`${day}T00:00:00.000Z`);
const dayAfter = (day: LocalDate): Instant => Instant.parse(new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString());

/** The kernel's filter for a viewer's input, paged by number. */
function logFilter(input: LogListInput): LogFilter & { page: number } {
  const { page, pageSize } = pageWindow(input);
  return {
    q: input.q ?? null,
    actorIds: input.actor ?? null,
    personId: input.personId ?? null,
    from: input.from ? dayStart(input.from) : null,
    to: input.to ? dayAfter(input.to) : null,
    page,
    limit: pageSize,
  };
}

/** A page of a log as the list grammar reads it. */
function listPage<T>(filter: LogFilter & { page: number }, items: readonly T[], total: number | undefined): ListPage<T> {
  return { items, total: total ?? items.length, page: filter.page, pageSize: filter.limit ?? items.length };
}

/** An actor a log viewer's filter offers, with the name the Host knows. */
export interface LogActor {
  readonly id: string;
  readonly kind: 'user' | 'machine' | 'unattributed';
  readonly name: string | null;
  readonly label: string | null;
}

/** What the audit trail's filters offer: the actors and the actions of the rows the viewer may see. */
export const auditTrailFilters = defineQuery('governance.auditTrailFilters', async (ctx, _input: Record<string, never>): Promise<{ actors: LogActor[]; actions: string[] }> => {
  requirePermission(ctx, AUDIT_VIEW);
  const facets = await auditFacets(ctx, scopeOf(ctx));
  const users = await userNames(ctx, facets.actors.map(actor => actor.id));
  return { actors: facets.actors.map(actor => ({ ...actor, name: users.get(actor.id) ?? null })), actions: [...facets.actions] };
});

/** The readers the access log's filter offers. */
export const accessLogFilters = defineQuery('governance.accessLogFilters', async (ctx, _input: Record<string, never>): Promise<{ actors: LogActor[] }> => {
  requirePermission(ctx, AUDIT_VIEW);
  const facets = await accessLogFacets(ctx, scopeOf(ctx));
  const users = await userNames(ctx, facets.actors.map(actor => actor.id));
  return { actors: facets.actors.map(actor => ({ ...actor, name: users.get(actor.id) ?? null })) };
});

/** The audit trail, newest first, searched and filtered by actor, action, Person and period, one page with the total. */
export const listAuditTrail = defineQuery('governance.auditTrail', async (ctx, input: AuditTrailInput): Promise<ListPage<AuditTrailItem>> => {
  requirePermission(ctx, AUDIT_VIEW);
  const filter = { ...logFilter(input), actions: input.action ?? null, subjectKind: input.subjectKind ?? null, subjectId: input.subjectId ?? null };
  const found = await auditTrail(ctx, filter, scopeOf(ctx));
  const named = await names(ctx, found.items.flatMap(item => [item.actorId, item.actsAsUserId]), found.items.flatMap(item => (item.personId ? [item.personId] : [])));
  return listPage(filter, found.items.map(item => ({
    ...item,
    actorName: named.users.get(item.actsAsUserId ?? item.actorId) ?? null,
    personName: item.personId ? named.persons.get(item.personId) ?? null : null,
  })), found.total);
});

/** The access log, newest first, searched and filtered by reader, Person, Data Class, kind and period; the read needs a reason and is logged. */
export const listAccessLog = defineQuery('governance.accessLog', async (ctx, input: AccessLogInput): Promise<ListPage<AccessLogItem>> => {
  requirePermission(ctx, AUDIT_VIEW);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const filter = { ...logFilter(input), dataClasses: input.dataClass ?? null, accesses: input.access ?? null };
  const found = await accessLogEntries(ctx, filter, { scope: scopeOf(ctx), reason });
  const named = await names(ctx, found.items.flatMap(item => [item.actorId, item.actsAsUserId]), found.items.flatMap(item => item.personIds ?? []));
  return listPage(filter, found.items.map(item => ({
    ...item,
    actorName: named.users.get(item.actsAsUserId ?? item.actorId) ?? null,
    personNames: (item.personIds ?? []).map(id => named.persons.get(id) ?? null),
  })), found.total);
});

/** Verifies the Organization's Evidence Chain, whole or over a range of sequence numbers. */
export const verifyChain = defineQuery('governance.verifyChain', async (ctx, input: { from?: number | null; to?: number | null }): Promise<ChainVerification & { verifiedAt: Instant }> => {
  requirePermission(ctx, AUDIT_VIEW);
  const verification = await verifyEvidenceChain(ctx, { ...(input.from ? { from: input.from } : {}), ...(input.to ? { to: input.to } : {}) });
  return { ...verification, verifiedAt: ctx.clock.now() };
});

/** The outbox deliveries given up after their last attempt, most recent first. */
export const deliveryFailures = defineQuery('governance.deliveryFailures', async (ctx, input: { limit?: number | null }): Promise<{ items: FailedDelivery[] }> => {
  requirePermission(ctx, AUDIT_VIEW);
  return { items: await failedDeliveries(ctx, { limit: input.limit ?? 100 }) };
});
