/**
 * The run record as every group of the area reads and moves it: find and lock a run, its view,
 * who prepared a revision, and the move from one state to the next with its audit event. Internal
 * to the area (groups import it; the area's entry point exports only the operations).
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type DeadlineState, EXCLUDING_ACTS, type PaymentState, type PreparerAct, type PublicationState, type RunState, canMove } from './domain/lifecycle';
import { notFound, refuse } from './errors';
import { actorId, payrollRunKind } from './kinds';
import { type EngagementSnapshot, payrollPreparer, payrollRun } from './schema';

export type RunRow = typeof payrollRun.$inferSelect;

/** A run as screens and other groups read it. */
export interface RunView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly payScheduleId: Id;
  readonly periodKey: string;
  readonly periodFrom: LocalDate;
  readonly periodTo: LocalDate;
  readonly cutOff: LocalDate;
  readonly paymentDate: LocalDate;
  readonly paymentDeadline: LocalDate | null;
  readonly paymentDeadlineStatus: DeadlineState;
  readonly runKind: string;
  readonly relationshipId: Id | null;
  readonly state: RunState;
  readonly revision: number;
  readonly engagement: EngagementSnapshot;
  readonly publication: PublicationState;
  readonly publicationReason: string | null;
  readonly payment: PaymentState;
  readonly paymentReason: string | null;
  readonly soleAuthority: boolean;
  readonly approvalCaseId: Id | null;
  readonly submittedAt: string | null;
  readonly approvedAt: string | null;
  readonly handedOffAt: string | null;
  readonly resultReceivedAt: string | null;
  readonly resultAcceptedAt: string | null;
  readonly closedAt: string | null;
  readonly changedSinceSubmission: readonly string[];
  readonly version: number;
}

export function runView(row: RunRow): RunView {
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    payScheduleId: row.payScheduleId,
    periodKey: row.periodKey,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    cutOff: row.cutOff,
    paymentDate: row.paymentDate,
    paymentDeadline: row.paymentDeadline,
    paymentDeadlineStatus: row.paymentDeadlineStatus,
    runKind: row.runKind,
    relationshipId: row.relationshipId,
    state: row.state,
    revision: row.revision,
    engagement: row.engagement,
    publication: row.publication,
    publicationReason: row.publicationReason,
    payment: row.payment,
    paymentReason: row.paymentReason,
    soleAuthority: row.soleAuthority,
    approvalCaseId: row.approvalCaseId,
    submittedAt: row.submittedAt,
    approvedAt: row.approvedAt,
    handedOffAt: row.handedOffAt,
    resultReceivedAt: row.resultReceivedAt,
    resultAcceptedAt: row.resultAcceptedAt,
    closedAt: row.closedAt,
    changedSinceSubmission: row.changedSinceSubmission,
    version: row.version,
  };
}

export async function findRun(ctx: OperationContext, id: Id): Promise<RunRow> {
  const [row] = await ctx.tx.select().from(payrollRun)
    .where(and(eq(payrollRun.organizationId, ctx.organization.id), eq(payrollRun.id, id)))
    .limit(1);
  if (!row) throw notFound('payroll_run');
  return row;
}

/** The run, locked for the rest of the transaction (a single-table select, as the lessons ask). */
export async function lockRun(ctx: CommandContext, id: Id): Promise<RunRow> {
  const [row] = await ctx.tx.select().from(payrollRun)
    .where(and(eq(payrollRun.organizationId, ctx.organization.id), eq(payrollRun.id, id)))
    .for('update');
  if (!row) throw notFound('payroll_run');
  return row;
}

export const runAuditSubject = (row: Pick<RunRow, 'id' | 'legalEntityId' | 'relationshipId' | 'personId'>) => ({
  kind: payrollRunKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

/**
 * Moves a run to a state with extra fields, bumping its version, and records the audit event
 * `payroll.payroll_run.<action>`. Refuses a move the lifecycle does not allow.
 */
export async function moveRun(ctx: CommandContext, row: RunRow, to: RunState, input: { action: string; reason?: string | null; set?: Partial<typeof payrollRun.$inferInsert> }): Promise<RunRow> {
  if (row.state !== to && !canMove(row.state, to)) throw refuse('domain_rule_violated', 'run_state', null, { state: row.state });
  const [updated] = await ctx.tx.update(payrollRun)
    .set({ ...input.set, state: to, version: row.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(payrollRun.organizationId, ctx.organization.id), eq(payrollRun.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: `payroll.payroll_run.${input.action}`,
    subject: runAuditSubject(row),
    ...(input.reason ? { reason: input.reason } : {}),
    changes: [{ table: payrollRun, id: row.id, fields: [{ column: payrollRun.state, from: row.state, to }, payrollRun.revision] }],
  });
  return updated!;
}

/**
 * Records that the actor did something to the run's current revision (once per act), with the
 * Person they are linked to: the approval's exclusions are Persons. Part of the caller's command,
 * whose audit event names the act.
 */
export async function markPreparer(ctx: CommandContext, row: Pick<RunRow, 'id' | 'revision'>, act: PreparerAct): Promise<void> {
  await ctx.tx.insert(payrollPreparer).values({
    organizationId: ctx.organization.id,
    runId: row.id,
    revision: row.revision,
    userId: actorId(ctx),
    personId: await linkedPersonOf(ctx),
    act,
    at: ctx.clock.now(),
  }).onConflictDoNothing();
}

/** Who prepared a revision (added or removed entries, waived findings, submitted): their users and linked Persons. */
export async function preparersOf(ctx: OperationContext, row: { readonly id: Id; readonly revision: number }): Promise<{ readonly userIds: ReadonlySet<string>; readonly personIds: readonly Id[] }> {
  const rows = await ctx.tx.select({ userId: payrollPreparer.userId, personId: payrollPreparer.personId }).from(payrollPreparer)
    .where(and(
      eq(payrollPreparer.organizationId, ctx.organization.id),
      eq(payrollPreparer.runId, row.id),
      eq(payrollPreparer.revision, row.revision),
      inArray(payrollPreparer.act, [...EXCLUDING_ACTS]),
    ));
  return {
    userIds: new Set(rows.map(item => item.userId)),
    personIds: [...new Set(rows.flatMap(item => (item.personId ? [item.personId] : [])))].sort(),
  };
}

/** The day after a run's period, the exclusive end a Period Lock takes. */
export const periodEnd = (row: Pick<RunRow, 'periodTo'>): LocalDate => LocalDate.addDays(row.periodTo, 1);

/** Copies the preparers of a run's current revision to a later one (a refusal opens it with the same entries). */
export async function carryPreparers(ctx: CommandContext, row: Pick<RunRow, 'id' | 'revision'>, revision: number): Promise<void> {
  const rows = await ctx.tx.select().from(payrollPreparer)
    .where(and(
      eq(payrollPreparer.organizationId, ctx.organization.id),
      eq(payrollPreparer.runId, row.id),
      eq(payrollPreparer.revision, row.revision),
      inArray(payrollPreparer.act, [...EXCLUDING_ACTS]),
    ));
  for (const item of rows) {
    await ctx.tx.insert(payrollPreparer).values({ organizationId: ctx.organization.id, runId: row.id, revision, userId: item.userId, personId: item.personId, act: item.act, at: item.at }).onConflictDoNothing();
  }
}

/** The Person who submitted the run's current revision, when they were linked to one. */
export async function submitterOf(ctx: OperationContext, row: Pick<RunRow, 'id' | 'revision'>): Promise<Id | null> {
  const [found] = await ctx.tx.select({ personId: payrollPreparer.personId }).from(payrollPreparer)
    .where(and(
      eq(payrollPreparer.organizationId, ctx.organization.id),
      eq(payrollPreparer.runId, row.id),
      eq(payrollPreparer.revision, row.revision),
      eq(payrollPreparer.act, 'submitted'),
    ))
    .orderBy(desc(payrollPreparer.at))
    .limit(1);
  return found?.personId ?? null;
}
