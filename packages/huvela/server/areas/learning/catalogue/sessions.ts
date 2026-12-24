import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { population } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant } from '../../../kernel/time';
import { absent, learningManage, learningTeach, learningView, refuse, requireLearning, sessionKind } from './access';
import { findInstructor, findItem, findVersion } from './items';
import { type SessionPlan, type SessionState, changeSessionInput, scheduleSessionInput } from './model';
import { learningItemVersion, learningSession, learningSessionMember } from './schema';

type Session = typeof learningSession.$inferSelect;
const inOrg = (ctx: OperationContext) => eq(learningSession.organizationId, ctx.organization.id);

export async function findSession(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(learningSession).where(and(inOrg(ctx), eq(learningSession.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  return row ?? absent('training_session');
}

export function teachingScope(ctx: OperationContext) {
  return population(ctx, { capability: learningTeach, subjectKind: sessionKind, subject: {
    person: learningSession.id, legalEntity: learningSession.legalEntityId, record: learningSession.id,
  } });
}

export async function isOnTeachingTeam(ctx: OperationContext, sessionId: Id): Promise<boolean> {
  if (!ctx.can(learningTeach)) return false;
  const scope = await teachingScope(ctx);
  const [row] = await ctx.tx.select({ id: learningSession.id }).from(learningSession)
    .where(and(inOrg(ctx), eq(learningSession.id, sessionId), scope));
  return Boolean(row);
}

function normalizePlan(input: z.output<typeof changeSessionInput> | z.output<typeof scheduleSessionInput>): SessionPlan {
  const { dates, seats, waitingList, instructorIds, technicalResponsibleId, enrolmentDeadline, cancellationDeadline, trainingKind, reason } = input;
  const ordered = dates.map(date => ({ ...date, id: date.id ?? newId() })).sort((a, b) => Instant.compare(a.from, b.from));
  if (new Set(ordered.map(date => date.id)).size !== dates.length
    || ordered.some((date, index) => Instant.compare(date.from, date.to) >= 0 || (index > 0 && Instant.compare(ordered[index - 1]!.to, date.from) > 0))) {
    refuse('invalid_session_dates', 'invalid_input');
  }
  for (const deadline of [enrolmentDeadline, cancellationDeadline]) {
    if (deadline && Instant.compare(deadline, ordered[0]!.from) > 0) refuse('deadline_after_session_start', 'invalid_input');
  }
  if (trainingKind === 'eventual' && !reason) refuse('training_reason_required', 'invalid_input');
  return { dates: ordered, seats, waitingList, instructorIds: [...new Set(instructorIds)], technicalResponsibleId, enrolmentDeadline, cancellationDeadline, trainingKind, reason };
}

async function saveMembers(ctx: CommandContext, row: Session, programmeOwnerId?: Id) {
  const { instructorIds, technicalResponsibleId } = row.plan;
  const ids = [
    ...instructorIds.map(id => ({ id, role: 'instructor' as const })),
    ...(technicalResponsibleId ? [{ id: technicalResponsibleId, role: 'technical_responsible' as const }] : []),
    ...(programmeOwnerId ? [{ id: programmeOwnerId, role: 'programme_owner' as const }] : []),
  ];
  const values = await Promise.all(ids.map(async ({ id, role }) => {
    const instructor = await findInstructor(ctx, id);
    if (role === 'technical_responsible' && !instructor.details.mayBeTechnicalResponsible) refuse('technical_responsible_not_qualified');
    return { organizationId: ctx.organization.id, sessionId: row.id, instructorId: id, personId: instructor.personId, role };
  }));
  const removed = await ctx.tx.delete(learningSessionMember).where(and(eq(learningSessionMember.organizationId, ctx.organization.id), eq(learningSessionMember.sessionId, row.id))).returning({ id: learningSessionMember.id });
  const added = await ctx.tx.insert(learningSessionMember).values(values).returning({ id: learningSessionMember.id });
  await recordAuditEvent(ctx, { action: 'learning.session.team_set', subject: { kind: sessionKind, id: row.id },
    changes: [...removed, ...added].map(({ id }) => ({ table: learningSessionMember, id, fields: [learningSessionMember.sessionId] })) });
}

export const scheduleSession = defineCommand('learning.scheduleSession', async (ctx, input: z.input<typeof scheduleSessionInput>) => {
  requireLearning(ctx, learningManage);
  const parsed = scheduleSessionInput.parse(input);
  const version = await findVersion(ctx, parsed.itemVersionId);
  if ((await findItem(ctx, version.itemId, true)).state !== 'published') refuse('item_not_published');
  await getLegalEntity(ctx, { id: parsed.legalEntityId });
  const plan = normalizePlan(parsed);
  plan.technicalResponsibleId ??= version.definition.technicalResponsibleId;
  const [row] = await ctx.tx.insert(learningSession).values({ organizationId: ctx.organization.id, itemVersionId: version.id, legalEntityId: parsed.legalEntityId, plan, state: 'planned' }).returning();
  await saveMembers(ctx, row!, version.definition.programmeOwnerId);
  await recordAuditEvent(ctx, { action: 'learning.session.scheduled', subject: { kind: sessionKind, id: row!.id } });
  return row!;
});

const transitions: Record<SessionState, readonly SessionState[]> = {
  planned: ['open'], open: ['closed'], closed: ['held'], held: [], sealed: [], cancelled: [],
};

export const changeSession = defineCommand('learning.changeSession', async (ctx, input: z.input<typeof changeSessionInput>) => {
  requireLearning(ctx, learningManage);
  const parsed = changeSessionInput.parse(input);
  const row = await findSession(ctx, parsed.sessionId, true);
  ctx.expectVersion(row.version);
  const state = parsed.state ?? row.state;
  if (row.state === 'sealed' || row.state === 'cancelled' || (state !== row.state && !transitions[row.state].includes(state))) refuse('session_transition');
  const version = await findVersion(ctx, row.itemVersionId);
  const plan = normalizePlan(parsed);
  plan.technicalResponsibleId ??= version.definition.technicalResponsibleId;
  // Once roll-call can begin, do not move or re-identify the dates it refers to.
  const datesChanged = plan.dates.length !== row.plan.dates.length || plan.dates.some((date, index) => {
    const old = row.plan.dates[index];
    return !old || old.id !== date.id || old.from !== date.from || old.to !== date.to || old.zone !== date.zone || old.place !== date.place;
  });
  if (row.state !== 'planned' && datesChanged) refuse('session_dates_fixed');
  const [updated] = await ctx.tx.update(learningSession).set({ plan, state, version: row.version + 1 }).where(and(inOrg(ctx), eq(learningSession.id, row.id))).returning();
  await saveMembers(ctx, updated!, version.definition.programmeOwnerId);
  await recordAuditEvent(ctx, { action: 'learning.session.changed', subject: { kind: sessionKind, id: row.id } });
  return updated!;
});

export const cancelSession = defineCommand('learning.cancelSession', async (ctx, input: { sessionId: Id; reason: string }) => {
  requireLearning(ctx, learningManage);
  const row = await findSession(ctx, input.sessionId, true);
  ctx.expectVersion(row.version);
  const reason = input.reason.trim();
  if (!reason) refuse('cancellation_reason_required', 'invalid_input');
  if (row.state === 'sealed' || row.state === 'cancelled' || row.state === 'held') refuse('session_not_cancellable');
  const [updated] = await ctx.tx.update(learningSession).set({ state: 'cancelled', version: row.version + 1 }).where(and(inOrg(ctx), eq(learningSession.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: 'learning.session.cancelled', reason, subject: { kind: sessionKind, id: row.id } });
  return updated!;
});

async function sessionList(ctx: OperationContext, scope = sql`true`, sessionId?: Id) {
  const rows = await ctx.tx.select({ session: learningSession, definition: learningItemVersion.definition }).from(learningSession)
    .innerJoin(learningItemVersion, and(eq(learningItemVersion.organizationId, ctx.organization.id), eq(learningItemVersion.id, learningSession.itemVersionId)))
    .where(and(inOrg(ctx), scope, sessionId ? eq(learningSession.id, sessionId) : undefined));
  return rows.map(({ session, definition }) => ({ ...session, title: definition.discreet ? null : definition.title }));
}

export const sessions = defineQuery('learning.sessions', async (ctx, input: { sessionId?: Id }) => {
  requireLearning(ctx, learningView);
  return sessionList(ctx, undefined, input.sessionId);
});

export function administratorSessions(ctx: OperationContext) {
  return population(ctx, { capability: learningView, subjectKind: sessionKind, subject: {
    person: learningSession.id, legalEntity: learningSession.legalEntityId, record: learningSession.id,
  } }).then(scope => sessionList(ctx, scope));
}

export const sessionsITeach = defineQuery('learning.sessionsITeach', async (ctx, input: { sessionId?: Id }) => {
  requireLearning(ctx, learningTeach);
  const scope = await teachingScope(ctx);
  return sessionList(ctx, scope, input.sessionId);
});
