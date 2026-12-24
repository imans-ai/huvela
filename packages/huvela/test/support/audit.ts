/**
 * Harness assertions of the audit kernel:
 *
 * - `expectAuditEvent(t, expected, act)` runs `act` (a command call) and asserts it recorded an
 *   audit event matching `expected`; it returns what `act` returned.
 * - `recordTestAuditEvent(ctx)` is the audit event of a command declared inside a test file.
 * - `expectImmutable(t, table)` asserts that a module's migration made `table` immutable
 *   (`SELECT "huvela"."make_immutable"(...)`).
 *
 * Every test context already refuses a command that records no audit event (the commit check is
 * installed with the composition root), so these assert *which* event, not that there is one.
 */
import { eq, getTableName, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { expect } from 'vitest';
import { recordAuditEvent } from '../../server/kernel/audit';
import { auditEvent } from '../../server/kernel/audit/schema';
import type { CommandContext } from '../../server/kernel/http';
import { deterministicId, defineSubjectKind, subjectKinds } from '../../server/kernel/ids';
import type { TestContext } from './context';

/** A subject kind for commands declared inside a test file. */
export const testSubjectKind = subjectKinds.register(defineSubjectKind('test_subject'), 'test');

/**
 * Records a generic audit event, for a command declared inside a test file to exercise a kernel
 * mechanism (a module's own commands record their real events).
 */
export function recordTestAuditEvent(ctx: CommandContext, action = 'test.subject.changed') {
  return recordAuditEvent(ctx, { action, subject: { kind: testSubjectKind, id: deterministicId('test', 'subject') } });
}

/** An audit event as the assertion shows it. */
export interface AuditEventView {
  readonly action: string;
  readonly subject: { readonly kind: string; readonly id: string; readonly personId: string | null };
  readonly actor: { readonly kind: 'user' | 'machine' | 'unattributed'; readonly id: string };
  readonly reason: string | null;
  readonly operation: string;
  readonly correlationId: string;
  /** `table.field` of every changed field, and its values where the event keeps them. */
  readonly changed: readonly { readonly field: string; readonly from?: unknown; readonly to?: unknown }[];
}

export interface ExpectedAuditEvent {
  readonly action: string;
  readonly subject?: Partial<AuditEventView['subject']>;
  readonly actor?: Partial<AuditEventView['actor']>;
  readonly reason?: string | null;
  /** Changed fields as `table.field` (values not compared), or with the values to compare. */
  readonly changed?: readonly (string | AuditEventView['changed'][number])[];
}

/** Every audit event of the test context's Organization, oldest first. */
export async function auditEventsOf(t: TestContext): Promise<AuditEventView[]> {
  const rows = await t.db.select().from(auditEvent)
    .where(eq(auditEvent.organizationId, t.organization.id))
    .orderBy(auditEvent.occurredAt, auditEvent.id);
  return rows.map(row => ({
    action: row.action,
    subject: { kind: row.subjectKind, id: row.subjectId, personId: row.personId },
    actor: { kind: row.actorKind, id: row.actorId },
    reason: row.reason,
    operation: row.operation,
    correlationId: row.correlationId,
    changed: row.changes.flatMap(change => change.fields.map(field => ({
      field: `${change.table}.${field.name}`,
      ...('from' in field ? { from: field.from } : {}),
      ...('to' in field ? { to: field.to } : {}),
    }))),
  }));
}

/** Runs `act` and asserts that it recorded an audit event matching `expected`; returns its result. */
export async function expectAuditEvent<T>(t: TestContext, expected: ExpectedAuditEvent, act: () => Promise<T>): Promise<T> {
  const before = (await auditEventsOf(t)).length;
  const result = await act();
  const recorded = (await auditEventsOf(t)).slice(before);
  const { changed, subject, actor, ...rest } = expected;
  expect(recorded, `the audit events recorded while running the command`).toContainEqual(expect.objectContaining({
    ...rest,
    ...(subject ? { subject: expect.objectContaining(subject) } : {}),
    ...(actor ? { actor: expect.objectContaining(actor) } : {}),
    ...(changed
      ? { changed: expect.arrayContaining(changed.map(item => (typeof item === 'string' ? expect.objectContaining({ field: item }) : item))) }
      : {}),
  }));
  return result;
}

/** Asserts that `table` has the immutability triggers a migration installs with `huvela.make_immutable`. */
export async function expectImmutable(t: TestContext, table: PgTable): Promise<void> {
  const result = await t.db.execute<{ tgname: string }>(sql`
    select tgname from pg_trigger
    where tgrelid = ${`"huvela"."${getTableName(table)}"`}::regclass and not tgisinternal
    and tgfoid = '"huvela"."refuse_immutable_change"'::regproc
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: { tgname: string }[] }).rows);
  expect(rows.map(row => row.tgname).sort(), `the immutability triggers of ${getTableName(table)}`)
    .toEqual(['huvela_immutable_row', 'huvela_immutable_truncate']);
}
