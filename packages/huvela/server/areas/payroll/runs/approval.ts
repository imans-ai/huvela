/**
 * The Request Type `payroll.run_approval` and its effect (ADR 0052).
 *
 * Subject: the run, anchored on its Legal Entity only, with no member relationships (a case about
 * a run must not exclude everyone on the payroll as approver, and derives no exclusion from them).
 * One stage of holders of the payroll approver reference profile (`payroll.payroll_approver`,
 * carrying `huvela.payroll.approve`) whose Grant carries `payroll_financial` for the Legal Entity;
 * the administrator is the fallback; the sole-authority exception is allowed, recorded and marked
 * on the run. The Request Type declares `excludedPersons`: everyone who prepared the revision
 * (added or removed entries, waived findings, submitted it), so the approvals kernel never seats
 * them and refuses their decision at every step.
 *
 * The approval effect is one business operation in the deciding transaction: it pulls every source
 * again and compares with the candidate set; if anything moved, the run stays in review with the
 * list of changes and a fresh candidate (a new case revision); otherwise it stores the Input Set
 * with the findings snapshot, takes one Period Lock over its readings and watched streams, fixes
 * the Hand-off Package's identity and content hash, and schedules its rendering.
 */
import { and, eq } from 'drizzle-orm';
import { type CaseSubject, type Resolution, caseTrail, defineRequestType, openCase } from '../../../kernel/approvals';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { PAYROLL_APPROVER_PROFILE } from '../../pay';
import { latestSet, movedSources, pull, scopeOf, storeSet } from '../inputs/collect';
import { inputSources } from '../inputs/ports';
import { payrollInputSet } from '../inputs/schema';
import { evaluateFindings } from '../findings/findings';
import { fixPackage } from '../handoff/package';
import { refuse } from './errors';
import { runApproved } from './events';
import { RUN_APPROVAL_REQUEST, payrollRunKind, runPage } from './kinds';
import { INPUTS_LOCK, payrollPeriods } from './periods';
import { type RunRow, lockRun, moveRun, periodEnd, preparersOf, submitterOf } from './store';

/** The case revision of a run revision and its candidate set. */
export const caseRevisionOf = (run: Pick<RunRow, 'revision'>, hash: string): string => `${run.revision}:${hash.slice(0, 16)}`;

/** The run revision a case revision names. */
const runRevisionOf = (revision: string): number | null => {
  const value = Number.parseInt(revision.split(':')[0] ?? '', 10);
  return Number.isSafeInteger(value) ? value : null;
};

/** The case subject of a run: its Legal Entity, never its people. */
export const caseSubjectOf = (run: Pick<RunRow, 'id' | 'legalEntityId'>): CaseSubject => ({ kind: payrollRunKind, id: run.id, legalEntityId: run.legalEntityId });

/**
 * Opens (or amends) the run's Approval Case for a candidate set; `null` when no route can be
 * resolved. The requester is the actor, or the Person named (the submitter, when the approval
 * effect opens the next case in the approver's transaction).
 */
export async function openApproval(ctx: CommandContext, run: RunRow, hash: string, requesterPersonId?: Id): Promise<Id | null> {
  const opened = await openCase(ctx, {
    requestType: RUN_APPROVAL_REQUEST,
    subject: caseSubjectOf(run),
    revision: caseRevisionOf(run, hash),
    facts: { legal_entity: run.legalEntityId, run_kind: run.runKind },
    ...(requesterPersonId ? { requesterPersonId } : {}),
  });
  return opened.status === 'not_coverable' ? null : opened.caseId;
}

/** The persons who may never decide a case about this revision: its preparers. */
async function excludedPersons(ctx: OperationContext, input: { readonly subject: CaseSubject; readonly revision: string }): Promise<readonly Id[]> {
  const revision = runRevisionOf(input.revision);
  if (revision === null) return [];
  return (await preparersOf(ctx, { id: input.subject.id, revision })).personIds;
}

/** Whether the decision that resolved the case was taken under the sole-authority exception. */
async function underSoleAuthority(ctx: CommandContext, caseId: Id): Promise<boolean> {
  try {
    const trail = await caseTrail(ctx, { caseId });
    return trail.decisions.filter(item => !item.superseded).at(-1)?.actedAs === 'sole_authority';
  }
  catch (error) {
    if (HuvelaError.is(error)) return false;
    throw error;
  }
}

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const run = await lockRun(ctx, resolution.subject.id);
  if (run.state !== 'in_review' || run.approvalCaseId !== resolution.caseId) return;
  if (resolution.state !== 'approved') {
    // Rejected, returned, withdrawn, expired or cancelled: the run goes back to its preparers.
    await ctx.tx.update(payrollInputSet)
      .set({ state: 'discarded' })
      .where(and(eq(payrollInputSet.organizationId, ctx.organization.id), eq(payrollInputSet.runId, run.id), eq(payrollInputSet.state, 'candidate')));
    await moveRun(ctx, run, 'open', { action: resolution.state === 'rejected' ? 'rejected' : 'returned', set: { approvalCaseId: null } });
    return;
  }
  // The deciding transaction's actor is whoever decided.
  await approveRevision(ctx, run.id, { soleAuthority: await underSoleAuthority(ctx, resolution.caseId) });
}

/**
 * The approval of a run revision in review (the case's effect; the demo calls it for a run approved
 * before the story starts). Returns `approved`, or `changed` when a source moved since submission:
 * the run then stays in review with a fresh candidate and a new case revision (or goes back to
 * `open` when no route resolves), listing what moved.
 */
export async function approveRevision(ctx: CommandContext, runId: Id, input: { soleAuthority: boolean }): Promise<'approved' | 'changed'> {
  const run = await lockRun(ctx, runId);
  if (run.state !== 'in_review') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const candidate = await latestSet(ctx, run.id, ['candidate']);
  if (!candidate) throw refuse('domain_rule_violated', 'no_candidate');
  const fresh = await pull(ctx, run);
  const moved = movedSources(fresh, candidate);
  if (moved.length > 0) {
    // The next case is the submitter's request, never the approver's; a submitter linked to no
    // Person cannot be named, so the run goes back to them open, with what moved.
    const submitter = await submitterOf(ctx, run);
    if (!submitter) {
      await storeSet(ctx, run, fresh, 'working');
      await moveRun(ctx, run, 'open', { action: 'approval_voided', reason: moved.join(', '), set: { changedSinceSubmission: moved, approvalCaseId: null } });
      return 'changed';
    }
    await storeSet(ctx, run, fresh, 'candidate');
    const caseId = await openApproval(ctx, run, fresh.hash, submitter);
    await moveRun(ctx, run, caseId ? 'in_review' : 'open', { action: 'approval_voided', reason: moved.join(', '), set: { changedSinceSubmission: moved, approvalCaseId: caseId } });
    return 'changed';
  }
  const findings = await evaluateFindings(ctx, run, candidate);
  const blocking = findings.filter(item => item.blocking).map(item => item.key);
  if (blocking.length > 0) {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.payroll.errors.blocking_findings', params: { count: blocking.length }, message: 'payroll: blocking findings', details: { rule: 'blocking_findings', findings: blocking } });
  }
  // A revision after a refusal: the earlier revision's lock is reopened before the new one is taken.
  if (run.lockId) await payrollPeriods.reopen(ctx, { lockId: run.lockId, reason: `payroll run revision ${run.revision}` });
  const lock = await payrollPeriods.lock(ctx, {
    kind: INPUTS_LOCK,
    from: run.periodFrom,
    to: periodEnd(run),
    artifact: { kind: payrollRunKind, id: run.id },
    uses: fresh.readings,
    watches: fresh.watches,
  });
  const snapshot = findings.map(item => ({ ...item }) as Readonly<Record<string, unknown>>);
  await ctx.tx.update(payrollInputSet)
    .set({ state: 'frozen', frozenAt: ctx.clock.now(), lockId: lock.id, findings: snapshot })
    .where(and(eq(payrollInputSet.organizationId, ctx.organization.id), eq(payrollInputSet.id, candidate.id)));
  for (const source of inputSources()) {
    if (source.freeze) await source.freeze(ctx, scopeOf(run), candidate.id, fresh.facts.filter(fact => fact.source === source.id));
  }
  await fixPackage(ctx, run, candidate);
  await moveRun(ctx, run, 'approved', {
    action: 'approved',
    ...(input.soleAuthority ? { reason: 'sole authority' } : {}),
    set: { approvedAt: ctx.clock.now(), approvedBy: actorIdOf(ctx), soleAuthority: input.soleAuthority, lockId: lock.id, changedSinceSubmission: [] },
  });
  await publish(ctx, runApproved, {
    subject: { kind: payrollRunKind, id: run.id },
    data: { runId: run.id, legalEntityId: run.legalEntityId, revision: run.revision, periodKey: run.periodKey, runKind: run.runKind, lockId: lock.id },
  });
  return 'approved';
}

const actorIdOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);

export const runApprovalType = defineRequestType({
  key: RUN_APPROVAL_REQUEST,
  labelKey: 'huvela.payroll.runs.request_type',
  subjectKind: payrollRunKind,
  facts: { legal_entity: 'legal_entity', run_kind: 'code' },
  defaultRoute: {
    stages: [
      {
        key: 'payroll_approver',
        label: 'huvela.payroll.runs.stages.approver',
        approvers: [{ kind: 'profile_holders', profile: PAYROLL_APPROVER_PROFILE, dataClass: 'payroll_financial' }],
        quorum: { kind: 'any' },
        due: { amount: 2, unit: 'business_days' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  excludedPersons,
  link: subject => runPage(subject.id),
  onResolved,
});
