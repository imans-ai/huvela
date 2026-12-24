/**
 * Results returned as documents, level 1: the processor, or the analyst on their behalf, uploads
 * the Pay Statement files of a dispatched run; each file goes through the matching queue;
 * reconciliation compares the population matched with the frozen Input Set; the result is accepted
 * once nothing is quarantined or unconfirmed and every variance is resolved.
 *
 * - `receiveResult` creates the next Result Version (one still `received` is superseded and its
 *   held files cleared) and proposes each file for the member whose Registration Number its name
 *   carries; otherwise the file is quarantined. A file is never published on a proposal alone.
 * - `confirmStatementMatch` works one file: `confirm` the proposal, `assign` a relationship of the
 *   run's Legal Entity, `quarantine`, or `dismiss` with a reason (its bytes are cleared). A bulk
 *   file cannot be split here (no PDF library in the layer): it is dismissed and the processor asked
 *   for one file per person.
 * - `decideVariance`: `accepted_from_processor` or `sent_back`, with a reason.
 * - `acceptResult` creates one `ready` Pay Statement per confirmed file; nothing reaches the Person
 *   before `publishStatements`. A correction received after acceptance becomes the next version, and
 *   accepting it supersedes the earlier version.
 * - `heldFile`: the analyst's view of a held file, audited.
 *
 * Routes: `huvela.payroll.exchange` to receive and work the queue (the external processor's profile
 * holds it), `huvela.payroll.prepare` to decide variances and accept: receiving and accepting are
 * different authorities. Writes about one Person also pass the access module.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import type { Instant } from '../../../kernel/time';
import { movedSinceApproval } from '../handoff/dispatch';
import { payrollPackage } from '../handoff/schema';
import { latestSet, setContent } from '../inputs/collect';
import { namesOf, reachableIn } from '../runs/access';
import { notFound, refuse } from '../runs/errors';
import { actorId, payrollRunKind } from '../runs/kinds';
import { type RunRow, type RunView, findRun, lockRun, moveRun, runView } from '../runs/store';
import { payrollStatement } from '../statements/schema';
import { type AcceptanceBlocker, type Member, acceptanceBlockers, defaultKind, proposalFor, wantedVariances } from './domain/matching';
import { payrollMatchKind, payrollResultKind, resultAccepted, resultReceived } from './kinds';
import { type ControlTotal, type ReturnedLine, resultPlanner } from './structured';
import {
  type MatchBasis, type MatchState, type ResultState, type StatementKind, type VarianceKind, type VarianceResolution, payrollResultFile, payrollResultVersion,
  type LineComparison, payrollResultLine, payrollStatementMatch, payrollVariance,
} from './schema';

/** The largest file accepted, as the documents kernel's limit for an upload. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 500;

type VersionRow = typeof payrollResultVersion.$inferSelect;
type MatchRow = typeof payrollStatementMatch.$inferSelect;

/** The states a run receives a result in: dispatched, already receiving, or accepted (a correction). */
const RECEIVING: readonly RunRow['state'][] = ['handed_off', 'result_received', 'result_accepted'];

const versionAuditSubject = (row: Pick<VersionRow, 'id' | 'legalEntityId'>) => ({ kind: payrollResultKind, id: row.id, legalEntityId: row.legalEntityId });

const matchAuditSubject = (row: Pick<MatchRow, 'id' | 'legalEntityId' | 'personId' | 'relationshipId'>) => ({
  kind: payrollMatchKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

/** The members of a run's frozen Input Set with their Registration Numbers, in a stable order (the demo names its files with them). */
export async function membersOf(ctx: OperationContext, run: RunRow): Promise<Member[]> {
  const set = await latestSet(ctx, run.id, ['frozen']);
  if (!set) return [];
  const { facts } = await setContent(ctx, set.id);
  const out = new Map<Id, Member>();
  for (const fact of facts) {
    const number = fact.factType === 'people.employment' && typeof fact.detail.registrationNumber === 'string' ? fact.detail.registrationNumber : null;
    const current = out.get(fact.relationshipId);
    out.set(fact.relationshipId, { relationshipId: fact.relationshipId, personId: fact.personId, registrationNumber: current?.registrationNumber ?? number });
  }
  return [...out.values()].sort((a, b) => a.relationshipId.localeCompare(b.relationshipId));
}

async function versionsOf(ctx: OperationContext, runId: Id): Promise<VersionRow[]> {
  return ctx.tx.select().from(payrollResultVersion)
    .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.runId, runId)))
    .orderBy(desc(payrollResultVersion.number));
}

async function clearFiles(ctx: CommandContext, where: { versionId?: Id; fileId?: Id }): Promise<void> {
  await ctx.tx.update(payrollResultFile)
    .set({ content: null, clearedAt: ctx.clock.now() })
    .where(and(
      eq(payrollResultFile.organizationId, ctx.organization.id),
      where.versionId ? eq(payrollResultFile.resultVersionId, where.versionId) : undefined,
      where.fileId ? eq(payrollResultFile.id, where.fileId) : undefined,
    ));
}

/** Brings a version's variances in line with its matches: a variance whose cause is gone is removed, a new one is opened. */
async function reconcile(ctx: CommandContext, run: RunRow, version: VersionRow): Promise<void> {
  if (version.level === 2) return;
  const members = await membersOf(ctx, run);
  const matches = await ctx.tx.select().from(payrollStatementMatch)
    .where(and(
      eq(payrollStatementMatch.organizationId, ctx.organization.id),
      eq(payrollStatementMatch.resultVersionId, version.id),
      inArray(payrollStatementMatch.state, ['proposed', 'confirmed']),
    ));
  const matched = matches.flatMap(match => (match.relationshipId && match.personId ? [{ relationshipId: match.relationshipId, personId: match.personId }] : []));
  const wanted = wantedVariances(members, matched);
  const existing = await ctx.tx.select().from(payrollVariance)
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.resultVersionId, version.id)));
  for (const row of existing) {
    if (wanted.some(item => item.kind === row.kind && item.relationshipId === row.relationshipId)) continue;
    await ctx.tx.delete(payrollVariance).where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.id, row.id)));
  }
  for (const item of wanted) {
    if (existing.some(row => row.kind === item.kind && row.relationshipId === item.relationshipId)) continue;
    await ctx.tx.insert(payrollVariance).values({
      organizationId: ctx.organization.id,
      resultVersionId: version.id,
      runId: run.id,
      legalEntityId: run.legalEntityId,
      kind: item.kind,
      relationshipId: item.relationshipId as Id,
      personId: item.personId as Id,
    });
  }
}

async function blockersOf(ctx: OperationContext, versionId: Id): Promise<AcceptanceBlocker[]> {
  const matches = await ctx.tx.select({ state: payrollStatementMatch.state }).from(payrollStatementMatch)
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.resultVersionId, versionId)));
  const variances = await ctx.tx.select({ resolution: payrollVariance.resolution }).from(payrollVariance)
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.resultVersionId, versionId)));
  return acceptanceBlockers({ matches: matches.map(row => row.state), variances: variances.map(row => row.resolution) });
}

const runEventData = (run: RunRow, resultVersionId: Id) => ({
  runId: run.id,
  legalEntityId: run.legalEntityId,
  revision: run.revision,
  periodKey: run.periodKey,
  runKind: run.runKind,
  resultVersionId,
});

export interface ReceivedFile {
  readonly name: string;
  /** The PDF, in base64. */
  readonly content: string;
  /** Default: the run's kind of statement (a payslip for a regular run). */
  readonly kind?: StatementKind | null;
}

export interface ReceiveResultInput {
  readonly runId: Id;
  /** One file per person, named with the person's Registration Number. */
  readonly files?: readonly ReceivedFile[];
  /** A structured return answers the exact dispatched package, not just a period. */
  readonly structured?: { readonly packageId: Id; readonly lines: readonly ReturnedLine[]; readonly totals?: readonly ControlTotal[]; readonly importRunId?: Id };
  readonly note?: string | null;
  /** The processor this was done for, when the analyst uploads on their behalf. */
  readonly onBehalfOf?: string | null;
}

export interface ReceiveResultView {
  readonly resultVersionId: Id;
  readonly number: number;
  readonly proposed: number;
  readonly quarantined: number;
}

/** Receives a level-1 result for the run's dispatched package as its next Result Version. */
export const receiveResult = defineCommand('payroll.receiveResult', async (ctx, input: ReceiveResultInput): Promise<ReceiveResultView> => {
  const run = await lockRun(ctx, input.runId);
  if (!RECEIVING.includes(run.state)) throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  if ((!input.structured && !input.files?.length) || (input.files?.length ?? 0) > MAX_FILES) throw refuse('invalid_input', 'files', ['files']);
  const files = (input.files ?? []).map((file) => {
    const bytes = Buffer.from(file.content, 'base64');
    if (bytes.length === 0 || bytes.length > MAX_BYTES) throw refuse('invalid_input', 'file_size', ['files']);
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw refuse('invalid_input', 'file_type', ['files']);
    return { name: file.name.trim().slice(0, 120) || 'statement.pdf', bytes, kind: file.kind ?? defaultKind(run.runKind) };
  });
  const [pkg] = await ctx.tx.select({ id: payrollPackage.id, inputSetId: payrollPackage.inputSetId }).from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.runId, run.id), eq(payrollPackage.revision, run.revision)))
    .limit(1);
  if (!pkg) throw notFound('payroll_package');
  const structured = input.structured;
  if (!structured && (await setContent(ctx, pkg.inputSetId)).lines.some(line => line.derivation.kind === 'benefit_difference')) {
    throw refuse('domain_rule_violated', 'benefit_difference_structured_result');
  }
  if (structured && structured.packageId !== pkg.id) throw refuse('domain_rule_violated', 'result_package');
  if (structured && (!structured.lines.length || structured.lines.length > 10000)) throw refuse('invalid_input', 'result_values', ['lines']);
  const plan = structured ? await resultPlanner(ctx, run, pkg.inputSetId) : null;
  const lines = plan && structured ? structured.lines.map(plan.resolve) : [];
  const reconciled = plan && structured ? plan.reconcile(lines, structured.totals ?? []) : [];
  if (plan && structured) {
    const checked = new Set<string>();
    const totalSubjects = structured.totals?.map((total) => {
      const row = lines.find(line => line.relationshipId === plan.memberFor(total.registrationNumber).relationshipId);
      if (!row) throw refuse('invalid_input', 'result_values', ['totals']);
      return { ...row, restricted: true };
    }) ?? [];
    for (const line of [...lines, ...reconciled, ...totalSubjects]) {
      const key = `${line.relationshipId}:${line.restricted}`;
      if (checked.has(key)) continue;
      await plan.authorizeLine(line, 'huvela.payroll.exchange');
      checked.add(key);
    }
  }
  const previous = await versionsOf(ctx, run.id);
  for (const row of previous.filter(item => item.state === 'received')) {
    await ctx.tx.update(payrollResultVersion)
      .set({ state: 'superseded', version: row.version + 1 })
      .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.id, row.id)));
    await clearFiles(ctx, { versionId: row.id });
    await recordAuditEvent(ctx, {
      action: 'payroll.payroll_result.superseded',
      subject: versionAuditSubject(row),
      changes: [{ table: payrollResultVersion, id: row.id, fields: [{ column: payrollResultVersion.state, from: 'received', to: 'superseded' }] }],
    });
  }
  const [version] = await ctx.tx.insert(payrollResultVersion).values({
    id: newId(),
    organizationId: ctx.organization.id,
    runId: run.id,
    packageId: pkg.id,
    legalEntityId: run.legalEntityId,
    number: (previous[0]?.number ?? 0) + 1,
    level: structured ? 2 : 1,
    mappingVersion: plan?.mappingVersion ?? null,
    importRunId: structured?.importRunId ?? null,
    state: 'received',
    receivedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    receivedAt: ctx.clock.now(),
    note: input.note?.trim() || null,
  }).returning();
  const created = version!;
  const resultRows = lines.length
    ? await ctx.tx.insert(payrollResultLine).values(lines.map(line => ({
        organizationId: ctx.organization.id, resultVersionId: created.id, legalEntityId: run.legalEntityId,
        personId: line.personId, relationshipId: line.relationshipId, elementId: line.elementId, elementClass: line.elementClass,
        financial: line.restricted ? null : line.values, restricted: line.restricted ? line.values : null,
      }))).returning({ id: payrollResultLine.id })
    : [];
  const varianceRows = reconciled.length
    ? await ctx.tx.insert(payrollVariance).values(reconciled.map(row => ({
        organizationId: ctx.organization.id, resultVersionId: created.id, runId: run.id, legalEntityId: run.legalEntityId,
        personId: row.personId, relationshipId: row.relationshipId, kind: row.kind, mustReplace: row.mustReplace ? 1 : 0,
        financial: row.restricted ? null : row.comparison, restricted: row.restricted ? row.comparison : null,
      }))).returning({ id: payrollVariance.id })
    : [];
  const members = await membersOf(ctx, run);
  let proposed = 0;
  let quarantined = 0;
  const heldIds: Id[] = [];
  for (const file of files) {
    const [held] = await ctx.tx.insert(payrollResultFile).values({
      id: newId(),
      organizationId: ctx.organization.id,
      resultVersionId: created.id,
      runId: run.id,
      legalEntityId: run.legalEntityId,
      fileName: file.name,
      sizeBytes: file.bytes.length,
      sha256: createHash('sha256').update(file.bytes).digest('hex'),
      content: file.bytes.toString('base64'),
    }).returning({ id: payrollResultFile.id });
    heldIds.push(held!.id);
    const proposal = proposalFor(file.name, members);
    const member = 'member' in proposal ? proposal.member : null;
    if (member) proposed += 1;
    else quarantined += 1;
    const basis: MatchBasis = member ? { rule: 'registration_number_in_file_name', registrationNumber: member.registrationNumber } : { rule: 'none', registrationNumber: null };
    await ctx.tx.insert(payrollStatementMatch).values({
      organizationId: ctx.organization.id,
      resultVersionId: created.id,
      fileId: held!.id,
      runId: run.id,
      legalEntityId: run.legalEntityId,
      relationshipId: member ? member.relationshipId as Id : null,
      personId: member ? member.personId as Id : null,
      kind: file.kind,
      basis,
      state: member ? 'proposed' : 'quarantined',
      reason: 'quarantine' in proposal ? proposal.quarantine : null,
    });
  }
  await reconcile(ctx, run, created);
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_result.received',
    subject: versionAuditSubject(created),
    changes: [
      { table: payrollResultVersion, id: created.id, fields: [{ column: payrollResultVersion.number, to: created.number }, { column: payrollResultVersion.state, to: 'received' }] },
      ...heldIds.map(id => ({ table: payrollResultFile, id, fields: [payrollResultFile.sha256, payrollResultFile.sizeBytes] })),
      ...resultRows.map(({ id }) => ({ table: payrollResultLine, id, fields: [payrollResultLine.resultVersionId] })),
      ...varianceRows.map(({ id }) => ({ table: payrollVariance, id, fields: [payrollVariance.resultVersionId] })),
    ],
  });
  if (run.state !== 'result_received') await moveRun(ctx, run, 'result_received', { action: 'result_received', set: { resultReceivedAt: ctx.clock.now() } });
  await publish(ctx, resultReceived, { subject: { kind: payrollRunKind, id: run.id }, data: runEventData(run, created.id) });
  return { resultVersionId: created.id, number: created.number, proposed, quarantined };
});

export type MatchAction = 'confirm' | 'assign' | 'quarantine' | 'dismiss';

export interface DecideMatchInput {
  readonly matchId: Id;
  /** `confirm` the proposal, `assign` a relationship (with `relationshipId`), `quarantine`, or `dismiss` the file with a reason. */
  readonly action: MatchAction;
  readonly relationshipId?: Id | null;
  /** Another statement kind than the one proposed. */
  readonly kind?: StatementKind | null;
  readonly reason?: string | null;
}

/** Works one file of the matching queue of the run's open Result Version (send the match's version last read). */
export const confirmStatementMatch = defineCommand('payroll.confirmStatementMatch', async (ctx, input: DecideMatchInput): Promise<{ id: Id; state: MatchState }> => {
  const [match] = await ctx.tx.select().from(payrollStatementMatch)
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.id, input.matchId)))
    .for('update');
  if (!match) throw notFound('payroll_statement_match');
  ctx.expectVersion(match.version);
  const run = await lockRun(ctx, match.runId);
  const [version] = await ctx.tx.select().from(payrollResultVersion)
    .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.id, match.resultVersionId)))
    .limit(1);
  if (!version || version.state !== 'received') throw refuse('domain_rule_violated', 'result_not_open');
  if (match.state === 'confirmed' || match.state === 'dismissed') throw refuse('domain_rule_violated', 'match_decided');
  const reason = input.reason?.trim() || null;
  const kind = input.kind ?? match.kind;
  let relationshipId = match.relationshipId;
  let personId = match.personId;
  let basis = match.basis;
  let state: MatchState;
  if (input.action === 'assign') {
    if (!input.relationshipId) throw refuse('invalid_input', 'relationship_required', ['relationshipId']);
    const found = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
    if (!found || found.legalEntityId !== run.legalEntityId) throw refuse('domain_rule_violated', 'relationship_other_entity', ['relationshipId']);
    relationshipId = found.relationshipId;
    personId = found.personId;
    basis = { rule: 'assigned_by_person', registrationNumber: null };
    state = 'confirmed';
  }
  else if (input.action === 'confirm') {
    if (!relationshipId) throw refuse('domain_rule_violated', 'nothing_to_confirm');
    state = 'confirmed';
  }
  else if (input.action === 'quarantine') {
    state = 'quarantined';
  }
  else {
    if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
    state = 'dismissed';
  }
  if (state === 'confirmed' && relationshipId && personId) {
    await authorize(ctx, { capability: 'huvela.payroll.exchange', subject: { personId, relationshipId, legalEntityId: run.legalEntityId }, classes: ['payroll_financial'] });
    const taken = await ctx.tx.select({ id: payrollStatementMatch.id }).from(payrollStatementMatch)
      .where(and(
        eq(payrollStatementMatch.organizationId, ctx.organization.id),
        eq(payrollStatementMatch.resultVersionId, match.resultVersionId),
        eq(payrollStatementMatch.state, 'confirmed'),
        eq(payrollStatementMatch.relationshipId, relationshipId),
        eq(payrollStatementMatch.kind, kind),
        ne(payrollStatementMatch.id, match.id),
      ));
    if (taken.length > 0) throw refuse('domain_rule_violated', 'statement_already_matched', ['relationshipId']);
  }
  const confirmed = state === 'confirmed';
  const next = {
    state,
    relationshipId: confirmed ? relationshipId : null,
    personId: confirmed ? personId : null,
    kind,
    basis: confirmed ? basis : { rule: 'none' as const, registrationNumber: null },
    reason: state === 'quarantined' ? (reason ?? 'sent_to_quarantine') : reason,
    decidedBy: actorId(ctx),
    decidedAt: ctx.clock.now(),
    version: match.version + 1,
  };
  await ctx.tx.update(payrollStatementMatch).set(next)
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.id, match.id)));
  if (state === 'dismissed') await clearFiles(ctx, { fileId: match.fileId });
  await reconcile(ctx, run, version);
  await recordAuditEvent(ctx, {
    action: `payroll.payroll_statement_match.${state}`,
    subject: matchAuditSubject({ ...match, relationshipId: next.relationshipId ?? match.relationshipId, personId: next.personId ?? match.personId }),
    ...(reason ? { reason } : {}),
    changes: [{ table: payrollStatementMatch, id: match.id, fields: [{ column: payrollStatementMatch.state, from: match.state, to: state }, payrollStatementMatch.relationshipId, payrollStatementMatch.kind] }],
  });
  return { id: match.id, state };
});

/** Resolves a variance: `accepted_from_processor` with a reason, or `sent_back` to the processor. */
export const decideVariance = defineCommand('payroll.decideVariance', async (ctx, input: { varianceId: Id; resolution: VarianceResolution; reason: string }): Promise<{ id: Id }> => {
  const [anchor] = await ctx.tx.select({ runId: payrollVariance.runId }).from(payrollVariance)
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.id, input.varianceId)));
  if (!anchor) throw notFound('payroll_variance');
  await lockRun(ctx, anchor.runId);
  const [row] = await ctx.tx.select().from(payrollVariance)
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.id, input.varianceId)))
    .for('update');
  if (!row) throw notFound('payroll_variance');
  ctx.expectVersion(row.version);
  const [version] = await ctx.tx.select({ state: payrollResultVersion.state }).from(payrollResultVersion)
    .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.id, row.resultVersionId)))
    .limit(1);
  if (version?.state !== 'received') throw refuse('domain_rule_violated', 'result_not_open');
  const reason = input.reason.trim();
  if (reason.length < 3) throw refuse('invalid_input', 'reason_required', ['reason']);
  await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: [row.restricted ? 'payroll_restricted' : 'payroll_financial'] });
  if (row.mustReplace && input.resolution === 'accepted_from_processor') throw refuse('domain_rule_violated', 'result_replacement_required');
  await ctx.tx.update(payrollVariance)
    .set({ resolution: input.resolution, reason, decidedBy: actorId(ctx), decidedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), eq(payrollVariance.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_variance.decided',
    subject: { kind: payrollResultKind, id: row.resultVersionId, legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
    changes: [{ table: payrollVariance, id: row.id, fields: [{ column: payrollVariance.resolution, from: row.resolution, to: input.resolution }, payrollVariance.reason] }],
  });
  return { id: row.id };
});

/**
 * Accepts the run's open Result Version (send the run's version last read): refused while a file is
 * quarantined or unconfirmed, a variance is open or sent back, or a source moved since approval.
 * Each confirmed file becomes a `ready` Pay Statement; an earlier accepted version is superseded
 * and its statements that were never published with it.
 */
export const acceptResult = defineCommand('payroll.acceptResult', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  if (run.state !== 'result_received') throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  const versions = await versionsOf(ctx, run.id);
  const open = versions.find(item => item.state === 'received');
  if (!open) throw notFound('payroll_result_version');
  if (open.level === 2) {
    const lines = await ctx.tx.select().from(payrollResultLine)
      .where(and(eq(payrollResultLine.organizationId, ctx.organization.id), eq(payrollResultLine.resultVersionId, open.id)));
    const checked = new Set<string>();
    for (const line of lines) {
      const key = `${line.relationshipId}:${Boolean(line.restricted)}`;
      if (checked.has(key)) continue;
      await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: { personId: line.personId, relationshipId: line.relationshipId, legalEntityId: run.legalEntityId },
        classes: [line.restricted ? 'payroll_restricted' : 'payroll_financial'] });
      checked.add(key);
    }
  }
  const [blocker] = await blockersOf(ctx, open.id);
  if (blocker) throw refuse('domain_rule_violated', blocker);
  const moved = await movedSinceApproval(ctx, run.id);
  if (moved.length > 0) throw refuse('domain_rule_violated', 'moved_since_approval', null, { sources: moved.join(', ') });
  for (const earlier of versions.filter(item => item.state === 'accepted')) {
    await ctx.tx.update(payrollResultVersion).set({ state: 'superseded', version: earlier.version + 1 })
      .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.id, earlier.id)));
    await ctx.tx.update(payrollStatement).set({ state: 'superseded' })
      .where(and(eq(payrollStatement.organizationId, ctx.organization.id), eq(payrollStatement.resultVersionId, earlier.id), inArray(payrollStatement.state, ['ready', 'withheld'])));
    await clearFiles(ctx, { versionId: earlier.id });
    await recordAuditEvent(ctx, {
      action: 'payroll.payroll_result.superseded',
      subject: versionAuditSubject(earlier),
      changes: [{ table: payrollResultVersion, id: earlier.id, fields: [{ column: payrollResultVersion.state, from: 'accepted', to: 'superseded' }] }],
    });
  }
  await ctx.tx.update(payrollResultVersion)
    .set({ state: 'accepted', acceptedBy: actorId(ctx), acceptedAt: ctx.clock.now(), version: open.version + 1 })
    .where(and(eq(payrollResultVersion.organizationId, ctx.organization.id), eq(payrollResultVersion.id, open.id)));
  const confirmed = await ctx.tx.select().from(payrollStatementMatch)
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.resultVersionId, open.id), eq(payrollStatementMatch.state, 'confirmed')));
  for (const match of confirmed) {
    if (!match.relationshipId || !match.personId) continue;
    await ctx.tx.insert(payrollStatement).values({
      organizationId: ctx.organization.id,
      runId: run.id,
      resultVersionId: open.id,
      matchId: match.id,
      relationshipId: match.relationshipId,
      personId: match.personId,
      legalEntityId: run.legalEntityId,
      kind: match.kind,
      periodKey: run.periodKey,
      state: 'ready',
    });
  }
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_result.accepted',
    subject: versionAuditSubject(open),
    changes: [{ table: payrollResultVersion, id: open.id, fields: [{ column: payrollResultVersion.state, from: 'received', to: 'accepted' }] }],
  });
  const publication = run.publication === 'waived' ? 'waived' : confirmed.length > 0 ? 'not_started' : run.publication;
  const next = await moveRun(ctx, run, 'result_accepted', {
    action: 'result_accepted',
    set: { resultAcceptedAt: ctx.clock.now(), resultAcceptedBy: actorId(ctx), publication },
  });
  await publish(ctx, resultAccepted, { subject: { kind: payrollRunKind, id: run.id }, data: runEventData(run, open.id) });
  return runView(next);
});

// ---------------------------------------------------------------------------------------------
// Reads

export interface MatchView {
  readonly id: Id;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly kind: StatementKind;
  readonly state: MatchState;
  /** `no_match`, `ambiguous` or `sent_to_quarantine` for a quarantined file; the person's reason for a dismissed one. */
  readonly reason: string | null;
  /** What the proposal rests on. */
  readonly basis: MatchBasis;
  readonly relationshipId: Id | null;
  readonly personName: string | null;
  /** Matched to someone outside the viewer's access: no person is shown. */
  readonly restricted: boolean;
  /** The bytes were cleared (published or dismissed). */
  readonly cleared: boolean;
  readonly version: number;
}

export interface VarianceView {
  readonly id: Id;
  readonly kind: VarianceKind;
  readonly relationshipId: Id | null;
  readonly personName: string | null;
  readonly restricted: boolean;
  readonly resolution: VarianceResolution | null;
  readonly reason: string | null;
  readonly decidedBy: string | null;
  readonly version: number;
  readonly comparison?: LineComparison;
  readonly mustReplace?: boolean;
}

export interface ResultVersionView {
  readonly id: Id;
  readonly number: number;
  readonly level: number;
  readonly state: ResultState;
  readonly receivedAt: Instant;
  readonly receivedBy: string;
  readonly onBehalfOf: string | null;
  readonly note: string | null;
  readonly acceptedAt: Instant | null;
  readonly matches: readonly MatchView[];
  readonly variances: readonly VarianceView[];
  readonly blockers: readonly AcceptanceBlocker[];
  /** Level 1 without control totals: the amount comparison is unavailable, never zero. */
  readonly amountComparison: 'unavailable' | 'structured';
}

/**
 * The Result Versions of a run, newest first, with the matching queue and the variances. A file or
 * variance about someone outside the viewer's population under `huvela.payroll.view` shows without
 * the person; nothing of a file's content is returned.
 */
export const runResults = defineQuery('payroll.runResults', async (ctx, input: { runId: Id }): Promise<readonly ResultVersionView[]> => {
  const run = await findRun(ctx, input.runId);
  const versions = await versionsOf(ctx, run.id);
  if (versions.length === 0) return [];
  const ids = versions.map(version => version.id);
  const matches = await ctx.tx.select({ match: payrollStatementMatch, fileName: payrollResultFile.fileName, sizeBytes: payrollResultFile.sizeBytes, clearedAt: payrollResultFile.clearedAt })
    .from(payrollStatementMatch)
    .innerJoin(payrollResultFile, and(eq(payrollResultFile.organizationId, payrollStatementMatch.organizationId), eq(payrollResultFile.id, payrollStatementMatch.fileId)))
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), inArray(payrollStatementMatch.resultVersionId, ids)))
    .orderBy(asc(payrollResultFile.fileName));
  const variances = await ctx.tx.select().from(payrollVariance)
    .where(and(eq(payrollVariance.organizationId, ctx.organization.id), inArray(payrollVariance.resultVersionId, versions.filter(item => item.level === 1).map(item => item.id))))
    .orderBy(asc(payrollVariance.kind));
  const structured = await readWithAccess(ctx, {
    capability: 'huvela.payroll.view', subjectKind: payrollResultKind, tables: [payrollVariance],
    subject: { person: payrollVariance.personId, relationship: payrollVariance.relationshipId, legalEntity: payrollVariance.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: payrollVariance.id, resultVersionId: payrollVariance.resultVersionId,
      personId: payrollVariance.personId, relationshipId: payrollVariance.relationshipId, kind: payrollVariance.kind,
      financial: payrollVariance.financial, restricted: payrollVariance.restricted, resolution: payrollVariance.resolution,
      version: payrollVariance.version, mustReplace: payrollVariance.mustReplace, reason: payrollVariance.reason, decidedBy: payrollVariance.decidedBy,
    }).from(payrollVariance).where(and(where, eq(payrollVariance.organizationId, ctx.organization.id),
      inArray(payrollVariance.resultVersionId, versions.filter(item => item.level === 2).map(item => item.id)))).orderBy(asc(payrollVariance.kind)),
  });
  const frozen = await latestSet(ctx, run.id, ['frozen']);
  const reachable = await reachableIn(ctx, frozen?.id ?? null);
  const visible = (relationshipId: Id | null): relationshipId is Id => relationshipId !== null && reachable.has(relationshipId);
  const names = await namesOf(ctx, [
    ...matches.flatMap(item => (visible(item.match.relationshipId) && item.match.personId ? [item.match.personId] : [])),
    ...variances.flatMap(item => (visible(item.relationshipId) ? [item.personId] : [])),
    ...structured.flatMap(item => (item.personId && (item.financial || item.restricted) ? [item.personId] : [])),
  ]);
  const out: ResultVersionView[] = [];
  for (const version of versions) {
    out.push({
      id: version.id,
      number: version.number,
      level: version.level,
      state: version.state,
      receivedAt: version.receivedAt,
      receivedBy: version.receivedBy,
      onBehalfOf: version.onBehalfOf,
      note: version.note,
      acceptedAt: version.acceptedAt,
      matches: matches.filter(item => item.match.resultVersionId === version.id).map(({ match, fileName, sizeBytes, clearedAt }) => {
        const shown = visible(match.relationshipId);
        return {
          id: match.id,
          fileName,
          sizeBytes,
          kind: match.kind,
          state: match.state,
          reason: match.reason,
          basis: shown ? match.basis : { rule: match.basis.rule, registrationNumber: null },
          relationshipId: shown ? match.relationshipId : null,
          personName: shown && match.personId ? names.get(match.personId) ?? null : null,
          restricted: match.relationshipId !== null && !shown,
          cleared: clearedAt !== null,
          version: match.version,
        };
      }),
      variances: version.level === 2
        ? structured.flatMap((item) => {
            const comparison = item.restricted ?? item.financial;
            if (!comparison || item.resultVersionId !== version.id || !item.kind || item.version === undefined) return [];
            return [{ id: item.id, kind: item.kind, relationshipId: item.relationshipId ?? null, personName: item.personId ? names.get(item.personId) ?? null : null,
              restricted: false, resolution: item.resolution ?? null, reason: item.reason ?? null, decidedBy: item.decidedBy ?? null,
              version: item.version, comparison, mustReplace: Boolean(item.mustReplace) }];
          })
        : variances.filter(item => item.resultVersionId === version.id).map((item) => {
            const shown = visible(item.relationshipId);
            return {
              id: item.id,
              kind: item.kind,
              relationshipId: shown ? item.relationshipId : null,
              personName: shown ? names.get(item.personId) ?? null : null,
              restricted: !shown,
              resolution: item.resolution,
              reason: shown ? item.reason : null,
              decidedBy: item.decidedBy,
              version: item.version,
            };
          }),
      blockers: version.state === 'received' ? await blockersOf(ctx, version.id) : [],
      amountComparison: version.level === 2 ? 'structured' : 'unavailable',
    });
  }
  return out;
});

/**
 * Opens a held file for the person working the queue, as base64 (a command: the read is audited).
 * A file matched to a person is authorised through the access module; a quarantined one needs
 * only the route's `huvela.payroll.exchange`, since it names nobody yet.
 */
export const heldFile = defineCommand('payroll.heldFile', async (ctx, input: { matchId: Id }): Promise<{ name: string; content: string }> => {
  const [row] = await ctx.tx.select({ match: payrollStatementMatch, file: payrollResultFile })
    .from(payrollStatementMatch)
    .innerJoin(payrollResultFile, and(eq(payrollResultFile.organizationId, payrollStatementMatch.organizationId), eq(payrollResultFile.id, payrollStatementMatch.fileId)))
    .where(and(eq(payrollStatementMatch.organizationId, ctx.organization.id), eq(payrollStatementMatch.id, input.matchId)))
    .limit(1);
  if (!row || row.file.content === null) throw notFound('payroll_statement_match');
  if (row.match.relationshipId && row.match.personId) {
    await authorize(ctx, { capability: 'huvela.payroll.exchange', subject: { personId: row.match.personId, relationshipId: row.match.relationshipId, legalEntityId: row.match.legalEntityId }, classes: ['payroll_financial'] });
  }
  await recordAuditEvent(ctx, { action: 'payroll.payroll_result_file.read', subject: matchAuditSubject(row.match) });
  return { name: row.file.fileName, content: row.file.content };
});
