import { and, eq, sql } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { caseTrail, decideCase, defineRequestType, openCase } from '../../../kernel/approvals';
import type { Resolution } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type SubjectAuthorizer, storeDocumentFor, withdrawAcceptanceFor } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import type { CommandContext } from '../../../kernel/http';
import { type Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { defineStream, reportWrite } from '../../../kernel/periods';
import { Instant, LocalDate, today } from '../../../kernel/time';
import { derivePlacement } from '../calibration/decisions';
import { performanceCalibrationSession, performanceTalentPlacement } from '../calibration/schema';
import { performanceCycle, performanceReview } from '../cycles/schema';
import { PERFORMANCE_PARTICIPATE, notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import { CONTEST_WINDOW_DAYS, authorizeSelf, lockReview, readReview } from './access';
import { reviewContext } from './context';
import { contestDecided, contestOpened, resultSuperseded } from './events';
import { openReview } from './opening';
import { issueResultDocument, resultVersionOf } from './release';
import { CONTEST_DECIDE, RESULTS_AMEND, activeContest, reassessmentOf } from './results';
import { AMENDMENT_REASONS, CONTEST_GROUNDS, performanceConclusion, performanceResultContest, performanceResultUse, performanceResultVersion } from './schema';

type Review = typeof performanceReview.$inferSelect;
type Result = typeof performanceResultVersion.$inferSelect;
type Contest = typeof performanceResultContest.$inferSelect;
type AmendmentReason = (typeof AMENDMENT_REASONS)[number];
type Changes = { readonly summary?: string; readonly finalRating?: string };

/** Cycle locks watch this stream on the review's relationship for the Assessment Period. */
export const resultVersionsStream = defineStream('performance.result_version');
export const contestEvidenceKind = defineSubjectKind('performance_contest_evidence');
export const CONTEST_FILE_MAX = 2_000_000;
export const CONTEST_FILE_COUNT = 3;
type ContestFile = { readonly name: string } & ({ readonly bytes: Uint8Array } | { readonly content: string });

export const contestEvidenceAuthorizer: SubjectAuthorizer = async (ctx, { subjectId, documentId }) => {
  const [contest] = await ctx.tx.select().from(performanceResultContest).where(and(eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.id, subjectId)));
  if (!contest?.files?.some(file => file.id === documentId)) return 'denied';
  try {
    const { role } = await readReview(ctx, contest.reviewId);
    return role === 'reviewee' || role === 'hr' ? 'allowed' : 'denied';
  }
  catch (error) {
    if (error instanceof HuvelaError && ['not_found', 'no_access', 'no_permission'].includes(error.code)) return 'denied';
    throw error;
  }
};

const subjectOf = (row: Review) => ({ kind: reviewKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });
const auditSubject = (row: Review) => ({ ...subjectOf(row), employmentRelationshipId: row.relationshipId });
const contestData = (row: Review, contest: Pick<Contest, 'id' | 'caseId' | 'resultVersionId'>) => ({
  reviewId: row.id, contestId: contest.id, caseId: contest.caseId, resultVersionId: contest.resultVersionId, legalEntityId: row.legalEntityId,
});

export const contestRequestType = defineRequestType({
  key: 'performance.contest', labelKey: 'huvela.performance.results.contest', subjectKind: 'performance_review',
  facts: { legal_entity: 'legal_entity' },
  defaultRoute: {
    stages: [{ key: 'independent_review', label: 'huvela.performance.results.contest',
      approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'performance' }], quorum: { kind: 'any' },
      due: { amount: 5, unit: 'business_days' }, escalation: { kind: 'profile_holders', profile: 'administrator', dataClass: 'performance' } }],
    fallback: { kind: 'profile_holders', profile: 'administrator', dataClass: 'performance' },
  },
  soleAuthority: false,
  link: subject => `/huvela/performance/reviews/${subject.id}`,
  onResolved: applyContestDecision,
});

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw refuse('invalid_input', `${field}_required`, [field]);
  if (value.trim().length > 5000) throw refuse('invalid_input', 'text_too_long', [field]);
  return value.trim();
}

export async function contestDeadline(ctx: CommandContext | Parameters<typeof reviewContext>[0], row: Review, previous: Result) {
  const { cycle, definition } = await reviewContext(ctx, row);
  return LocalDate.addDays(Instant.inZone(previous.releasedAt, cycle.timeZone).date, definition.contestWindowDays ?? cycle.schedule.contestDays ?? CONTEST_WINDOW_DAYS);
}

export const contestResult = defineCommand('performance.contestResult', async (ctx, input: { reviewId: Id; ground: (typeof CONTEST_GROUNDS)[number]; text: string; files?: readonly ContestFile[] }) => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const reached = await readReview(ctx, input.reviewId);
  if (reached.role !== 'reviewee') throw notFound('performance_review');
  const row = await lockReview(ctx, input.reviewId);
  ctx.expectVersion(row.version);
  await authorizeSelf(ctx, row);
  if (row.state !== 'released' || !row.resultVersionId) throw refuse('domain_rule_violated', 'review_not_released');
  if (!CONTEST_GROUNDS.includes(input.ground)) throw refuse('invalid_input', 'contest_ground_invalid', ['ground']);
  const text = requiredText(input.text, 'text');
  const previous = await resultVersionOf(ctx, row.resultVersionId);
  const { cycle } = await reviewContext(ctx, row);
  if (today(ctx.clock, cycle.timeZone) > await contestDeadline(ctx, row, previous)) throw refuse('domain_rule_violated', 'contest_window_closed');
  if (await activeContest(ctx, previous.id)) throw refuse('domain_rule_violated', 'contest_open');
  const reassessment = await reassessmentOf(ctx, previous.id);
  if (reassessment) throw refuse('domain_rule_violated', 'reassessment_pending');
  const [conclusion] = await ctx.tx.select().from(performanceConclusion).where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.id, previous.conclusionId)));
  const originalManager = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: cycle.referenceDate });
  const former = originalManager.relationshipId ? await people(ctx).employment(ctx, { relationshipId: originalManager.relationshipId }) : null;
  const sessions = await ctx.tx.select({ participants: performanceCalibrationSession.participants, facilitator: performanceCalibrationSession.facilitator })
    .from(performanceCalibrationSession).where(and(eq(performanceCalibrationSession.organizationId, ctx.organization.id),
      eq(performanceCalibrationSession.cycleId, row.cycleId), sql`${performanceCalibrationSession.reviewIds} ? ${row.id}::text`));
  const approvers = row.conclusionDeciders ?? [];
  const excludedPersons = [...new Set([row.reviewingManagerPersonId, conclusion?.authorPersonId, former?.personId,
    ...sessions.flatMap(session => [...session.participants, session.facilitator]), ...approvers].filter((id): id is Id => Boolean(id)))];
  const id = newId();
  const opened = await openCase(ctx, { requestType: contestRequestType.key, subject: subjectOf(row), revision: id,
    facts: { legal_entity: row.legalEntityId }, excludedPersons });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'approval_not_coverable');
  const contest = { id, caseId: opened.caseId, resultVersionId: previous.id };
  const uploads = input.files ?? [];
  if (uploads.length > CONTEST_FILE_COUNT) throw refuse('invalid_input', 'contest_file_limit', ['files']);
  const files = [];
  for (const file of uploads) {
    if ('content' in file && (file.content.length > Math.ceil(CONTEST_FILE_MAX / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(file.content))) throw refuse('invalid_input', 'contest_file_limit', ['files']);
    const bytes = 'bytes' in file ? file.bytes : Buffer.from(file.content, 'base64');
    if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > CONTEST_FILE_MAX) throw refuse('invalid_input', 'contest_file_limit', ['files']);
    const document = await storeDocumentFor(ctx, { type: 'other', legalEntityId: row.legalEntityId, dataClass: 'performance',
      subject: { kind: contestEvidenceKind, id }, file: { name: file.name, bytes } }, { maxBytes: CONTEST_FILE_MAX });
    if (!document.current) throw refuse('domain_rule_violated', 'contest_file_missing');
    files.push({ id: document.id, versionId: document.current.id, name: file.name });
  }
  await ctx.tx.insert(performanceResultContest).values({ ...contest, organizationId: ctx.organization.id, reviewId: row.id, ground: input.ground, text, files, state: 'open', openedAt: ctx.clock.now() });
  await ctx.tx.update(performanceReview).set({ updatedAt: ctx.clock.now(), version: row.version + 1 }).where(eq(performanceReview.id, row.id));
  await recordAuditEvent(ctx, { action: 'performance.contest.opened', subject: auditSubject(row), changes: [{ table: performanceResultContest, id, fields: [performanceResultContest.ground, performanceResultContest.text] }] });
  await publish(ctx, contestOpened, { subject: subjectOf(row), legalEntityId: row.legalEntityId, data: contestData(row, contest) });
  return { contestId: id, caseId: opened.caseId };
});

/** The chosen changes are carried only in the deciding transaction, not in approval comments. */
const changesByTransaction = new WeakMap<CommandContext['tx'], { caseId: Id; changes: Changes; reassess: boolean }>();

export const decideContest = defineCommand('performance.decideContest', async (ctx, input: { caseId: Id; reasoning: string; changes?: Changes; reassess?: boolean; uphold?: boolean; caseVersion?: number }) => {
  requirePermission(ctx, CONTEST_DECIDE);
  const reasoning = requiredText(input.reasoning, 'reasoning');
  const [contest] = await ctx.tx.select({ id: performanceResultContest.id }).from(performanceResultContest)
    .where(and(eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.caseId, input.caseId), eq(performanceResultContest.state, 'open')));
  if (!contest) throw notFound('performance_review');
  const changes = input.changes ?? {};
  if (input.uphold && input.reassess) throw refuse('invalid_input', 'contest_decision_required');
  if (!input.uphold && !input.reassess && changes.summary === undefined && changes.finalRating === undefined) throw refuse('invalid_input', 'amendment_changes_required', ['changes']);
  changesByTransaction.set(ctx.tx, { caseId: input.caseId, changes, reassess: input.reassess === true });
  try {
    const outcome = input.uphold ? 'rejected' : 'approved';
    const result = await decideCase(ctx, { caseId: input.caseId, outcome, comment: reasoning }, { expectedVersion: input.caseVersion });
    if (result.state !== outcome) throw refuse('domain_rule_violated', 'contest_not_final');
    return result;
  }
  finally {
    changesByTransaction.delete(ctx.tx);
  }
});

export async function applyContestDecision(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await lockReview(ctx, resolution.subject.id);
  if (!row.resultVersionId) return;
  const contest = await activeContest(ctx, row.resultVersionId);
  if (!contest || contest.id !== resolution.revision || contest.caseId !== resolution.caseId) return;
  const decided = resolution.state === 'approved' || resolution.state === 'rejected';
  let reasoning: string | null = null;
  if (decided) {
    await authorize(ctx, { capability: CONTEST_DECIDE, subject: subjectOf(row), classes: ['performance'] });
    const trail = await caseTrail(ctx, { caseId: contest.caseId });
    reasoning = requiredText(trail.decisions.filter(decision => !decision.superseded && decision.outcome === resolution.state).at(-1)?.comment, 'reasoning');
  }
  const selected = changesByTransaction.get(ctx.tx);
  if (resolution.state === 'approved' && selected?.caseId !== contest.caseId) throw refuse('invalid_input', 'contest_decision_required');
  const state = resolution.state === 'approved' ? (selected?.reassess ? 'reassess' : 'changed') : resolution.state === 'rejected' ? 'upheld' : 'closed';
  if (state === 'changed') {
    await supersede(ctx, row, await resultVersionOf(ctx, row.resultVersionId), 'contest', selected!.changes, reasoning);
  }
  const reassessmentReviewId = state === 'reassess' ? await openReassessment(ctx, row) : null;
  await ctx.tx.update(performanceResultContest).set({ state, reasoning, reassessmentReviewId, decidedAt: ctx.clock.now() }).where(eq(performanceResultContest.id, contest.id));
  await recordAuditEvent(ctx, { action: 'performance.contest.decided', subject: auditSubject(row), changes: [{ table: performanceResultContest, id: contest.id, fields: [performanceResultContest.state, performanceResultContest.reasoning] }] });
  await publish(ctx, contestDecided, { subject: subjectOf(row), legalEntityId: row.legalEntityId, data: { ...contestData(row, contest), state } });
}

export const amendResult = defineCommand('performance.amendResult', async (ctx, input: { reviewId: Id; reason: AmendmentReason; changes: Changes; note?: string }) => {
  requirePermission(ctx, RESULTS_AMEND);
  const row = await lockReview(ctx, input.reviewId);
  await authorize(ctx, { capability: RESULTS_AMEND, subject: subjectOf(row), classes: ['performance'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'released' || !row.resultVersionId) throw refuse('domain_rule_violated', 'review_not_released');
  if (await activeContest(ctx, row.resultVersionId)) throw refuse('domain_rule_violated', 'contest_open');
  const reassessment = await reassessmentOf(ctx, row.resultVersionId);
  if (reassessment) throw refuse('domain_rule_violated', 'reassessment_pending');
  if (!AMENDMENT_REASONS.includes(input.reason) || input.reason === 'contest') throw refuse('invalid_input', 'amendment_reason_invalid', ['reason']);
  if (!input.changes || (input.changes.summary === undefined && input.changes.finalRating === undefined)) throw refuse('invalid_input', 'amendment_changes_required', ['changes']);
  return supersede(ctx, row, await resultVersionOf(ctx, row.resultVersionId), input.reason, input.changes, input.note === undefined ? null : requiredText(input.note, 'note'));
});

async function openReassessment(ctx: CommandContext, row: Review): Promise<Id> {
  const { cycle, definition, templateName } = await reviewContext(ctx, row);
  const { timeZone, templateVersionId, periodFrom, periodTo } = cycle;
  const on = today(ctx.clock, timeZone);
  const now = ctx.clock.now();
  const manager = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on });
  const managerFacts = manager.relationshipId ? await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }) : null;
  if (!manager.relationshipId || !managerFacts) throw refuse('domain_rule_violated', 'no_reviewing_manager');
  const cycleId = newId();
  const schedule = { answeringDue: LocalDate.addDays(on, 14), answeringCutoff: LocalDate.addDays(on, 21), conclusionDue: LocalDate.addDays(on, 28), releaseFrom: LocalDate.addDays(on, 28), releaseUntil: LocalDate.addDays(on, 42) };
  await ctx.tx.insert(performanceCycle).values({ id: cycleId, organizationId: ctx.organization.id, name: cycle.name, origin: 'ad_hoc', templateVersionId,
    periodFrom, periodTo, timeZone, referenceDate: on, schedule, state: 'running', launchedAt: now, updatedAt: now,
    eligibility: { predicates: [], include: [row.relationshipId], exclude: [], admittedOnOrBefore: null } });
  const reviewId = await openReview(ctx, { cycleId, definition, templateName, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId,
    unitId: row.unitId, jobId: row.jobId, establishmentId: row.establishmentId, profile: row.profile ?? [], matched: [],
    manager: { relationshipId: manager.relationshipId, personId: managerFacts.personId } });
  await recordAuditEvent(ctx, { action: 'performance.contest.reassessment_opened', subject: { ...auditSubject(row), id: reviewId }, changes: [
    { table: performanceCycle, id: cycleId, fields: [performanceCycle.origin, performanceCycle.state] },
    { table: performanceReview, id: reviewId, fields: [performanceReview.state] },
  ] });
  return reviewId;
}

async function supersede(ctx: CommandContext, row: Review, previous: Result, reason: AmendmentReason, changes: Changes, note: string | null) {
  const context = await reviewContext(ctx, row);
  const label = changes.finalRating === undefined ? previous.content.finalRating : context.scale?.labels.find(entry => entry.code === changes.finalRating);
  if (changes.finalRating !== undefined && (previous.ratingOutcome !== 'rated' || !label)) throw refuse('invalid_input', 'rating_invalid', ['changes', 'finalRating']);
  const content = { ...previous.content, finalRating: label ? { code: label.code, name: label.name } : null,
    conclusion: { summary: changes.summary === undefined ? previous.content.conclusion.summary : requiredText(changes.summary, 'summary') } };
  const id = newId();
  const number = previous.number + 1;
  const { acknowledgement, ...document } = await issueResultDocument(ctx, row, content, number);
  if (previous.acceptanceRequestId) await withdrawAcceptanceFor(ctx, { requestId: previous.acceptanceRequestId });
  const now = ctx.clock.now();
  await ctx.tx.insert(performanceResultVersion).values({ organizationId: ctx.organization.id, reviewId: row.id, conclusionId: previous.conclusionId,
    computedValue: previous.computedValue, suggestedCode: previous.suggestedCode, decidedCode: previous.decidedCode, calibratedCode: previous.calibratedCode,
    ratingOutcome: previous.ratingOutcome, explanation: previous.explanation, ...document, id, number, content, finalCode: label?.code ?? null,
    amendmentReason: reason, releasedAt: now, releasedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId });
  const [placement] = await ctx.tx.select().from(performanceTalentPlacement).where(and(eq(performanceTalentPlacement.organizationId, ctx.organization.id), eq(performanceTalentPlacement.resultVersionId, previous.id)));
  if (placement) await derivePlacement(ctx, { matrixId: placement.matrixId, resultVersionId: id, overall: label?.code ?? null, potential: placement.potentialCode, calibrated: placement.calibrated }, row);
  await ctx.tx.update(performanceReview).set({ resultVersionId: id, acknowledgement, acknowledgementReply: null, acknowledgedAt: null, updatedAt: now, version: row.version + 1 }).where(eq(performanceReview.id, row.id));
  await recordAuditEvent(ctx, { action: 'performance.result.amended', subject: auditSubject(row), ...(note ? { reason: note } : {}), changes: [
    { table: performanceResultVersion, id, fields: [performanceResultVersion.amendmentReason, performanceResultVersion.finalCode, performanceResultVersion.content] },
    { table: performanceReview, id: row.id, fields: [{ column: performanceReview.resultVersionId, from: previous.id, to: id }] },
  ] });
  await reportSupersession(ctx, row, previous.id, id, reason);
  return { reviewId: row.id, resultVersionId: id, number, documentId: document.documentId, acknowledgement };
}

/** A reassessment supersedes its source only when newly collected input yields a released result. */
export async function supersedeByReassessment(ctx: CommandContext, reviewId: Id, resultVersionId: Id) {
  const [contest] = await ctx.tx.select().from(performanceResultContest).where(and(
    eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.reassessmentReviewId, reviewId),
  ));
  if (!contest) return;
  const row = await lockReview(ctx, contest.reviewId);
  await reportSupersession(ctx, row, contest.resultVersionId, resultVersionId, 'contest');
}

async function reportSupersession(ctx: CommandContext, row: Review, previousVersionId: Id, newVersionId: Id, reason: AmendmentReason) {
  const { cycle } = await reviewContext(ctx, row);
  await reportWrite(ctx, { stream: resultVersionsStream.name, subjectId: row.relationshipId,
    from: cycle.periodFrom, to: LocalDate.addDays(cycle.periodTo, 1), cause: { kind: 'performance_result_version', id: newVersionId } });
  const uses = await ctx.tx.select({ consumer: performanceResultUse.consumer }).from(performanceResultUse)
    .where(and(eq(performanceResultUse.organizationId, ctx.organization.id), eq(performanceResultUse.resultVersionId, previousVersionId)));
  await publish(ctx, resultSuperseded, { subject: subjectOf(row), legalEntityId: row.legalEntityId, data: {
    reviewId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
    previousVersionId, newVersionId, reason, consumers: [...new Set(uses.map(use => use.consumer))].sort(),
  } });
}
