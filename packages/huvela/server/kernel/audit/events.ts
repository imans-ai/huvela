/**
 * Audit events (ADR 0011): recorded by every command in its own transaction, and required by a
 * commit check. An event says who acted (a Host User or a machine principal, or, through an
 * Unattributed Source, that nobody identified did: `unattributed.ts`), what they did
 * (`<module>.<entity>.<past tense>`), to which subject, why, and which fields of which rows
 * changed. Values are kept only for fields of no sensitive Data Class; the rows keep the rest.
 */
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { Column, getTableName, is } from 'drizzle-orm';
import { type AnyTenantTable, dataClassesOf, isTenantTable } from '../../db/schema/columns';
import { type CommandContext, defineTransactionState, registerCommitCheck } from '../http';
import { type Id, type SubjectKind, newId, subjectKinds } from '../ids';
import { type PlainValue, checkAction, checkReason, shapeFields } from './domain/records';
import { auditActorColumns, isCommandContext } from './actor';
import { appendToChain } from './chain';
import { AUDIT_EVENT_SOURCE, auditEventContentHash } from './content';
import { auditEvent } from './schema';

/** The record an event is about, with the anchors that keep access and export plain SQL. */
export interface AuditSubject {
  /** A registered subject kind (`subjectKinds` in the ids kernel). */
  readonly kind: SubjectKind | string;
  readonly id: Id;
  readonly legalEntityId?: Id;
  readonly personId?: Id;
  readonly employmentRelationshipId?: Id;
}

/** A changed column, alone (named only) or with its values (refused for a sensitive column). */
export type AuditField = AnyPgColumn | { readonly column: AnyPgColumn; readonly from?: PlainValue; readonly to?: PlainValue };

/** The changed fields of one row: the row that holds the values, by table and id. */
export interface AuditChange {
  readonly table: AnyTenantTable;
  readonly id: Id;
  readonly fields: readonly AuditField[];
}

export interface AuditEventInput {
  /** `<module>.<entity>.<past tense>`: `example.note.renamed`. */
  readonly action: string;
  readonly subject: AuditSubject;
  /** Why, as the actor stated it. */
  readonly reason?: string;
  readonly changes?: readonly AuditChange[];
  /**
   * `null`: the event is recorded with no actor. Accepted only while an Unattributed Source
   * (`registerUnattributedSource`) is the outermost operation, where every event is unattributed
   * anyway; refused everywhere else. Omitted: the context's actor.
   */
  readonly actor?: null;
}

interface PendingAudit {
  readonly events: { id: Id; contentHash: string }[];
  exemption: string | null;
}

const pending = defineTransactionState<PendingAudit>('audit.pending', () => ({ events: [], exemption: null }));

/** A field given alone (a column) or with its values. */
function splitField(field: AuditField): { column: AnyPgColumn; values: { from?: PlainValue; to?: PlainValue } } {
  if (is(field, Column)) return { column: field as AnyPgColumn, values: {} };
  const { column, ...values } = field as Exclude<AuditField, AnyPgColumn>;
  return { column, values };
}

function resolveChange(change: AuditChange) {
  if (!isTenantTable(change.table)) throw new TypeError('An audit change refers to a table built by tenantTable');
  const table = getTableName(change.table);
  const classes = dataClassesOf(change.table);
  const fields = change.fields.map((field) => {
    const { column, values } = splitField(field);
    if (column.table !== (change.table as unknown)) throw new TypeError(`Column ${column.name} is not a column of ${table}`);
    return {
      name: column.name,
      classes: classes[column.name] ?? [],
      ...('from' in values ? { from: values.from } : {}),
      ...('to' in values ? { to: values.to } : {}),
    };
  });
  return { table, id: change.id, fields: shapeFields(table, fields) };
}

/**
 * Records an audit event in the command's transaction and returns its id. Every command records
 * at least one: the commit check refuses to commit a command that recorded none.
 *
 * ```ts
 * await recordAuditEvent(ctx, {
 *   action: 'example.note.renamed',
 *   subject: { kind: 'example_note', id: note.id },
 *   changes: [{ table: exampleNote, id: note.id, fields: [{ column: exampleNote.title, from: note.title, to: input.title }] }],
 * });
 * ```
 */
export async function recordAuditEvent(ctx: CommandContext, input: AuditEventInput): Promise<Id> {
  if (!isCommandContext(ctx)) throw new TypeError('An audit event is recorded inside a command');
  const actor = auditActorColumns(ctx);
  if (input.actor === null && actor.actorKind !== 'unattributed') {
    throw new TypeError(`${ctx.operation} is not a registered Unattributed Source: its audit events name their actor`);
  }
  const subject = input.subject;
  const row = {
    id: newId(),
    organizationId: ctx.organization.id,
    occurredAt: ctx.clock.now(),
    ...actor,
    action: checkAction(input.action),
    subjectKind: subjectKinds.parse(subject.kind),
    subjectId: subject.id,
    legalEntityId: subject.legalEntityId ?? null,
    personId: subject.personId ?? null,
    employmentRelationshipId: subject.employmentRelationshipId ?? null,
    reason: checkReason(input.reason),
    operation: ctx.operation,
    correlationId: ctx.correlationId,
    changes: (input.changes ?? []).map(resolveChange),
  };
  const contentHash = auditEventContentHash(row);
  await ctx.tx.insert(auditEvent).values({ ...row, contentHash });
  pending.of(ctx).events.push({ id: row.id, contentHash });
  return row.id;
}

/**
 * Declares that this command is kernel bookkeeping with no business action of its own to audit
 * (the outbox recording a delivery attempt, a scheduler tick), so the commit check lets it commit
 * without an audit event. Events that commands called inside it record are still chained. Areas
 * never use it: whatever an area's command does is a business action.
 */
export function exemptFromAudit(ctx: CommandContext, options: { reason: string }): void {
  if (!isCommandContext(ctx)) throw new TypeError('Only a command can be exempted from its audit event');
  if (checkReason(options.reason) === null) throw new TypeError('An exemption from the audit event states its reason');
  pending.of(ctx).exemption = options.reason;
}

/** The commit check: an audit event was recorded (or the command is exempt); chain the events. */
async function auditEventRecorded(ctx: CommandContext): Promise<void> {
  const state = pending.of(ctx);
  if (state.events.length === 0 && state.exemption === null) {
    throw new TypeError(`Command ${ctx.operation} changed state without recording an audit event (recordAuditEvent)`);
  }
  await appendToChain(ctx, state.events.map(event => ({ source: AUDIT_EVENT_SOURCE, sourceId: event.id, contentHash: event.contentHash })));
  state.events.length = 0;
}

/**
 * Installs the commit check that refuses a command without an audit event and chains the events
 * recorded. Called by the module's composition file (and so by every test context). Returns the
 * removal, for tests.
 */
export function requireAuditEvents(): () => void {
  return registerCommitCheck('audit.event-recorded', auditEventRecorded);
}
