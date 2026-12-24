import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate } from '../../../kernel/time';
import { absent, learningRecord, learningTeach, learningView, refuse, sessionKind } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import { findSession, isOnTeachingTeam } from '../catalogue/sessions';
import { attendanceInput } from './model';
import { learningActivityResult, learningAttendance } from './schema';

export const recorder = (ctx: OperationContext) => ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.kind;

export async function mutableSession(ctx: OperationContext, id: Id) {
  const session = await findSession(ctx, id, true);
  const teaching = await isOnTeachingTeam(ctx, id);
  if (!teaching && !ctx.can(learningRecord)) absent('training_session');
  if (!['open', 'closed', 'held'].includes(session.state)) refuse('session_not_recordable');
  return { session, teaching };
}

export async function subjectFor(ctx: OperationContext, relationshipId: Id, date: LocalDate, legalEntityId?: Id) {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts || (legalEntityId && facts.legalEntityId !== legalEntityId) || LocalDate.isAfter(facts.start, date)
    || (facts.end && LocalDate.isBefore(facts.end, date))) absent('employment_relationship');
  return facts;
}

const marksWhere = (ctx: OperationContext, sessionId: Id) => and(eq(learningAttendance.organizationId, ctx.organization.id), eq(learningAttendance.sessionId, sessionId));

export const recordAttendance = defineCommand('learning.recordAttendance', async (ctx, input: z.input<typeof attendanceInput>) => {
  const { sessionId, sessionDateId, rows } = attendanceInput.parse(input);
  const { session, teaching } = await mutableSession(ctx, sessionId);
  ctx.expectVersion(session.version);
  const date = session.plan.dates.find(day => day.id === sessionDateId) ?? absent('session_date');
  if (Instant.isAfter(date.to, ctx.clock.now())) refuse('session_date_in_future');
  if (new Set(rows.map(row => row.relationshipId)).size !== rows.length) refuse('duplicate_attendance_row', 'invalid_input');
  const seen = await ctx.tx.selectDistinct({ relationshipId: learningAttendance.relationshipId }).from(learningAttendance).where(marksWhere(ctx, sessionId));
  const roster = new Set(seen.map(row => row.relationshipId));
  // Only staff can establish the roster. Involvement must not let an instructor look up arbitrary people.
  if (teaching && !ctx.can(learningRecord) && rows.some(row => !roster.has(row.relationshipId))) absent('roster_member');
  if (new Set([...roster, ...rows.map(row => row.relationshipId)]).size > session.plan.seats) refuse('session_full');
  const result: Id[] = [];
  for (const { relationshipId, mark } of rows) {
    if (mark.state === 'partial' && (Instant.isBefore(mark.from, date.from) || Instant.isAfter(mark.to, date.to) || !Instant.isBefore(mark.from, mark.to))) refuse('invalid_partial_interval', 'invalid_input');
    const subject = await subjectFor(ctx, relationshipId, Instant.inZone(date.from, date.zone).date, session.legalEntityId);
    if (!teaching || !roster.has(relationshipId)) await authorize(ctx, { capability: learningRecord, subject, classes: ['development'] });
    const [prior] = await ctx.tx.select().from(learningAttendance).where(and(marksWhere(ctx, sessionId), eq(learningAttendance.sessionDateId, sessionDateId), eq(learningAttendance.relationshipId, relationshipId)))
      .orderBy(desc(learningAttendance.revision)).limit(1);
    const [saved] = await ctx.tx.insert(learningAttendance).values({ organizationId: ctx.organization.id, sessionId, sessionDateId, relationshipId,
      personId: subject.personId, legalEntityId: subject.legalEntityId, revision: (prior?.revision ?? 0) + 1, mark, recordedBy: recorder(ctx),
    }).returning();
    result.push(saved!.id);
    await recordAuditEvent(ctx, { action: 'learning.roll_call.recorded', subject: { kind: sessionKind, id: saved!.id,
      personId: subject.personId, employmentRelationshipId: relationshipId, legalEntityId: subject.legalEntityId } });
  }
  return result;
});

export const sessionActivityInput = z.object({ sessionId: Id.schema, relationshipId: Id.schema, activityKey: z.string(), outcome: z.enum(['completed', 'passed', 'failed']), evidenceId: Id.schema.optional() });

export async function writeActivity(ctx: CommandContext, raw: z.input<typeof sessionActivityInput>, practical: boolean) {
  const input = sessionActivityInput.parse(raw);
  const { session, teaching } = await mutableSession(ctx, input.sessionId);
  ctx.expectVersion(session.version);
  const [member] = await ctx.tx.select().from(learningAttendance).where(and(marksWhere(ctx, session.id), eq(learningAttendance.relationshipId, input.relationshipId))).limit(1);
  if (!member) absent('roster_member');
  const subject = { personId: member.personId, relationshipId: member.relationshipId, legalEntityId: member.legalEntityId };
  if (!teaching || !practical) await authorize(ctx, { capability: learningRecord, subject, classes: ['development'] });
  const definition = (await findVersion(ctx, session.itemVersionId)).definition;
  const activity = definition.activities.find(candidate => candidate.key === input.activityKey);
  if (!activity || activity.kind === 'session_attendance' || practical !== (activity.kind === 'practical_signoff')) refuse('activity_kind_mismatch');
  if (['document', 'quiz', 'external_upload'].includes(activity.kind) && !input.evidenceId) refuse('activity_evidence_required');
  const t = learningActivityResult;
  const [old] = await ctx.tx.select({ revision: t.revision }).from(t).where(and(eq(t.organizationId, ctx.organization.id), eq(t.sessionId, session.id), eq(t.relationshipId, input.relationshipId), eq(t.activityKey, input.activityKey))).orderBy(desc(t.revision)).limit(1);
  const [saved] = await ctx.tx.insert(t).values({ ...input, organizationId: ctx.organization.id, personId: member.personId,
    revision: (old?.revision ?? 0) + 1, source: practical ? 'evaluator' : 'staff', recordedBy: recorder(ctx),
  }).returning();
  await recordAuditEvent(ctx, { action: 'learning.activity.recorded', subject: { kind: sessionKind, id: saved!.id,
    personId: subject.personId, employmentRelationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId } });
  return saved!.id;
}

export const signOff = defineCommand('learning.signOff', async (ctx, input: z.input<typeof sessionActivityInput>) => writeActivity(ctx, input, true));

export const sessionRoster = defineQuery('learning.sessionRoster', async (ctx, { sessionId, teachingOnly }: { sessionId: Id; teachingOnly?: boolean }) => {
  const teaching = await isOnTeachingTeam(ctx, sessionId);
  if (teachingOnly && !teaching) absent('training_session');
  const capability = teaching ? learningTeach : learningView;
  if (!ctx.can(capability)) absent('training_session');
  const t = learningAttendance;
  const marks = await readWithAccess(ctx, {
    capability, subjectKind: sessionKind, tables: t, logAllClasses: true,
    subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId, record: t.sessionId },
    query: ({ where, select }) => ctx.tx.select({ id: t.id, personId: t.personId, relationshipId: t.relationshipId,
      sessionDateId: t.sessionDateId, mark: t.mark, ...select,
    }).from(t).where(and(marksWhere(ctx, sessionId), where)).orderBy(desc(t.revision)),
  });
  const peopleIds = [...new Set(marks.flatMap(mark => mark.personId ? [mark.personId] : []))];
  const names = await people(ctx).displayNames(ctx, { personIds: peopleIds, purpose: 'everyday' });
  const roster = new Map<Id, { relationshipId: Id; name: string; marks: Record<string, z.output<typeof attendanceInput>['rows'][number]['mark']> }>();
  for (const entry of marks) {
    if (!entry.personId || !entry.relationshipId || !entry.sessionDateId || !entry.mark) continue;
    const row = roster.get(entry.relationshipId) ?? { relationshipId: entry.relationshipId, name: names.get(entry.personId) ?? '', marks: {} };
    row.marks[entry.sessionDateId] ??= entry.mark;
    roster.set(entry.relationshipId, row);
  }
  return [...roster.values()].sort((a, b) => a.name.localeCompare(b.name));
});
