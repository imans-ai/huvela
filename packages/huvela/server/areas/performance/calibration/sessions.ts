import { and, eq, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { today } from '../../../kernel/time';
import { findCycle } from '../cycles/cycles';
import { performanceReview } from '../cycles/schema';
import { lockReview } from '../reviews/access';
import { performanceConclusion } from '../reviews/schema';
import { notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import { findScale, findTemplateVersion } from '../templates/templates';
import { potentialScaleOf } from '../templates/talent';
import { PERFORMANCE_CALIBRATE, authorizeCalibration, calibrationKind } from './access';
import { type Review, appendDecision, changed, decisionsOf, effectiveRatings, requiredText } from './decisions';
import { performanceCalibrationDecision as decision, performanceCalibrationSession as session } from './schema';

export type Session = typeof session.$inferSelect;
const scoped = (ctx: OperationContext) => eq(session.organizationId, ctx.organization.id);
const invalid = (rule: string) => refuse('domain_rule_violated', rule);

export const calibrationFinished = defineNotificationType({
  key: 'performance.calibration_finished',
  categoryKey: 'huvela.performance.calibration.title',
  labelKey: 'huvela.performance.calibration.finished',
  titleKey: 'huvela.performance.calibration.finished',
  bodyKey: 'huvela.performance.calibration.changed_count',
  params: { count: null },
  channels: ['in_app'], mandatory: false, sensitivity: 'normal',
  link: () => '/huvela/team/performance',
});

export async function sessionOf(ctx: OperationContext, id: Id, lock = false): Promise<Session> {
  const query = ctx.tx.select().from(session).where(and(scoped(ctx), eq(session.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw notFound('performance_calibration_session');
  return row;
}

async function facilitated(ctx: CommandContext, id: Id, state: Session['state']) {
  requirePermission(ctx, PERFORMANCE_CALIBRATE);
  const row = await sessionOf(ctx, id, true);
  if (row.facilitator !== await linkedPersonOf(ctx)) throw notFound('performance_calibration_session');
  ctx.expectVersion(row.version);
  if (row.state !== state) throw invalid('calibration_state');
  return row;
}

async function changeSession(ctx: CommandContext, row: Session, values: Partial<typeof session.$inferInsert>, action: string) {
  const [updated] = await ctx.tx.update(session).set({ ...values, version: row.version + 1 }).where(and(scoped(ctx), eq(session.id, row.id))).returning();
  await recordAuditEvent(ctx, { action, subject: { kind: calibrationKind, id: row.id }, changes: [{ table: session, id: row.id, fields: [session.state, session.notes, session.reviewIds, session.participants, session.guideline, session.name, session.facilitator] }] });
  return updated!;
}

async function eligible(ctx: CommandContext, cycleId: Id, id: Id, states: readonly Review['state'][]) {
  const row = await lockReview(ctx, id);
  if (row.cycleId !== cycleId) throw notFound('performance_review');
  await authorizeCalibration(ctx, row);
  if (!row.conclusionId || row.conclusionState !== 'approved' || row.ratingOutcome !== 'rated' || !states.includes(row.state)) throw invalid('calibration_review_state');
  return { ...row, conclusionId: row.conclusionId };
}

export interface SaveSessionInput {
  id?: Id;
  cycleId: Id;
  name: string;
  facilitator?: Id;
  reviewIds: readonly Id[];
  participants?: readonly Id[];
  guideline?: Record<string, number> | null;
}

const idsOf = (values: readonly Id[]) => {
  if (!Array.isArray(values) || values.length > 500 || values.some(value => !Id.schema.safeParse(value).success)) throw refuse('invalid_input', 'calibration_ids');
  return [...new Set(values)].sort();
};

export const saveSession = defineCommand('performance.saveSession', async (ctx, input: SaveSessionInput) => {
  requirePermission(ctx, PERFORMANCE_CALIBRATE);
  const actor = await linkedPersonOf(ctx);
  if (!actor) throw refuse('no_access', 'calibration_facilitator');
  const previous = input.id ? await facilitated(ctx, input.id, 'draft') : null;
  const cycle = await findCycle(ctx, input.cycleId, { lock: true });
  if (cycle.state !== 'running' || (previous && previous.cycleId !== cycle.id)) throw invalid('calibration_state');
  const version = await findTemplateVersion(ctx, cycle.templateVersionId);
  const scale = version.ratingScaleId ? await findScale(ctx, version.ratingScaleId) : null;
  if (!scale) throw invalid('calibration_review_state');
  const reviewIds = idsOf(input.reviewIds);
  if (reviewIds.length === 0) throw refuse('invalid_input', 'calibration_ids', ['reviewIds']);
  const covered = [];
  for (const id of reviewIds) covered.push(await eligible(ctx, cycle.id, id, ['ready', 'calibrating']));
  const facilitator = input.facilitator ?? actor;
  if (covered.some(review => review.personId === facilitator)) throw invalid('calibration_conflict');
  const excluded = new Set(covered.map(review => review.personId));
  const defaults: Id[] = [];
  if (input.participants === undefined) {
    for (const review of covered) {
      if (review.reviewingManagerPersonId) defaults.push(review.reviewingManagerPersonId);
      if (!review.reviewingManagerRelationshipId) continue;
      const manager = await people(ctx).managerOf(ctx, { relationshipId: review.reviewingManagerRelationshipId, on: today(ctx.clock, cycle.timeZone) });
      if (!manager.relationshipId) continue;
      const employment = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
      if (employment) defaults.push(employment.personId);
    }
  }
  const participants = idsOf(input.participants ?? defaults.filter(id => !excluded.has(id))).filter(id => id !== facilitator);
  if (participants.some(id => excluded.has(id))) throw invalid('calibration_conflict');
  const guideline = input.guideline ?? null;
  if (guideline && (Object.keys(guideline).length !== scale.labels.length || scale.labels.some((label) => {
    const value = guideline[label.code];
    return value === undefined || !Number.isFinite(value) || value < 0 || value > 100;
  }) || Math.abs(Object.values(guideline).reduce((a, b) => a + b, 0) - 100) > 0.000001)) throw refuse('invalid_input', 'calibration_guideline', ['guideline']);
  const values = { cycleId: cycle.id, name: requiredText(input.name, 'name', 200), facilitator, participants, reviewIds, guideline };
  if (previous) return changeSession(ctx, previous, values, 'performance.calibration.draft_saved');
  const id = newId();
  const [row] = await ctx.tx.insert(session).values({ ...values, id, organizationId: ctx.organization.id, state: 'draft' }).returning();
  await recordAuditEvent(ctx, { action: 'performance.calibration.draft_saved', subject: { kind: calibrationKind, id }, changes: [{ table: session, id, fields: [session.name, session.facilitator, session.reviewIds, session.participants, session.guideline, session.state] }] });
  return row!;
});

async function setReviewState(ctx: CommandContext, row: Review, state: Review['state'], returned = false) {
  await ctx.tx.update(performanceReview).set({ state, conclusionState: returned ? 'returned' : row.conclusionState, version: row.version + 1, updatedAt: ctx.clock.now() }).where(eq(performanceReview.id, row.id));
  await recordAuditEvent(ctx, { action: 'performance.calibration.review_progressed', subject: { kind: reviewKind, id: row.id, personId: row.personId }, changes: [{ table: performanceReview, id: row.id, fields: [performanceReview.state, performanceReview.conclusionState] }] });
}

export const openSession = defineCommand('performance.openSession', async (ctx, input: { sessionId: Id }) => {
  const row = await facilitated(ctx, input.sessionId, 'draft');
  if ((await findCycle(ctx, row.cycleId)).state !== 'running') throw invalid('calibration_state');
  for (const id of row.reviewIds) {
    const review = await eligible(ctx, row.cycleId, id, ['ready', 'calibrating']);
    const [overlap] = await ctx.tx.select({ id: session.id }).from(session).where(and(scoped(ctx), eq(session.state, 'open'), sql`${session.reviewIds} ? ${id}`));
    if (overlap || (await decisionsOf(ctx, review.conclusionId)).some(entry => entry.action !== 'sent_back')) throw invalid('calibration_already_covered');
    await setReviewState(ctx, review, 'calibrating');
  }
  return changeSession(ctx, row, { state: 'open' }, 'performance.calibration.opened');
});

type SessionReview = { sessionId: Id; reviewId: Id };
async function inSession(ctx: CommandContext, input: SessionReview) {
  const row = await facilitated(ctx, input.sessionId, 'open');
  if (!row.reviewIds.includes(input.reviewId)) throw notFound('performance_review');
  const review = await eligible(ctx, row.cycleId, input.reviewId, ['calibrating']);
  const trail = await decisionsOf(ctx, review.conclusionId);
  if (trail.some(entry => entry.action === 'sent_back' || entry.action === 'waived')) throw invalid('calibration_review_state');
  return { row, review, trail };
}

export const recordDecision = defineCommand('performance.recordDecision', async (ctx, input: SessionReview & { field: 'overall' | 'potential'; newValue: string; proposedBy: Id; justification: string }) => {
  const { row, review, trail } = await inSession(ctx, input);
  if (input.proposedBy !== row.facilitator && !row.participants.includes(input.proposedBy)) throw invalid('calibration_conflict');
  const [conclusion] = await ctx.tx.select().from(performanceConclusion).where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.id, review.conclusionId)));
  if (!conclusion) throw notFound('performance_review');
  const template = await findTemplateVersion(ctx, (await findCycle(ctx, row.cycleId)).templateVersionId);
  const ratings = effectiveRatings(conclusion, trail);
  const labels = input.field === 'overall' && template.ratingScaleId
    ? (await findScale(ctx, template.ratingScaleId)).labels
    : input.field === 'potential' && template.definition.potentialScaleId && conclusion.potential ? (await potentialScaleOf(ctx, template.definition.potentialScaleId)).labels : [];
  if (!labels.some(label => label.code === input.newValue) || ratings[input.field] === input.newValue) throw refuse('invalid_input', 'calibration_rating', ['newValue']);
  await appendDecision(ctx, review, review.conclusionId, { action: input.field, sessionId: row.id, previous: ratings[input.field], value: input.newValue, proposedBy: input.proposedBy, reason: requiredText(input.justification, 'justification') });
  return changeSession(ctx, row, {}, 'performance.calibration.updated');
});

export const confirmUnchanged = defineCommand('performance.confirmUnchanged', async (ctx, input: SessionReview) => {
  const { row, review, trail } = await inSession(ctx, input);
  if (trail.length > 0) throw invalid('calibration_review_state');
  await appendDecision(ctx, review, review.conclusionId, { action: 'confirmed', sessionId: row.id, previous: null, value: null, proposedBy: row.facilitator, reason: null });
  return changeSession(ctx, row, {}, 'performance.calibration.updated');
});

export const sendBack = defineCommand('performance.sendBack', async (ctx, input: SessionReview & { reason: string }) => {
  const { row, review } = await inSession(ctx, input);
  await appendDecision(ctx, review, review.conclusionId, { action: 'sent_back', sessionId: row.id, previous: null, value: null, proposedBy: row.facilitator, reason: requiredText(input.reason, 'reason') });
  await setReviewState(ctx, review, 'concluding', true);
  return changeSession(ctx, row, {}, 'performance.calibration.updated');
});

export const waiveCalibration = defineCommand('performance.waiveCalibration', async (ctx, input: { reviewId: Id; reason: string }) => {
  const candidate = await lockReview(ctx, input.reviewId);
  const review = await eligible(ctx, candidate.cycleId, candidate.id, ['calibrating', 'ready']);
  ctx.expectVersion(review.version);
  const [active] = await ctx.tx.select({ id: session.id }).from(session).where(and(scoped(ctx), eq(session.state, 'open'), sql`${session.reviewIds} ? ${review.id}`));
  if (active || (await decisionsOf(ctx, review.conclusionId)).length > 0) throw invalid('calibration_already_covered');
  await appendDecision(ctx, review, review.conclusionId, { action: 'waived', sessionId: null, previous: null, value: null, proposedBy: await linkedPersonOf(ctx), reason: requiredText(input.reason, 'reason') });
  await setReviewState(ctx, review, 'ready');
  return { reviewId: review.id };
});

export const saveSessionNotes = defineCommand('performance.saveSessionNotes', async (ctx, input: { sessionId: Id; notes: string | null }) => {
  const row = await facilitated(ctx, input.sessionId, 'open');
  return changeSession(ctx, row, { notes: input.notes === null ? null : requiredText(input.notes, 'notes') }, 'performance.calibration.notes_saved');
});

export const concludeSession = defineCommand('performance.concludeSession', async (ctx, input: { sessionId: Id }) => {
  const row = await facilitated(ctx, input.sessionId, 'open');
  const managers = new Map<Id, number>();
  for (const id of row.reviewIds) {
    const review = await lockReview(ctx, id);
    await authorizeCalibration(ctx, review);
    if (!review.conclusionId || ['cancelled', 'interrupted'].includes(review.state)) continue;
    const [returned] = await ctx.tx.select({ id: decision.id }).from(decision).where(and(eq(decision.organizationId, ctx.organization.id),
      eq(decision.sessionId, row.id), eq(decision.reviewId, review.id), eq(decision.action, 'sent_back')));
    if (returned) continue;
    const trail = (await decisionsOf(ctx, review.conclusionId)).filter(entry => entry.sessionId === row.id);
    if (review.state !== 'calibrating' || trail.length === 0) throw invalid('calibration_incomplete');
    await setReviewState(ctx, review, 'ready');
    const manager = review.reviewingManagerPersonId;
    if (manager) managers.set(manager, (managers.get(manager) ?? 0) + Number(changed(trail)));
  }
  const updated = await changeSession(ctx, row, { state: 'concluded' }, 'performance.calibration.concluded');
  for (const [personId, count] of managers) {
    await emit(ctx, { type: calibrationFinished, recipients: [{ personId }], subject: { kind: calibrationKind, id: row.id, personId }, params: { count }, key: `performance.calibration_finished:${row.id}:${personId}` });
  }
  return updated;
});
