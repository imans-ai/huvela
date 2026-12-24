import { and, desc, eq, getTableColumns, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { acceptanceStatus, requestAcceptanceFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { admitRespondent, collectionResponses, submitAnswers } from '../../../kernel/questionnaire';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant } from '../../../kernel/time';
import { absent, learningMyRecords, refuse, trainingRecordKind } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import { type PlayerContent, playerContent } from '../catalogue/player-content';
import { enrolmentKind, updateEnrolment } from '../delivery/enrolments';
import { activeRelationship, org } from '../delivery/assignments';
import { deliveryActivity } from '../delivery/privacy';
import { learningEnrolment as e } from '../delivery/schema';
import type { sessionActivityInput } from './attendance';
import { recorder, writeActivity } from './attendance';
import type { ActivityOutcome } from './domain/completion';
import { onlineCompletion, scoreQuiz } from './domain/quiz';
import { insertRecord, instructorSnapshot, trainingCompleted } from './records';
import { learningActivityResult as results, learningPlayerAccess as access, learningQuizAttempt as quizzes } from './schema';

export const quizAttemptKind = defineSubjectKind('learning_quiz_attempt');
export const playerActivity = 'learning.player';
const anchorInput = z.object({ enrolmentId: Id.schema, activityKey: z.string().min(1).max(80) });
export const startAttemptInput = anchorInput;
export const playerActivityInput = z.discriminatedUnion('action', [
  anchorInput.extend({ action: z.literal('open') }),
  anchorInput.extend({ action: z.literal('confirm') }),
  anchorInput.extend({ action: z.literal('submit'), attemptId: Id.schema, answers: z.record(z.string(), z.string()) }),
]);
export const recordActivity = defineCommand('learning.recordActivity', async (ctx, input: z.input<typeof sessionActivityInput> | z.input<typeof playerActivityInput>) =>
  'enrolmentId' in input ? playActivity(ctx, input) : writeActivity(ctx, input, false));

type Enrolment = typeof e.$inferSelect;
type Attempt = typeof quizzes.$inferSelect;
type Version = Awaited<ReturnType<typeof findVersion>>;
const scope = (ctx: OperationContext, enrolmentId: Id) => and(org(ctx, e), eq(e.id, enrolmentId), isNull(e.sessionId),
  activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId }),
  activeOnly(ctx, { activity: playerActivity, person: e.personId, legalEntity: e.legalEntityId }));
const subject = (row: Enrolment) => ({ kind: enrolmentKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });
const attemptView = ({ id, number, result }: Attempt) => ({ id, number, result });

function isPlayable(version: Version) {
  return version.definition.deliveryConstraint === 'any' && version.definition.inPersonMinutes === 0
    && version.definition.activities.some(activity => playerContent(activity) !== null)
    && version.definition.activities.every(activity => !activity.required || playerContent(activity) !== null);
}

async function openPlayer(ctx: CommandContext, input: z.output<typeof anchorInput>) {
  const person = await linkedPersonOf(ctx);
  if (ctx.actor.kind !== 'user' || !person || !ctx.can(learningMyRecords)) absent('learning_enrolment');
  const [row] = await ctx.tx.select().from(e).where(and(scope(ctx, input.enrolmentId), eq(e.personId, person))).for('update');
  if (!row) absent('learning_enrolment');
  await authorize(ctx, { capability: learningMyRecords, subject: row, classes: ['development'], selfOnly: true });
  ctx.expectVersion(row.version);
  if (!['enrolled', 'in_progress'].includes(row.state)) refuse('learning_player_not_active');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const now = ctx.clock.now();
  const anchor = await activeRelationship(ctx, row.relationshipId, Instant.inZone(now, entity.timeZone).date);
  if (anchor.personId !== row.personId || anchor.legalEntityId !== row.legalEntityId) absent('learning_enrolment');
  const version = await findVersion(ctx, row.itemVersionId);
  if (!isPlayable(version)) refuse('learning_player_not_available');
  const activity = version.definition.activities.find(entry => entry.key === input.activityKey);
  const content = activity && playerContent(activity);
  if (!content) absent('learning_activity');
  return { row, version, content, zone: entity.timeZone, now };
}

const accessFor = (ctx: OperationContext, id: Id) => and(org(ctx, access), eq(access.enrolmentId, id));

async function openedActivity(ctx: OperationContext, enrolmentId: Id, activityKey: string) {
  const [row] = await ctx.tx.select().from(access).where(and(accessFor(ctx, enrolmentId), eq(access.activityKey, activityKey)))
    .orderBy(desc(access.openedAt), desc(access.id)).limit(1);
  return row;
}

async function logOpen(ctx: CommandContext, row: Enrolment, version: Version, activityKey: string, requestId?: Id) {
  const [log] = await ctx.tx.insert(access).values({ organizationId: ctx.organization.id, enrolmentId: row.id, itemVersionId: version.id,
    activityKey, personId: row.personId, openedAt: ctx.clock.now(), distance: version.definition.distanceMinutes > 0, requestId }).returning({ id: access.id });
  await recordAuditEvent(ctx, { action: 'learning.player.opened', subject: { ...subject(row), id: log!.id } });
}

async function latestAttempt(ctx: OperationContext, enrolmentId: Id, activityKey: string) {
  const [attempt] = await ctx.tx.select().from(quizzes).where(and(org(ctx, quizzes), eq(quizzes.enrolmentId, enrolmentId), eq(quizzes.activityKey, activityKey)))
    .orderBy(desc(quizzes.number)).limit(1);
  return attempt;
}

export const startAttempt = defineCommand('learning.startAttempt', async (ctx, raw: z.input<typeof startAttemptInput>) => {
  const input = startAttemptInput.parse(raw);
  const { row, version, content } = await openPlayer(ctx, input);
  const collectionId = version.quizCollections?.[input.activityKey];
  if (content.kind !== 'quiz' || !collectionId) refuse('learning_activity_not_quiz');
  const prior = await latestAttempt(ctx, row.id, input.activityKey);
  if (prior?.result?.passed || (prior?.result && prior.number >= content.attempts)) refuse('learning_attempts_exhausted');
  await logOpen(ctx, row, version, input.activityKey);
  const questions = content.questions.map(({ id, prompt, options }) => ({ id, prompt, options }));
  if (prior && !prior.result) return { ...attemptView(prior), questions };
  const id = newId();
  const admission = await admitRespondent(ctx, { collectionId, respondent: { personId: row.personId }, about: { kind: quizAttemptKind, id } });
  const [attempt] = await ctx.tx.insert(quizzes).values({ organizationId: ctx.organization.id,
    id, enrolmentId: row.id, personId: row.personId, activityKey: input.activityKey, number: (prior?.number ?? 0) + 1, collectionId, admissionId: admission.id,
  }).returning();
  await updateEnrolment(ctx, row, { state: 'in_progress' });
  await recordAuditEvent(ctx, { action: 'learning.attempt.started', subject: { ...subject(row), kind: quizAttemptKind, id } });
  return { ...attemptView(attempt!), questions };
});

function learnerContent(content: PlayerContent, reveal: boolean) {
  switch (content.kind) {
    case 'quiz': return { kind: content.kind, passMark: content.passMark, attempts: content.attempts };
    case 'text': return { kind: content.kind, text: reveal ? content.text : null };
    case 'video':
    case 'link': return { kind: content.kind, url: reveal ? content.url : null };
    case 'document': return { kind: content.kind, documentId: reveal ? content.documentId : null };
  }
}

async function playerState(ctx: OperationContext, row: Pick<Enrolment, 'id' | 'itemVersionId' | 'version' | 'state'>, version: Version, revealActivity?: string) {
  const opens = await ctx.tx.selectDistinct({ activityKey: access.activityKey }).from(access).where(accessFor(ctx, row.id));
  const opened = new Set(opens.map(entry => entry.activityKey));
  const attempts = await ctx.tx.select().from(quizzes).where(and(org(ctx, quizzes), eq(quizzes.enrolmentId, row.id))).orderBy(desc(quizzes.number));
  const outcomes = await playerResults(ctx, row.id);
  return { id: row.id, itemId: version.itemId, itemVersionId: row.itemVersionId, title: version.definition.title, version: row.version, state: row.state,
    activities: version.definition.activities.flatMap((activity) => {
      const content = playerContent(activity);
      if (!content) return [];
      const last = attempts.find(entry => entry.activityKey === activity.key);
      const outcome = outcomes.get(activity.key)?.outcome;
      const wasOpened = opened.has(activity.key);
      const state = outcome ?? (last?.result ? 'retry' : wasOpened ? 'opened' : 'not_started');
      return [{ key: activity.key, title: content.title, required: activity.required, state, attempt: last ? attemptView(last) : null,
        content: learnerContent(content, activity.key === revealActivity) }];
    }) };
}

export async function readPlayer(ctx: OperationContext, id: Id) {
  const [row] = await visibleEnrolments(ctx, id);
  if (!row?.itemVersionId || !row.state || row.version === undefined) absent('learning_enrolment');
  const version = await findVersion(ctx, row.itemVersionId);
  if (!isPlayable(version)) absent('learning_player');
  return playerState(ctx, { id: row.id, itemVersionId: row.itemVersionId, state: row.state, version: row.version }, version);
}

async function visibleEnrolments(ctx: OperationContext, id?: Id) {
  return readWithAccess(ctx, { capability: learningMyRecords, selfOnly: true, subjectKind: enrolmentKind, tables: e, logAllClasses: true,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(e), ...select }).from(e).where(and(where,
      id
        ? scope(ctx, id)
        : and(org(ctx, e), isNull(e.sessionId),
            activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId }),
            activeOnly(ctx, { activity: playerActivity, person: e.personId, legalEntity: e.legalEntityId })),
    )).orderBy(desc(e.createdAt), desc(e.id)),
  });
}

export const myPlayerEnrolments = defineQuery('learning.myPlayerEnrolments', async (ctx) => {
  const rows = await visibleEnrolments(ctx);
  const visible = [];
  for (const row of rows) {
    if (!row.itemVersionId || !row.state || !['enrolled', 'in_progress', 'completed', 'failed'].includes(row.state)) continue;
    const version = await findVersion(ctx, row.itemVersionId);
    if (isPlayable(version)) visible.push({ id: row.id, title: version.definition.title, state: row.state, itemVersionId: version.id });
  }
  return visible;
});

async function playerResults(ctx: OperationContext, enrolmentId: Id) {
  const rows = await ctx.tx.select().from(results).where(and(org(ctx, results), eq(results.enrolmentId, enrolmentId))).orderBy(desc(results.revision));
  const latest = new Map<string, typeof results.$inferSelect>();
  for (const row of rows) if (!latest.has(row.activityKey)) latest.set(row.activityKey, row);
  return latest;
}

async function playActivity(ctx: CommandContext, raw: z.input<typeof playerActivityInput>) {
  const input = playerActivityInput.parse(raw);
  const { row, version, content, zone, now } = await openPlayer(ctx, input);
  const previousOpen = await openedActivity(ctx, row.id, input.activityKey);
  if (input.action === 'open') {
    if (content.kind === 'quiz') refuse('learning_use_start_attempt');
    let requestId = previousOpen?.requestId ?? undefined;
    if (content.kind === 'document' && !requestId) {
      const request = await requestAcceptanceFor(ctx, { documentId: content.documentId, personId: row.personId, relationshipId: row.relationshipId,
        subject: { kind: enrolmentKind, id: row.id } });
      if (request.versionId !== content.versionId || request.legalEntityId !== row.legalEntityId) refuse('learning_document_version_unavailable');
      requestId = request.id;
    }
    await logOpen(ctx, row, version, input.activityKey, requestId);
    const next = row.state === 'in_progress' ? row : await updateEnrolment(ctx, row, { state: 'in_progress' });
    return playerState(ctx, next, version, input.activityKey);
  }

  if (!previousOpen) refuse('learning_activity_not_opened');
  const outcomes = await playerResults(ctx, row.id);
  if (outcomes.has(input.activityKey)) refuse('learning_activity_already_recorded');
  let outcome: ActivityOutcome | 'retry' = 'completed';
  let evidenceId: Id | undefined;
  if (input.action === 'submit') {
    if (content.kind !== 'quiz') refuse('learning_activity_not_quiz');
    const attempt = await latestAttempt(ctx, row.id, input.activityKey);
    if (!attempt || attempt.id !== input.attemptId || attempt.result) refuse('learning_attempt_not_active');
    const about = { kind: quizAttemptKind, id: attempt.id };
    const [existing] = await collectionResponses(ctx, { collectionId: attempt.collectionId, about,
      respondentPersonIds: [row.personId], reader: { capability: learningMyRecords, subject: row } });
    if (!existing) await submitAnswers(ctx, { admissionId: attempt.admissionId, answers: input.answers });
    const answers = existing?.answers ?? input.answers;
    const score = scoreQuiz(content.questions, answers, content.passMark);
    const feedback = content.questions.map(question => ({ id: question.id, correct: answers[question.id] === question.correct,
      // Do not reveal the answer key through explanatory feedback before a retry.
      text: score.passed || attempt.number === content.attempts ? question.feedback : undefined }));
    await ctx.tx.update(quizzes).set({ result: { ...score, feedback } }).where(and(org(ctx, quizzes), eq(quizzes.id, attempt.id)));
    await recordAuditEvent(ctx, { action: 'learning.attempt.submitted', subject: { ...subject(row), ...about } });
    outcome = score.passed ? 'passed' : attempt.number < content.attempts ? 'retry' : 'failed';
    evidenceId = attempt.id;
  }
  else if (content.kind === 'document') {
    if (!previousOpen.requestId) refuse('learning_document_not_accepted');
    const status = await acceptanceStatus(ctx, { requestId: previousOpen.requestId });
    if (status.state !== 'accepted' || status.versionId !== content.versionId || !status.acceptanceId) refuse('learning_document_not_accepted');
    evidenceId = status.acceptanceId;
  }
  else if (content.kind === 'quiz') refuse('learning_use_quiz_submission');

  if (outcome !== 'retry') {
    const [saved] = await ctx.tx.insert(results).values({ organizationId: ctx.organization.id, enrolmentId: row.id, personId: row.personId,
      relationshipId: row.relationshipId, activityKey: input.activityKey, outcome, revision: 1, evidenceId, source: 'player', recordedBy: recorder(ctx),
    }).returning();
    outcomes.set(input.activityKey, saved!);
    await recordAuditEvent(ctx, { action: 'learning.activity.recorded', subject: { ...subject(row), id: saved!.id } });
  }
  const definition = version.definition;
  const completion = onlineCompletion(definition.activities, Object.fromEntries([...outcomes].map(([key, result]) => [key, result.outcome])));
  const next = await updateEnrolment(ctx, row, { state: completion === 'passed' || completion === 'completed'
    ? 'completed'
    : completion === 'failed' ? 'failed' : 'in_progress' });
  if (completion === 'passed' || completion === 'completed' || completion === 'failed') {
    const [first] = await ctx.tx.select({ openedAt: access.openedAt }).from(access).where(accessFor(ctx, row.id)).orderBy(access.openedAt).limit(1);
    const completedOn = Instant.inZone(now, zone).date;
    const personName = (await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'formal' })).get(row.personId) ?? absent('person');
    const technicalResponsible = definition.technicalResponsibleId ? await instructorSnapshot(ctx, definition.technicalResponsibleId) : null;
    const attempts = await ctx.tx.select().from(quizzes).where(and(org(ctx, quizzes), eq(quizzes.enrolmentId, row.id)));
    const record = await insertRecord(ctx, { enrolmentId: row.id, itemVersionId: version.id, relationshipId: row.relationshipId, personId: row.personId,
      legalEntityId: row.legalEntityId, completedOn, source: 'player', recordedBy: recorder(ctx), snapshot: {
        title: definition.title, personName, programme: definition.programme, discreet: definition.discreet, outcome: completion,
        startedOn: first ? Instant.inZone(first.openedAt, zone).date : completedOn,
        inPersonMinutes: 0, distanceMinutes: definition.distanceMinutes, intervals: [], instructors: [], technicalResponsible,
        trainingKind: 'initial', evidenceIds: [], pedagogicalProjectId: definition.pedagogicalProjectId,
        activityScores: attempts.flatMap(attempt => attempt.result && outcomes.get(attempt.activityKey)?.evidenceId === attempt.id
          ? [{ activityKey: attempt.activityKey, correct: attempt.result.correct, total: attempt.result.total, passMark: attempt.result.passMark }]
          : []),
        incompleteForInspection: !definition.programme || !technicalResponsible || (definition.distanceMinutes > 0 && (!definition.pedagogicalProjectId
          || !definition.revalidatedOn || definition.revalidatedOn < completedOn || !attempts.some(attempt => attempt.result?.passed))),
      },
    }, 'learning.record.player_completed');
    await publish(ctx, trainingCompleted, { subject: { ...subject(row), kind: trainingRecordKind, id: record.id }, legalEntityId: row.legalEntityId,
      data: { relationshipId: row.relationshipId, trainingRecordId: record.id } });
  }
  return playerState(ctx, next, version);
}
