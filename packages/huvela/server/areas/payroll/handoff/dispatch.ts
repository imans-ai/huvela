/**
 * Dispatch and refusal of a Hand-off Package.
 *
 * - `recordDispatch`: how the package left (`read_link` when the processor opened it in Huvela,
 *   `download`, `outside`), to whom, when, by whom and on whose behalf. Refused while the package
 *   is still rendering, while a Period Impact is open on the run's lock (an unresolved Late Input;
 *   the `late-inputs` group works them), and while a source, the mapping or the population
 *   moved since approval (the revision backstop).
 *   Downloading proves export, not dispatch: the act is recorded explicitly. Huvela sends no mail.
 * - `recordRefusal`: the processor refused the package; the reason is recorded and the run opens
 *   revision n+1 in `open`, whose preparers include those of revision n (it carries their entries). Its lock stays until the next approval reopens it (reopening needs
 *   `huvela.payroll.reopen`, which the processor does not hold).
 *
 * Routes check `huvela.payroll.exchange` (the external processor's profile holds it).
 */
import { and, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Instant } from '../../../kernel/time';
import { pendingLateSources } from '../late-inputs/late-inputs';
import { notFound, refuse } from '../runs/errors';
import { runRefused } from '../runs/events';
import { actorId, payrollPackageKind, payrollRunKind } from '../runs/kinds';
import { payrollPeriods } from '../runs/periods';
import { type RunView, carryPreparers, findRun, lockRun, moveRun, runView } from '../runs/store';
import { type PackageView, packagesOf } from './package';
import { type DispatchChannel, payrollDispatch, payrollPackage, payrollRefusal } from './schema';

async function currentPackage(ctx: OperationContext, runId: Id, revision: number) {
  const [row] = await ctx.tx.select().from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.runId, runId), eq(payrollPackage.revision, revision)))
    .orderBy(desc(payrollPackage.renderedAt))
    .limit(1);
  return row ?? null;
}

/**
 * What moved since the run's frozen set: sources, the mapping or the population (the revision
 * backstop).
 */
export async function movedSinceApproval(ctx: OperationContext, runId: Id): Promise<string[]> {
  return [...await pendingLateSources(ctx, await findRun(ctx, runId))];
}

export interface RecordDispatchInput {
  readonly runId: Id;
  readonly channel: DispatchChannel;
  readonly recipient: string;
  readonly at?: string | null;
  readonly note?: string | null;
  /** The processor this was done for, when the analyst records it on their behalf. */
  readonly onBehalfOf?: string | null;
}

export const recordDispatch = defineCommand('payroll.recordDispatch', async (ctx, input: RecordDispatchInput): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  if (run.state !== 'approved' && run.state !== 'handed_off') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const pkg = await currentPackage(ctx, run.id, run.revision);
  if (!pkg) throw notFound('payroll_package');
  if (pkg.state !== 'ready') throw refuse('domain_rule_violated', 'package_rendering');
  if (run.lockId) {
    const open = await payrollPeriods.impacts(ctx, { state: 'open', lockId: run.lockId });
    if (open.length > 0) throw refuse('domain_rule_violated', 'late_input_pending', null, { count: open.length });
  }
  const moved = await movedSinceApproval(ctx, run.id);
  if (moved.length > 0) throw refuse('domain_rule_violated', 'moved_since_approval', null, { sources: moved.join(', ') });
  const recipient = input.recipient.trim();
  if (recipient.length === 0 || recipient.length > 160) throw refuse('invalid_input', 'recipient', ['recipient']);
  const at = input.at ? Instant.parse(input.at) : ctx.clock.now();
  const id = newId();
  await ctx.tx.insert(payrollDispatch).values({
    id,
    organizationId: ctx.organization.id,
    packageId: pkg.id,
    runId: run.id,
    channel: input.channel,
    recipient,
    at,
    note: input.note?.trim() || null,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
  });
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_package.dispatched',
    subject: { kind: payrollPackageKind, id: pkg.id, legalEntityId: run.legalEntityId },
    changes: [{ table: payrollDispatch, id, fields: [payrollDispatch.channel, payrollDispatch.recipient, payrollDispatch.at] }],
  });
  const next = run.state === 'approved'
    ? await moveRun(ctx, run, 'handed_off', { action: 'handed_off', set: { handedOffAt: at } })
    : run;
  return runView(next);
});

/** The processor refused the package: the reason is kept and the run opens its next revision. */
export const recordRefusal = defineCommand('payroll.recordRefusal', async (ctx, input: { runId: Id; reason: string; onBehalfOf?: string | null }): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  if (run.state !== 'handed_off' && run.state !== 'approved') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const reason = input.reason.trim();
  if (reason.length < 5) throw refuse('invalid_input', 'reason_required', ['reason']);
  const pkg = await currentPackage(ctx, run.id, run.revision);
  if (!pkg) throw notFound('payroll_package');
  const id = newId();
  await ctx.tx.insert(payrollRefusal).values({
    id,
    organizationId: ctx.organization.id,
    packageId: pkg.id,
    runId: run.id,
    revision: run.revision,
    reason,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    at: ctx.clock.now(),
  });
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_package.refused',
    subject: { kind: payrollPackageKind, id: pkg.id, legalEntityId: run.legalEntityId },
    changes: [{ table: payrollRefusal, id, fields: [payrollRefusal.reason] }],
  });
  // The next revision carries the entries of this one, so whoever prepared them prepared it too.
  await carryPreparers(ctx, run, run.revision + 1);
  const moved = await moveRun(ctx, run, 'open', {
    action: 'refused',
    set: { revision: run.revision + 1, approvalCaseId: null, approvedAt: null, approvedBy: null, soleAuthority: false, submittedAt: null, submittedBy: null },
  });
  await publish(ctx, runRefused, {
    subject: { kind: payrollRunKind, id: run.id },
    data: { runId: run.id, legalEntityId: run.legalEntityId, revision: run.revision, periodKey: run.periodKey, runKind: run.runKind, packageId: pkg.id },
  });
  return runView(moved);
});

export interface RunPackagesView {
  readonly runId: Id;
  readonly packages: readonly PackageView[];
  readonly refusals: readonly { readonly id: Id; readonly revision: number; readonly reason: string | null; readonly at: string; readonly recordedBy: string; readonly onBehalfOf: string | null }[];
}

/** The packages of a run with their dispatches and the processor's refusals. */
export const runPackages = defineQuery('payroll.runPackages', async (ctx, input: { runId: Id }): Promise<RunPackagesView> => {
  const run = await findRun(ctx, input.runId);
  const refusals = await ctx.tx.select().from(payrollRefusal)
    .where(and(eq(payrollRefusal.organizationId, ctx.organization.id), eq(payrollRefusal.runId, run.id)))
    .orderBy(desc(payrollRefusal.at));
  return {
    runId: run.id,
    packages: await packagesOf(ctx, run.id),
    refusals: refusals.map(row => ({ id: row.id, revision: row.revision, reason: ctx.can('huvela.payroll_financial.read') ? row.reason : null, at: row.at, recordedBy: row.recordedBy, onBehalfOf: row.onBehalfOf })),
  };
});
