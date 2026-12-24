import { and, desc, eq, exists, getTableColumns, inArray, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { Instant } from '../../../kernel/time';
import { absent, learningCorrect, learningMyRecords, learningRecord, learningView, refuse, trainingRecordKind } from '../catalogue/access';
import { findInstructor, findVersion } from '../catalogue/items';
import { learningSession } from '../catalogue/schema';
import { statutoryOn } from '../certifications/policies';
import { mutableSession, recorder } from './attendance';
import { type ActivityOutcome, completion } from './domain/completion';
import type { AttendedInterval, InstructorSnapshot, RecordSnapshot } from './model';
import { learningActivityResult, learningAttendance, learningCertificate, learningPlayerAccess, learningTrainingRecord } from './schema';

const interval = z.object({ from: Instant.schema, to: Instant.schema, place: z.string() });
const eventData = z.object({ relationshipId: Id.schema, sessionDates: z.array(interval), counts_as_work: z.enum(['required', 'policy']), trainingRecordId: Id.schema });
export const attendanceRecorded = defineEventType('learning.attendance.recorded.v1', eventData);
export const attendanceCorrected = defineEventType('learning.attendance.corrected.v1', eventData.extend({ supersedesId: Id.schema, previousDates: z.array(interval).optional() }));
export const trainingCompleted = defineEventType('learning.training.completed.v1', z.object({ relationshipId: Id.schema, trainingRecordId: Id.schema }));
export const recordSuperseded = defineEventType('learning.record.superseded.v1', z.object({ trainingRecordId: Id.schema, supersedesId: Id.schema }));

type RecordRow = typeof learningTrainingRecord.$inferSelect;
const t = learningTrainingRecord;
const inOrg = (ctx: OperationContext) => eq(t.organizationId, ctx.organization.id);
const duration = ({ from, to }: Pick<AttendedInterval, 'from' | 'to'>) => Instant.toEpochMilliseconds(to) - Instant.toEpochMilliseconds(from);

export async function findRecord(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(t).where(and(inOrg(ctx), eq(t.id, id)));
  return row ?? absent('training_record');
}

/** Minimal evidence for the Competencies subscriber; the record pins the immutable item version. */
export async function completedItemCompetencies(ctx: OperationContext, id: Id) {
  const row = await findRecord(ctx, id);
  if (!row.itemVersionId || !['completed', 'passed'].includes(row.snapshot.outcome)) return null;
  const item = await findVersion(ctx, row.itemVersionId);
  return { personId: row.personId, completedOn: row.completedOn, competencyVersionIds: item.definition.competencyVersionIds ?? [] };
}

/** Reason-free, currently standing attendance. Used only by the Worktime treatment adapter. */
export async function requiredTrainingAttendance(ctx: OperationContext, relationshipIds: readonly Id[]) {
  if (relationshipIds.length === 0) return [];
  const newer = alias(t, 'newer_training_record');
  const rows = await ctx.tx.select().from(t).where(and(inOrg(ctx), inArray(t.relationshipId, [...relationshipIds]),
    notExists(ctx.tx.select({ id: newer.id }).from(newer).where(and(eq(newer.organizationId, ctx.organization.id), eq(newer.supersedesId, t.id))))));
  return rows.filter(row => row.snapshot.countsAsWork === 'required').map(row => ({
    relationshipId: row.relationshipId, recordId: row.id, intervals: row.snapshot.intervals.map(({ from, to }) => ({ from, to })),
  }));
}

export async function instructorSnapshot(ctx: OperationContext, id: Id): Promise<InstructorSnapshot> {
  const instructor = await findInstructor(ctx, id);
  const { name, qualification, registration } = instructor.details;
  return { personId: instructor.personId, name, qualification, registration };
}

const subjectOf = (row: RecordRow) => ({ kind: trainingRecordKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId });

export async function insertRecord(ctx: CommandContext, values: Omit<typeof t.$inferInsert, 'organizationId'>, action: string, reason?: string) {
  const [row] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, ...values }).onConflictDoNothing().returning();
  if (!row) refuse('training_record_already_exists');
  await recordAuditEvent(ctx, { action, reason, subject: { kind: trainingRecordKind, id: row.id,
    personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId } });
  return row;
}

export const sealSession = defineCommand('learning.sealSession', async (ctx, { sessionId }: { sessionId: Id }) => {
  const { session, teaching } = await mutableSession(ctx, sessionId);
  ctx.expectVersion(session.version);
  const dates = session.plan.dates;
  if (session.state !== 'held' || dates.some(date => Instant.isAfter(date.to, ctx.clock.now()))) refuse('session_not_held');
  const definition = (await findVersion(ctx, session.itemVersionId)).definition;
  const a = learningAttendance;
  const marks = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.sessionId, sessionId))).orderBy(desc(a.revision));
  const roster = new Map<Id, { personId: Id; marks: Map<Id, (typeof marks)[number]['mark']> }>();
  for (const row of marks) {
    const member = roster.get(row.relationshipId) ?? { personId: row.personId, marks: new Map() };
    if (!member.marks.has(row.sessionDateId)) member.marks.set(row.sessionDateId, row.mark);
    roster.set(row.relationshipId, member);
  }
  if (!roster.size || [...roster.values()].some(member => dates.some(date => !member.marks.has(date.id)))) refuse('roll_call_incomplete');
  const aResult = learningActivityResult;
  const results = await ctx.tx.select().from(aResult).where(and(eq(aResult.organizationId, ctx.organization.id), eq(aResult.sessionId, sessionId))).orderBy(desc(aResult.revision));
  const instructors = await Promise.all(session.plan.instructorIds.map(id => instructorSnapshot(ctx, id)));
  const technicalResponsible = session.plan.technicalResponsibleId ? await instructorSnapshot(ctx, session.plan.technicalResponsibleId) : null;
  const names = await people(ctx).displayNames(ctx, { personIds: [...roster.values()].map(member => member.personId), purpose: 'formal' });
  const first = dates[0]!;
  const last = dates[dates.length - 1]!;
  const startedOn = Instant.inZone(first.from, first.zone).date;
  const completedOn = Instant.inZone(last.to, last.zone).date;
  const standards = definition.trainingStandard ? await statutoryOn(ctx, session.legalEntityId, completedOn) : null;
  const countsAsWork = definition.trainingStandard && standards?.status === 'found'
    && Object.hasOwn(standards.content.certifications, definition.trainingStandard)
    ? 'required'
    : 'policy';
  const recordIds: Id[] = [];
  let noShow = 0;
  let incomplete = 0;
  for (const [relationshipId, member] of roster) {
    const subject = { relationshipId, personId: member.personId, legalEntityId: session.legalEntityId };
    if (!teaching) await authorize(ctx, { capability: learningRecord, subject, classes: ['development'] });
    const intervals = dates.flatMap((date) => {
      const mark = member.marks.get(date.id);
      if (mark?.state === 'present') return [{ from: date.from, to: date.to, place: date.place }];
      if (mark?.state === 'partial') return [{ from: mark.from, to: mark.to, place: date.place }];
      return [];
    });
    const outcomes: Record<string, ActivityOutcome> = Object.create(null);
    const evidenceIds: Id[] = [];
    for (const result of results) {
      if (result.relationshipId !== relationshipId || Object.hasOwn(outcomes, result.activityKey)) continue;
      outcomes[result.activityKey] = result.outcome;
      if (result.evidenceId) evidenceIds.push(result.evidenceId);
    }
    const attended = intervals.reduce((sum, entry) => sum + duration(entry), 0);
    const outcome = completion(definition.activities, outcomes, { scheduled: dates.reduce((sum, entry) => sum + duration(entry), 0), attended, minimum: definition.minimumAttendance });
    if (outcome === 'no_show') {
      noShow += 1;
      continue;
    }
    if (outcome === 'incomplete') {
      incomplete += 1;
      continue;
    }
    const personName = names.get(member.personId) ?? absent('person');
    const snapshot: RecordSnapshot = {
      title: definition.title, personName, discreet: definition.discreet, programme: definition.programme, startedOn, outcome,
      inPersonMinutes: attended / 60000, distanceMinutes: definition.distanceMinutes, intervals, instructors, technicalResponsible,
      trainingKind: session.plan.trainingKind, reason: session.plan.reason, evidenceIds, countsAsWork,
      incompleteForInspection: !definition.programme || !technicalResponsible,
    };
    const row = await insertRecord(ctx, { ...subject, sessionId, itemVersionId: session.itemVersionId, completedOn, source: 'session', recordedBy: recorder(ctx), snapshot }, 'learning.record.sealed');
    const eventSubject = subjectOf(row);
    await publish(ctx, attendanceRecorded, { subject: eventSubject, legalEntityId: row.legalEntityId, data: { relationshipId, sessionDates: intervals, counts_as_work: countsAsWork, trainingRecordId: row.id } });
    await publish(ctx, trainingCompleted, { subject: eventSubject, legalEntityId: row.legalEntityId, data: { relationshipId, trainingRecordId: row.id } });
    recordIds.push(row.id);
  }
  await ctx.tx.update(learningSession).set({ state: 'sealed', version: session.version + 1 }).where(and(eq(learningSession.organizationId, ctx.organization.id), eq(learningSession.id, sessionId)));
  await recordAuditEvent(ctx, { action: 'learning.session.sealed', subject: { kind: 'training_session', id: sessionId, legalEntityId: session.legalEntityId } });
  return { recordIds, noShow, incomplete };
});

export const correctRecord = defineCommand('learning.correctRecord', async (ctx, input: { recordId: Id; reason: string; outcome?: ActivityOutcome; programme?: string; intervals?: AttendedInterval[] }) => {
  const prior = await findRecord(ctx, input.recordId);
  await authorize(ctx, { capability: learningCorrect, subject: prior, classes: ['development'] });
  const reason = input.reason.trim();
  if (!reason) refuse('correction_reason_required', 'invalid_input');
  const intervals = input.intervals ? z.array(interval).parse(input.intervals).sort((a, b) => Instant.compare(a.from, b.from)) : prior.snapshot.intervals;
  if (intervals.some((x, index) => duration(x) <= 0 || (index > 0 && Instant.isAfter(intervals[index - 1]!.to, x.from)))) refuse('invalid_corrected_intervals', 'invalid_input');
  const snapshot = { ...prior.snapshot, outcome: input.outcome ?? prior.snapshot.outcome, programme: input.programme ?? prior.snapshot.programme, intervals,
    inPersonMinutes: input.intervals ? intervals.reduce((sum, x) => sum + duration(x), 0) / 60000 : prior.snapshot.inPersonMinutes,
  };
  const row = await insertRecord(ctx, {
    sessionId: prior.sessionId, enrolmentId: prior.enrolmentId, itemVersionId: prior.itemVersionId, relationshipId: prior.relationshipId, personId: prior.personId,
    legalEntityId: prior.legalEntityId, completedOn: prior.completedOn, snapshot, supersedesId: prior.id, source: 'correction', recordedBy: recorder(ctx),
  }, 'learning.record.corrected', reason);
  await publish(ctx, recordSuperseded, { subject: subjectOf(row), legalEntityId: row.legalEntityId, data: { trainingRecordId: row.id, supersedesId: prior.id } });
  if (row.sessionId) await publish(ctx, attendanceCorrected, { subject: subjectOf(row), legalEntityId: row.legalEntityId, data: {
    relationshipId: row.relationshipId, sessionDates: intervals, previousDates: prior.snapshot.intervals,
    counts_as_work: snapshot.countsAsWork ?? 'policy', trainingRecordId: row.id, supersedesId: prior.id,
  } });
  return row;
});

export const records = defineQuery('learning.records', async (ctx, input: { personId?: Id; sessionId?: Id; recordId?: Id; mine?: boolean; inspection?: boolean; issuedCertificateOnly?: boolean }) => {
  if (input.inspection && !input.recordId) refuse('learning_inspection_requires_record', 'invalid_input');
  const rows = await readWithAccess(ctx, {
    capability: input.inspection ? 'huvela.learning.compliance' : input.mine ? learningMyRecords : learningView, selfOnly: input.mine,
    subjectKind: trainingRecordKind, tables: t, logAllClasses: true,
    subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), ...select }).from(t).where(and(inOrg(ctx), where,
      input.personId ? eq(t.personId, input.personId) : undefined,
      input.sessionId ? eq(t.sessionId, input.sessionId) : undefined,
      input.recordId ? eq(t.id, input.recordId) : undefined,
      input.issuedCertificateOnly
        ? exists(ctx.tx.select({ id: learningCertificate.id }).from(learningCertificate).where(and(
            eq(learningCertificate.organizationId, ctx.organization.id), eq(learningCertificate.recordId, t.id),
          )))
        : undefined,
    )).orderBy(desc(t.completedOn), desc(t.createdAt)),
  });
  return Promise.all(rows.map(async ({ allowedBy, ...row }) => {
    const a = learningPlayerAccess;
    const discreet = !!row.snapshot?.discreet && allowedBy.rule !== 'self';
    const distanceAccess = input.inspection && row.snapshot && !discreet && row.enrolmentId
      ? await ctx.tx.select({ activityKey: a.activityKey, openedAt: a.openedAt, itemVersionId: a.itemVersionId }).from(a)
          .where(and(eq(a.organizationId, ctx.organization.id), eq(a.enrolmentId, row.enrolmentId), eq(a.distance, true))).orderBy(a.openedAt, a.id)
      : undefined;
    return { ...row, ...(distanceAccess ? { distanceAccess } : {}), snapshot: discreet && row.snapshot
      ? {
          discreet: true as const, outcome: row.snapshot.outcome, inPersonMinutes: row.snapshot.inPersonMinutes, distanceMinutes: row.snapshot.distanceMinutes,
        }
      : row.snapshot };
  }));
});
