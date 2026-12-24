/**
 * The Dismissal Assessment (ADR 0082) and the termination guard.
 *
 * - `assess(ctx, { caseId })`: asks every registered protection source about the window of the
 *   current Notice Record (from the notice to the projected end), adds an `unknown` for every
 *   expected source this installation does not have or that could not answer, lets the pack
 *   classify the findings (`journeys.offboarding.assess`), and stores the result as a new revision.
 *   What HR attested for the same finding carries over only for the same window.
 * - `attest(ctx, { caseId, source, code, statement })`: HR's attestation of an `unknown` finding ("no
 *   committee mandate, no union office; held outside Huvela"), with name and time. Missing
 *   information is never clear: the assessment is current only once every `unknown` is attested.
 * - `terminationGuard`: registered for `termination` from the composition file; a termination
 *   outside a group transfer, an import or a Correction carries an Offboarding Case reference with
 *   a current assessment, or it is refused at submission.
 *
 * Hidden: which sources are expected, how a source failing becomes `unknown`, what "current" means
 * (computed on the latest Notice Record revision, every `unknown` attested).
 */
import { and, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import type { MovementGuard, ProtectionOutcome } from '../../people';
import { registeredProtectionSources } from '../engine/ports';
import { type CaseRow, actorOf, auditSubject, caseForHr, subjectOf } from './cases';
import { type StoredFinding, allAttested, strongestOutcome } from './domain/model';
import { ORIGIN_AREA, refuse } from './kinds';
import { latestNotice, windowOf } from './notice';
import { type AssessedFinding, EXPECTED_PROTECTION_SOURCES, offboardingPort } from './ports';
import { journeysAssessment, journeysOffboardingCase } from './schema';

export type AssessmentRow = typeof journeysAssessment.$inferSelect;

export async function latestAssessment(ctx: OperationContext, caseId: Id): Promise<AssessmentRow | null> {
  const [row] = await ctx.tx.select().from(journeysAssessment)
    .where(and(eq(journeysAssessment.organizationId, ctx.organization.id), eq(journeysAssessment.caseId, caseId)))
    .orderBy(desc(journeysAssessment.revision))
    .limit(1);
  return row ?? null;
}

/** Whether an assessment is the case's current one: computed on its latest Notice Record, every `unknown` attested. */
export const isCurrent = (row: Pick<CaseRow, 'noticeRevision'>, assessment: AssessmentRow | null): boolean =>
  assessment !== null && assessment.noticeRevision === row.noticeRevision && allAttested(assessment.findings);

/** The outcome the termination's route reads: the current assessment's, `unknown` without one. */
export async function protectionOf(ctx: OperationContext, row: CaseRow): Promise<ProtectionOutcome> {
  const assessment = await latestAssessment(ctx, row.id);
  return assessment && assessment.noticeRevision === row.noticeRevision ? strongestOutcome(assessment.findings) : 'unknown';
}

const unknownFinding = (source: string): AssessedFinding => ({ source, code: 'source_unavailable', outcome: 'unknown' });

/** What every source says about the window, an `unknown` where a source is missing or fails. */
async function gather(ctx: OperationContext, row: CaseRow, window: { from: LocalDate; until: LocalDate }): Promise<AssessedFinding[]> {
  const found: AssessedFinding[] = [];
  const registered = registeredProtectionSources();
  for (const source of registered) {
    try {
      const answers = await source.assess(ctx, { relationshipId: row.relationshipId, from: window.from, until: window.until });
      if (answers.length === 0) found.push({ source: source.key, code: 'none_found', outcome: 'clear' });
      for (const answer of answers) found.push({ ...answer, source: source.key });
    }
    catch {
      found.push(unknownFinding(source.key));
    }
  }
  for (const key of EXPECTED_PROTECTION_SOURCES) {
    if (!registered.some(source => source.key === key)) found.push(unknownFinding(key));
  }
  return found;
}

/** The pack's classification of the findings, or the sources' own where no pack answers. */
async function classify(ctx: OperationContext, row: CaseRow, findings: readonly AssessedFinding[], window: { from: LocalDate; until: LocalDate }): Promise<readonly AssessedFinding[]> {
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const on = window.from;
  if (capability(entity, offboardingPort, on).level === 'unsupported') return findings;
  return portFor(entity, offboardingPort, on).assess(findings, row.modality, window);
}

export interface AssessmentView {
  readonly revision: number;
  readonly noticeRevision: number;
  readonly windowFrom: string;
  readonly windowUntil: string;
  readonly findings: readonly StoredFinding[];
  readonly outcome: ProtectionOutcome;
  readonly current: boolean;
  readonly computedAt: string;
  readonly version: number;
}

export const assessmentView = (row: Pick<CaseRow, 'noticeRevision'>, assessment: AssessmentRow): AssessmentView => ({
  revision: assessment.revision,
  noticeRevision: assessment.noticeRevision,
  windowFrom: assessment.windowFrom,
  windowUntil: assessment.windowUntil,
  findings: assessment.findings,
  outcome: strongestOutcome(assessment.findings),
  current: isCurrent(row, assessment),
  computedAt: assessment.computedAt,
  version: assessment.version,
});

/** Computes a new revision of the assessment on the case's latest Notice Record, for the command and the Communication. */
export async function computeAssessment(ctx: CommandContext, row: CaseRow): Promise<AssessmentRow> {
  const notice = await latestNotice(ctx, row.id);
  if (!notice) throw refuse('domain_rule_violated', 'plan_required');
  const window = windowOf(notice);
  const classified = await classify(ctx, row, await gather(ctx, row, window), window);
  const previous = await latestAssessment(ctx, row.id);
  const findings: StoredFinding[] = classified.map((finding) => {
    const before = previous?.windowFrom === window.from && previous.windowUntil === window.until
      ? previous.findings.find(item => item.source === finding.source && item.code === finding.code && item.attestation !== null)
      : undefined;
    return {
      source: finding.source,
      code: finding.code,
      outcome: finding.outcome,
      attestation: finding.outcome === 'unknown' ? before?.attestation ?? null : null,
      attestedBy: finding.outcome === 'unknown' ? before?.attestedBy ?? null : null,
      attestedAt: finding.outcome === 'unknown' ? before?.attestedAt ?? null : null,
    };
  });
  const [created] = await ctx.tx.insert(journeysAssessment).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    revision: (previous?.revision ?? 0) + 1,
    noticeRevision: notice.revision,
    windowFrom: window.from,
    windowUntil: window.until,
    findings,
    outcome: strongestOutcome(findings),
    computedAt: ctx.clock.now(),
    computedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.assessed',
    subject: auditSubject(row),
    changes: [{ table: journeysAssessment, id: created!.id, fields: [journeysAssessment.revision, journeysAssessment.outcome] }],
  });
  return created!;
}

/** HR computes the Dismissal Assessment of a case it plans, on its current Notice Record. Send the case's version. */
export const assess = defineCommand('journeys.assessOffboarding', async (ctx, input: { caseId: Id }): Promise<AssessmentView> => {
  const row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  if (row.state === 'requested') throw refuse('domain_rule_violated', 'case_not_open');
  if (row.state === 'closed' || row.state === 'withdrawn' || row.state === 'rejected') throw refuse('domain_rule_violated', 'case_closed', null, { state: row.state });
  const assessment = await computeAssessment(ctx, row);
  await ctx.tx.update(journeysOffboardingCase).set({ version: row.version + 1 })
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, row.id)));
  return assessmentView(row, assessment);
});

export interface AttestInput {
  readonly caseId: Id;
  /** The source that could not say. */
  readonly source: string;
  readonly code: string;
  /** What HR knows from outside Huvela, in its own words. */
  readonly statement: string;
}

/**
 * HR attests what an `unknown` source could not say, on the current assessment, with its name and
 * time. Refused for a source that answered, or one already attested. Send the assessment's version.
 */
export const attest = defineCommand('journeys.attestOffboarding', async (ctx, input: AttestInput): Promise<AssessmentView> => {
  const row = await caseForHr(ctx, input.caseId);
  const statement = input.statement?.trim() ?? '';
  if (!statement) throw refuse('invalid_input', 'statement_required', ['statement']);
  if (statement.length > 1000) throw refuse('invalid_input', 'statement_too_long', ['statement'], { max: 1000 });
  const assessment = await latestAssessment(ctx, row.id);
  if (!assessment || assessment.noticeRevision !== row.noticeRevision) throw refuse('domain_rule_violated', 'assessment_required');
  ctx.expectVersion(assessment.version);
  const index = assessment.findings.findIndex(finding => finding.source === input.source && finding.code === input.code && finding.outcome === 'unknown');
  if (index === -1) throw refuse('invalid_input', 'source_not_unknown', ['source']);
  if (assessment.findings[index]!.attestation !== null) throw refuse('domain_rule_violated', 'source_attested', ['source']);
  const findings = assessment.findings.map((finding, at) => (at === index
    ? { ...finding, attestation: statement, attestedBy: ctx.actor.kind === 'user' ? ctx.actor.name : null, attestedAt: ctx.clock.now() }
    : finding));
  const [after] = await ctx.tx.update(journeysAssessment).set({ findings, outcome: strongestOutcome(findings), version: assessment.version + 1 })
    .where(and(eq(journeysAssessment.organizationId, ctx.organization.id), eq(journeysAssessment.id, assessment.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.attested',
    subject: auditSubject(row),
    changes: [{ table: journeysAssessment, id: assessment.id, fields: [journeysAssessment.findings, journeysAssessment.outcome] }],
  });
  return assessmentView(row, after!);
});

const refusal = (rule: 'case_required' | 'assessment_required') => ({ labelKey: `huvela.journeys.offboarding.guard.${rule}` });

/**
 * The guard of `termination` (ADR 0082): the Movement names its Offboarding Case as its origin,
 * about the same relationship, and the case's Dismissal Assessment is current. The people engine
 * does not ask it for a Correction, an Import Run or the termination half of a transfer.
 */
export const terminationGuard: MovementGuard = async (ctx, proposal) => {
  if (proposal.origin?.area !== ORIGIN_AREA || !Id.is(proposal.origin.ref)) return refusal('case_required');
  const [row] = await ctx.tx.select().from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, proposal.origin.ref)));
  if (!row || row.relationshipId !== proposal.relationshipId) return refusal('case_required');
  const notice = await latestNotice(ctx, row.id);
  if (!notice) return refusal('assessment_required');
  // The Communication checks the revision it just wrote, before advancing the case to it.
  return isCurrent({ noticeRevision: notice.revision }, await latestAssessment(ctx, row.id)) ? null : refusal('assessment_required');
};
