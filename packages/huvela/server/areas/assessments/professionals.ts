/**
 * Assessment professionals.
 *
 * - `registerProfessional`: an administrator records a Person's council registration (CRP in
 *   Brazil: region and number) and who verified it on which day. Only a registered, active
 *   professional records a classification, runs a supervised Application and holds Feedback
 *   Sessions; `huvela.assessments.apply` works only with the assessment professional's profile.
 * - `recordFeedbackSession`: that a session happened (when, in person or remote), never what was
 *   said, for an Application the professional applies.
 * - `releaseResult`: a result awaiting its required Feedback Session becomes available to its
 *   Person once a session is recorded.
 * - Reads: `professionalWorklist` (the Applications the actor applies: Person, instrument, state;
 *   never a score) and `professionalResult` (one result, read through the professional's
 *   Involvement Rule).
 */
import { and, asc, eq } from 'drizzle-orm';
import { readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import type { Instant, LocalDate } from '../../kernel/time';
import { activeProfessionalOf } from './actors';
import { findApplication } from './applications';
import { findVersion } from './catalogue';
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, PROFESSIONAL_APPLICATION_RULE, actorLabel, applicationKind, assessmentsToday, notFound, professionalKind, refuse,
  requirePermission, resultKind,
} from './kinds';
import { type ResultFacts, readResult } from './results';
import {
  type ApplicationState, type FeedbackMode, FEEDBACK_MODES, type LocalizedText, type ResultState, assessmentsApplication, assessmentsFeedbackSession,
  assessmentsProfessional, assessmentsResult,
} from './schema';

export interface ProfessionalInput {
  readonly personId: Id;
  /** The council (`CRP`). */
  readonly council: string;
  readonly region: string;
  readonly number: string;
  readonly verifiedOn: LocalDate;
  readonly id?: Id;
}

export interface ProfessionalView {
  readonly id: Id;
  readonly personId: Id;
  readonly name: string;
  readonly council: string;
  readonly region: string;
  readonly number: string;
  readonly verifiedOn: LocalDate;
  readonly active: boolean;
}

/** Registers a Person as an assessment professional, with the registration an administrator verified. */
export const registerProfessional = defineCommand('assessments.registerProfessional', async (ctx, input: ProfessionalInput): Promise<ProfessionalView> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const council = input.council.trim().toUpperCase();
  const region = input.region.trim();
  const number = input.number.trim();
  if (!/^[A-Z]{2,8}$/.test(council)) throw refuse('invalid_input', 'council_format', ['council']);
  if (region === '' || region.length > 16) throw refuse('invalid_input', 'required', ['region']);
  if (number === '' || number.length > 32) throw refuse('invalid_input', 'required', ['number']);
  if (input.verifiedOn > assessmentsToday(ctx)) throw refuse('invalid_input', 'date_in_future', ['verifiedOn']);
  const names = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
  if (!names.has(input.personId)) throw refuse('invalid_input', 'person_unknown', ['personId']);
  const [taken] = await ctx.tx.select({ id: assessmentsProfessional.id }).from(assessmentsProfessional)
    .where(and(eq(assessmentsProfessional.organizationId, ctx.organization.id), eq(assessmentsProfessional.personId, input.personId)));
  if (taken) throw refuse('domain_rule_violated', 'already_registered', ['personId']);
  const id = input.id ?? newId();
  await ctx.tx.insert(assessmentsProfessional).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    council,
    region,
    number,
    verifiedBy: actorLabel(ctx),
    verifiedOn: input.verifiedOn,
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.professional.registered',
    subject: { kind: professionalKind, id, personId: input.personId },
    changes: [{ table: assessmentsProfessional, id, fields: [assessmentsProfessional.council, assessmentsProfessional.number] }],
  });
  return { id, personId: input.personId, name: names.get(input.personId)!, council, region, number, verifiedOn: input.verifiedOn, active: true };
});

/** Every registered professional, for the administrator's pickers. */
export const professionals = defineQuery('assessments.professionals', async (ctx, _input: Record<string, never>): Promise<ProfessionalView[]> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const rows = await ctx.tx.select().from(assessmentsProfessional)
    .where(eq(assessmentsProfessional.organizationId, ctx.organization.id))
    .orderBy(asc(assessmentsProfessional.createdAt));
  const names = await people(ctx).displayNames(ctx, { personIds: rows.map(row => row.personId), purpose: 'everyday' });
  return rows.map(row => ({
    id: row.id,
    personId: row.personId,
    name: names.get(row.personId) ?? '',
    council: row.council,
    region: row.region,
    number: row.number,
    verifiedOn: row.verifiedOn,
    active: row.active,
  }));
});

/** An Application the actor applies as its professional, or "not found". */
async function appliedByActor(ctx: Parameters<typeof findApplication>[0], applicationId: Id, lock = false) {
  const professional = await activeProfessionalOf(ctx);
  if (!professional) throw refuse('no_access', 'professional_only');
  const row = await findApplication(ctx, applicationId, { lock });
  if (row.professionalId !== professional.id) throw notFound('assessment_application');
  return { professional, row };
}

/** Records that a Feedback Session happened: when and how, never what was said. */
export const recordFeedbackSession = defineCommand('assessments.recordFeedbackSession', async (ctx, input: {
  applicationId: Id;
  heldOn: LocalDate;
  mode: FeedbackMode;
}): Promise<{ readonly applicationId: Id; readonly heldOn: LocalDate }> => {
  requirePermission(ctx, ASSESSMENTS_APPLY);
  const { professional, row } = await appliedByActor(ctx, input.applicationId);
  if (row.state !== 'completed') throw refuse('domain_rule_violated', 'not_completed');
  if (!(FEEDBACK_MODES as readonly string[]).includes(input.mode)) throw refuse('invalid_input', 'mode', ['mode']);
  if (input.heldOn > assessmentsToday(ctx)) throw refuse('invalid_input', 'date_in_future', ['heldOn']);
  const id = newId();
  await ctx.tx.insert(assessmentsFeedbackSession).values({
    id,
    organizationId: ctx.organization.id,
    applicationId: row.id,
    professionalId: professional.id,
    heldOn: input.heldOn,
    mode: input.mode,
    recordedAt: ctx.clock.now(),
    recordedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.feedback_session.recorded',
    subject: { kind: applicationKind, id: row.id, personId: row.personId },
    changes: [{ table: assessmentsFeedbackSession, id, fields: [{ column: assessmentsFeedbackSession.mode, to: input.mode }] }],
  });
  return { applicationId: row.id, heldOn: input.heldOn };
});

/** Releases a result that awaited its Feedback Session to its Person; refused before a session is recorded. */
export const releaseResult = defineCommand('assessments.releaseResult', async (ctx, input: { applicationId: Id }): Promise<{ readonly resultId: Id; readonly state: ResultState }> => {
  requirePermission(ctx, ASSESSMENTS_APPLY);
  const { row } = await appliedByActor(ctx, input.applicationId, true);
  const [result] = await ctx.tx.select().from(assessmentsResult)
    .where(and(eq(assessmentsResult.organizationId, ctx.organization.id), eq(assessmentsResult.applicationId, row.id)))
    .for('update');
  if (!result || result.state !== 'awaiting_feedback') throw refuse('domain_rule_violated', 'not_awaiting_feedback');
  const [held] = await ctx.tx.select({ id: assessmentsFeedbackSession.id }).from(assessmentsFeedbackSession)
    .where(and(eq(assessmentsFeedbackSession.organizationId, ctx.organization.id), eq(assessmentsFeedbackSession.applicationId, row.id)))
    .limit(1);
  if (!held) throw refuse('domain_rule_violated', 'feedback_session_first');
  await ctx.tx.update(assessmentsResult).set({ state: 'available', version: result.version + 1 }).where(eq(assessmentsResult.id, result.id));
  await recordAuditEvent(ctx, {
    action: 'assessments.result.released',
    subject: { kind: resultKind, id: result.id, personId: result.personId },
    changes: [{ table: assessmentsResult, id: result.id, fields: [{ column: assessmentsResult.state, from: 'awaiting_feedback', to: 'available' }] }],
  });
  return { resultId: result.id, state: 'available' };
});

export interface WorklistEntry {
  readonly applicationId: Id;
  readonly personName: string;
  readonly name: LocalizedText;
  readonly state: ApplicationState;
  readonly resultId: Id | null;
  readonly resultState: ResultState | null;
  readonly feedbackSessions: number;
  readonly completedAt: Instant | null;
}

/** The Applications the actor applies as a professional: who, which instrument, where it stands; never a score. */
export const professionalWorklist = defineQuery('assessments.professionalWorklist', async (ctx, _input: Record<string, never>): Promise<WorklistEntry[]> => {
  requirePermission(ctx, ASSESSMENTS_APPLY);
  const professional = await activeProfessionalOf(ctx);
  if (!professional) return [];
  const rows = await readWithAccess(ctx, {
    capability: ASSESSMENTS_APPLY,
    subjectKind: applicationKind,
    subject: { person: assessmentsApplication.personId, record: assessmentsApplication.id },
    tables: assessmentsApplication,
    query: async ({ where, select }) => ctx.tx.select({
      id: assessmentsApplication.id,
      personId: assessmentsApplication.personId,
      versionId: assessmentsApplication.instrumentVersionId,
      state: assessmentsApplication.state,
      completedAt: assessmentsApplication.completedAt,
      resultId: assessmentsResult.id,
      resultState: assessmentsResult.state,
      ...select,
    }).from(assessmentsApplication)
      .leftJoin(assessmentsResult, and(eq(assessmentsResult.organizationId, assessmentsApplication.organizationId), eq(assessmentsResult.applicationId, assessmentsApplication.id)))
      .where(and(eq(assessmentsApplication.organizationId, ctx.organization.id), eq(assessmentsApplication.professionalId, professional.id), where))
      .orderBy(asc(assessmentsApplication.createdAt)),
  });
  const mine = rows.filter(row => row.accessInvolvement?.rule === PROFESSIONAL_APPLICATION_RULE);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(mine.flatMap(row => (row.personId ? [row.personId] : [])))], purpose: 'everyday' });
  const entries: WorklistEntry[] = [];
  for (const row of mine) {
    if (!row.versionId || !row.state || !row.personId) continue;
    const sessions = await ctx.tx.select({ id: assessmentsFeedbackSession.id }).from(assessmentsFeedbackSession)
      .where(and(eq(assessmentsFeedbackSession.organizationId, ctx.organization.id), eq(assessmentsFeedbackSession.applicationId, row.id)));
    entries.push({
      applicationId: row.id,
      personName: names.get(row.personId) ?? '',
      name: (await findVersion(ctx, row.versionId)).name,
      state: row.state,
      resultId: row.resultId ?? null,
      resultState: row.resultState ?? null,
      feedbackSessions: sessions.length,
      completedAt: row.completedAt ?? null,
    });
  }
  return entries;
});

/** The result of an Application the actor applies, read through the professional's Involvement Rule. */
export const professionalResult = defineQuery('assessments.professionalResult', async (ctx, input: { applicationId: Id }): Promise<Pick<ResultFacts, 'id' | 'state' | 'completedOn'> & { readonly scores: readonly { readonly factor: string; readonly score: number }[] }> => {
  requirePermission(ctx, ASSESSMENTS_APPLY);
  const { row } = await appliedByActor(ctx, input.applicationId);
  const [found] = await ctx.tx.select({ id: assessmentsResult.id }).from(assessmentsResult)
    .where(and(eq(assessmentsResult.organizationId, ctx.organization.id), eq(assessmentsResult.applicationId, row.id)));
  const result = found ? await readResult(ctx, found.id, 'professional') : null;
  if (!result || result.state === 'deleted') throw notFound('assessment_result');
  return { id: result.id, state: result.state, completedOn: result.completedOn, scores: result.scores ?? [] };
});
