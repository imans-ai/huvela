import { and, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { activeOnly } from '../../../kernel/privacy';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { absent, learningManage, learningView, refuse, sessionKind } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import type { learningSession } from '../catalogue/schema';
import { learningItemVersion } from '../catalogue/schema';
import { findSession } from '../catalogue/sessions';
import { activeRelationship, type Anchor, auditDeliveryRun, learningRequestPermission, learningSelf, learningTeam, org, publishedItem } from './assignments';
import { deliveryActivity } from './privacy';
import { learningAssignment as a, learningEnrolment as e } from './schema';

export const enrolmentKind = defineSubjectKind('learning_enrolment');
const changed = defineEventType('learning.enrolment.changed.v1', z.object({ enrolmentId: Id.schema }));
const active = ['waitlisted', 'enrolled', 'in_progress'] as const;
type Enrolment = typeof e.$inferSelect;
type Session = typeof learningSession.$inferSelect;
const scope = (ctx: OperationContext, id: Id) => and(org(ctx, e), eq(e.id, id));
type Lens = 'self' | 'team' | 'staff';
const capabilityFor = (lens: Lens) => lens === 'self' ? learningRequestPermission : lens === 'team' ? learningTeam : learningManage;

async function auditEnrolment(ctx: CommandContext, row: Enrolment, action = 'changed') {
  const subject = { kind: enrolmentKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId };
  await recordAuditEvent(ctx, { action: `learning.enrolment.${action}`, subject, changes: [{ table: e, id: row.id, fields: [e.state, e.sessionId, e.itemVersionId, e.offerUntil] }] });
  if (action === 'changed') await publish(ctx, changed, { subject, data: { enrolmentId: row.id } });
}

export async function updateEnrolment(ctx: CommandContext, row: Enrolment, values: Partial<Pick<Enrolment, 'state' | 'offerUntil' | 'lateCancellation' | 'itemVersionId'>>) {
  const [next] = await ctx.tx.update(e).set({ ...values, version: row.version + 1 }).where(and(scope(ctx, row.id), eq(e.version, row.version))).returning();
  if (!next) refuse('learning_enrolment_changed');
  await auditEnrolment(ctx, next);
  return next;
}

const update = updateEnrolment;

async function scheduleNextOffers(ctx: CommandContext, session: Session) {
  const now = ctx.clock.now();
  if (session.state !== 'open' || session.plan.dates.every(date => date.from <= now)) return [];
  const rows = await ctx.tx.select().from(e).where(and(org(ctx, e), eq(e.sessionId, session.id), inArray(e.state, active))).orderBy(e.createdAt, e.id);
  let free = session.plan.seats - rows.filter(row => row.state !== 'waitlisted' || (row.offerUntil && row.offerUntil > now)).length;
  const offers: Enrolment[] = [];
  for (const row of rows) {
    if (row.state !== 'waitlisted') continue;
    if (row.offerUntil) {
      if (row.offerUntil <= now) await update(ctx, row, { state: 'withdrawn', offerUntil: null });
      continue;
    }
    if (free <= 0) continue;
    offers.push(await update(ctx, row, { offerUntil: Instant.plus(now, Duration.hours(48)) }));
    free--;
  }
  return offers;
}

export async function createEnrolment(ctx: CommandContext, anchor: Anchor, itemVersionId: Id, session?: Session) {
  const prior = await ctx.tx.select().from(e).where(and(org(ctx, e), eq(e.relationshipId, anchor.relationshipId), inArray(e.state, active),
    session ? eq(e.sessionId, session.id) : and(sql`${e.sessionId} is null`, eq(e.itemVersionId, itemVersionId)))).limit(1);
  if (prior[0]) {
    await auditEnrolment(ctx, prior[0], 'retained');
    return prior[0];
  }
  let state: 'enrolled' | 'waitlisted' = 'enrolled';
  if (session) {
    const now = ctx.clock.now();
    if (session.state !== 'open' || session.legalEntityId !== anchor.legalEntityId
      || session.plan.dates.some(date => date.from <= now) || (session.plan.enrolmentDeadline && session.plan.enrolmentDeadline < now)) refuse('learning_session_not_open');
    await scheduleNextOffers(ctx, session);
    const seats = await ctx.tx.select({ id: e.id }).from(e).where(and(org(ctx, e), eq(e.sessionId, session.id),
      inArray(e.state, active), sql`(${e.state} <> 'waitlisted' or ${e.offerUntil} > ${now}::timestamptz)`)).limit(session.plan.seats);
    if (seats.length >= session.plan.seats) {
      if (!session.plan.waitingList) refuse('learning_session_full');
      state = 'waitlisted';
    }
  }
  const [row] = await ctx.tx.insert(e).values({ ...anchor, organizationId: ctx.organization.id, itemVersionId, sessionId: session?.id, state }).returning();
  await auditEnrolment(ctx, row!);
  return row!;
}

export const enrol = defineCommand('learning.enrol', async (ctx, input: { relationshipId: Id; itemId: Id; sessionId?: Id; lens?: Lens }) => {
  const lens = input.lens ?? 'staff';
  const anchor = await activeRelationship(ctx, input.relationshipId);
  await authorize(ctx, { capability: capabilityFor(lens), subject: anchor, classes: ['development'], selfOnly: lens === 'self' });
  const current = await publishedItem(ctx, input.itemId);
  const session = input.sessionId ? await findSession(ctx, input.sessionId, true) : undefined;
  const version = session ? await findVersion(ctx, session.itemVersionId) : current;
  if (version.itemId !== input.itemId) refuse('learning_session_wrong_item');
  if (lens !== 'staff' && version.definition.selfEnrolment !== 'open') {
    if (version.definition.selfEnrolment === 'approval') refuse('learning_approval_required');
    const [assignment] = await ctx.tx.select({ id: a.id }).from(a).where(and(org(ctx, a), eq(a.relationshipId, anchor.relationshipId),
      eq(a.targetKind, 'item'), eq(a.targetId, input.itemId), eq(a.state, 'open'))).limit(1);
    if (!assignment) refuse('learning_assignment_required');
  }
  return createEnrolment(ctx, anchor, version.id, session);
});

async function lockEnrolment(ctx: OperationContext, id: Id) {
  const [prior] = await ctx.tx.select().from(e).where(scope(ctx, id));
  if (!prior) absent('learning_enrolment');
  const session = prior.sessionId ? await findSession(ctx, prior.sessionId, true) : undefined;
  const [row] = await ctx.tx.select().from(e).where(scope(ctx, id)).for('update');
  if (!row) absent('learning_enrolment');
  return { row, session };
}

export const withdraw = defineCommand('learning.withdraw', async (ctx, { enrolmentId, lens = 'staff' }: { enrolmentId: Id; lens?: Lens }) => {
  const { row, session } = await lockEnrolment(ctx, enrolmentId);
  await authorize(ctx, { capability: capabilityFor(lens), subject: row, classes: ['development'], selfOnly: lens === 'self' });
  ctx.expectVersion(row.version);
  if (row.state !== 'enrolled' && row.state !== 'waitlisted' && row.state !== 'in_progress') refuse('learning_enrolment_not_active');
  const deadline = session?.plan.cancellationDeadline;
  const next = await update(ctx, row, { state: 'withdrawn', offerUntil: null, lateCancellation: row.state !== 'waitlisted' && !!deadline && deadline < ctx.clock.now() });
  if (session) await scheduleNextOffers(ctx, session);
  return next;
});

export const offerSeat = defineCommand('learning.offerSeat', async (ctx, { sessionId }: { sessionId: Id }) => {
  if (!ctx.can(learningManage)) refuse('learning_manage', 'no_access');
  const session = await findSession(ctx, sessionId, true);
  const offers = await scheduleNextOffers(ctx, session);
  await recordAuditEvent(ctx, { action: 'learning.session.seats_offered', subject: { kind: sessionKind, id: session.id, legalEntityId: session.legalEntityId } });
  return offers.map(({ id, offerUntil }) => ({ id, offerUntil }));
});

export const acceptSeat = defineCommand('learning.acceptSeat', async (ctx, { enrolmentId, lens = 'self' }: { enrolmentId: Id; lens?: Lens }) => {
  const { row, session } = await lockEnrolment(ctx, enrolmentId);
  await authorize(ctx, { capability: capabilityFor(lens), subject: row, classes: ['development'], selfOnly: lens === 'self' });
  ctx.expectVersion(row.version);
  const now = ctx.clock.now();
  if (!session || session.state !== 'open' || session.plan.dates.some(date => date.from <= now)
    || row.state !== 'waitlisted' || !row.offerUntil || row.offerUntil <= now) refuse('learning_seat_offer_unavailable');
  await activeRelationship(ctx, row.relationshipId);
  return update(ctx, row, { state: 'enrolled', offerUntil: null });
});

export const migrateEnrolments = defineCommand('learning.migrateEnrolments', async (ctx, input: { enrolmentIds: readonly Id[]; itemVersionId: Id }) => {
  const target = await findVersion(ctx, input.itemVersionId);
  for (const id of [...new Set(input.enrolmentIds)].sort()) {
    const { row } = await lockEnrolment(ctx, id);
    await authorize(ctx, { capability: learningManage, subject: row, classes: ['development'] });
    const prior = await findVersion(ctx, row.itemVersionId);
    if (row.sessionId || row.state !== 'enrolled' || prior.itemId !== target.itemId || prior.number >= target.number) refuse('learning_enrolment_not_migratable');
    await update(ctx, row, { itemVersionId: target.id });
  }
  if (!input.enrolmentIds.length) refuse('learning_no_enrolments', 'invalid_input');
});

export const enrolment = defineQuery('learning.enrolment', async (ctx, input: { enrolmentId: Id; lens?: Lens }) => {
  const capability = input.lens === 'self' ? learningSelf : input.lens === 'team' ? learningTeam : learningView;
  const [row] = await readWithAccess(ctx, { capability, selfOnly: input.lens === 'self', subjectKind: enrolmentKind, tables: e, logAllClasses: true,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(e), ...select }).from(e).where(and(scope(ctx, input.enrolmentId), where,
      activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId }))),
  });
  if (!row) absent('learning_enrolment');
  const { allowedBy, ...view } = row;
  const version = view.itemVersionId ? await findVersion(ctx, view.itemVersionId) : null;
  const discreet = version?.definition.discreet && allowedBy.rule !== 'self';
  return { ...view, ...(discreet ? { itemVersionId: null, sessionId: null } : {}), title: discreet ? null : version?.definition.title ?? null };
});

export const expireLearningOffers = defineCommand('learning.expireOffers', async (ctx) => {
  if (ctx.actor.kind !== 'machine') refuse('learning_job_only', 'no_access');
  const sessions = await ctx.tx.selectDistinct({ id: e.sessionId }).from(e).where(and(org(ctx, e), eq(e.state, 'waitlisted'), sql`${e.offerUntil} <= ${ctx.clock.now()}::timestamptz`));
  for (const { id } of sessions) {
    if (id) await scheduleNextOffers(ctx, await findSession(ctx, id, true));
  }
  await auditDeliveryRun(ctx, 'learning.seat_offers.checked');
});

export async function settleSessionEnrolment(ctx: CommandContext, row: Enrolment, state: 'completed' | 'failed' | 'no_show' | 'cancelled') {
  await update(ctx, row, { state, offerUntil: null });
}

export async function itemForVersion(ctx: OperationContext, id: Id) {
  const v = learningItemVersion;
  const [row] = await ctx.tx.select({ itemId: v.itemId }).from(v).where(and(org(ctx, v), eq(v.id, id)));
  return row?.itemId;
}
