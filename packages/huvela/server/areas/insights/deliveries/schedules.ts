import type { PermissionCode } from '@imans/app-kit';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { type Evaluation, type EvaluateQuery, analyticsResultKind, evaluateScheduled, freezeOfficialFigure, officialFigure } from '../../../kernel/analytics';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { defineEventType, publish } from '../../../kernel/outbox';
import { Duration } from '../../../kernel/quantities';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { openChecklist } from '../../../kernel/tasks';
import { Instant, LocalDate, LocalTime, TimeZone, today } from '../../../kernel/time';
import { insightsAlertFiring } from '../alerts/schema';
import { EXPLORE, scheduledView } from '../explorer';
import { asScheduleUser, signatureOf } from './authority';
import { alertNotice, definitionNotice, deliveryNotice, pausedNotice } from './notices';
import { type AlertTarget, type ScheduleRecipient, insightsSchedule } from './schema';

export const scheduleKind = defineSubjectKind('insights_schedule');
export const alertFiringKind = defineSubjectKind('insights_alert_firing');
export const deliveryRunWork = defineWorkKind('insights.deliveryRun', z.object({ id: Id.schema, period: LocalDate.schema }));
export const alertEvaluateWork = defineWorkKind('insights.alertEvaluate', deliveryRunWork.payload);
export const ALERT_MANAGE = 'huvela.insights.alerts_manage';
export const alertFired = defineEventType('insights.alert.fired.v1', z.object({ ruleId: Id.schema, firingId: Id.schema, periodEnd: LocalDate.schema }));
export type Schedule = typeof insightsSchedule.$inferSelect;
export type Cadence = Schedule['cadence'];
export type ScheduleInput = { viewId: Id; cadence: Cadence; recipientUserIds: readonly string[] };
const UTC = TimeZone.utc;

const failure = (code: 'no_access' | 'invalid_input' = 'invalid_input') => new HuvelaError(code);
export function viewer(ctx: OperationContext, permission: PermissionCode) {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
  const user = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId;
  if (!user) throw failure('no_access');
  return user;
}

export function tenant(ctx: OperationContext) {
  return eq(insightsSchedule.organizationId, ctx.organization.id);
}
export function owned(ctx: OperationContext, kind: Schedule['kind']) {
  return and(tenant(ctx), eq(insightsSchedule.kind, kind), eq(insightsSchedule.owner, viewer(ctx, kind === 'alert' ? ALERT_MANAGE : EXPLORE)));
}
const subject = (id: Id) => ({ kind: scheduleKind, id });
export async function updateSchedule(ctx: CommandContext, row: Schedule, patch: Partial<Schedule>, action: string) {
  const [updated] = await ctx.tx.update(insightsSchedule).set({ ...patch, version: row.version + 1 })
    .where(and(tenant(ctx), eq(insightsSchedule.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: `insights.schedule.${action}`, subject: subject(row.id),
    changes: [{ table: insightsSchedule, id: row.id, fields: [insightsSchedule.version, insightsSchedule.state] }] });
  return updated!;
}

export const publicSchedule = ({ id, kind, viewId, cadence, state, pauseReason, lastRun, periodEnd, version, alert, recipientUserIds }: Schedule) =>
  ({ id, kind, viewId, cadence, state, pauseReason, lastRun, periodEnd, version, alert, recipientUserIds });

export async function ownedSchedules(ctx: OperationContext, kind: Schedule['kind']) {
  const rows = await ctx.tx.select().from(insightsSchedule).where(owned(ctx, kind)).orderBy(desc(insightsSchedule.createdAt));
  return rows.map(publicSchedule);
}

function periodEnd(on: LocalDate, cadence: Cadence): LocalDate {
  return cadence === 'month' ? LocalDate.endOfMonth(on) : LocalDate.addDays(on, (7 - LocalDate.dayOfWeek(on)) % 7);
}
function periodStart(end: LocalDate, cadence: Cadence): LocalDate {
  return cadence === 'month' ? LocalDate.startOfMonth(end) : LocalDate.addDays(end, -6);
}
function queue(ctx: CommandContext, row: Schedule, retry = false) {
  const due = retry ? Instant.plus(ctx.clock.now(), Duration.hours(1)) : Instant.fromLocal(LocalDate.addDays(row.periodEnd, 1), LocalTime.parse('00:00'), UTC);
  return schedule(ctx, row.kind === 'alert' ? alertEvaluateWork : deliveryRunWork, {
    subject: subject(row.id), due, key: `${row.id}:${row.periodEnd}:${row.version}`, payload: { id: row.id, period: row.periodEnd },
  });
}

type Saved = Awaited<ReturnType<typeof scheduledView>>;
function shape({ query: { period: _period, display: _display, ...shape } }: Saved) {
  return JSON.stringify(shape);
}

export async function createSchedule(ctx: CommandContext, input: Omit<ScheduleInput, 'viewId'> & { viewId?: Id }, alert: AlertTarget | null) {
  const owner = viewer(ctx, alert ? ALERT_MANAGE : EXPLORE);
  const recipientUserIds = [...new Set(input.recipientUserIds)];
  if (!['week', 'month'].includes(input.cadence) || recipientUserIds.length === 0 || recipientUserIds.length > 50
    || recipientUserIds.some(id => typeof id !== 'string' || id.length === 0 || id.length > 128)) throw failure();
  const saved = input.viewId ? await scheduledView(ctx, input.viewId) : null;
  if (saved && (!saved.owned || saved.state !== 'ok')) throw failure('no_access');
  if (alert && 'figure' in alert) {
    if (saved) throw failure();
    await officialFigure(ctx, { ...alert.figure, date: today(ctx.clock, UTC) });
  }
  else if (!saved) throw failure();
  if (alert && 'threshold' in alert) {
    const coordinates = Object.keys(alert.coordinates ?? {});
    const dimensions = saved?.query.dimensions ?? [];
    if (!Number.isFinite(alert.threshold) || !['above', 'below', 'change'].includes(alert.comparison) || saved?.query.metrics.length !== 1
      || dimensions.length > 1 || coordinates.length !== dimensions.length || coordinates.some(key => !dimensions.includes(key))) throw failure();
  }
  const ownerSignature = await signatureOf(ctx);
  if (ownerSignature === null) throw failure('no_access');
  const [row] = await ctx.tx.insert(insightsSchedule).values({
    organizationId: ctx.organization.id, kind: alert ? 'alert' : 'delivery', owner, ownerSignature, recipientUserIds,
    recipients: Object.fromEntries(recipientUserIds.map(id => [id, { signature: id === owner ? ownerSignature : null }])),
    viewId: saved?.id, viewShape: saved ? shape(saved) : null, definitions: saved?.definitions ?? {},
    cadence: input.cadence, state: 'active', periodEnd: periodEnd(today(ctx.clock, UTC), input.cadence), version: 1, alert,
  }).returning();
  if (!row) throw new TypeError('Expected the schedule to be inserted');
  await recordAuditEvent(ctx, { action: 'insights.schedule.created', subject: subject(row.id),
    changes: [{ table: insightsSchedule, id: row.id, fields: [insightsSchedule.state, insightsSchedule.cadence] }] });
  await queue(ctx, row);
  return publicSchedule(row);
}

export async function pause(ctx: CommandContext, row: Schedule, reason: string) {
  const updated = await updateSchedule(ctx, row, { state: 'paused', pauseReason: reason, pausedAt: ctx.clock.now() }, 'paused');
  if (reason !== 'manual') await emit(ctx, { type: reason === 'definition_changed' ? definitionNotice : pausedNotice,
    recipients: [{ userId: row.owner }], subject: subject(row.id), params: {}, key: `schedule:${row.id}:${updated.version}` });
  return publicSchedule(updated);
}

function isUnavailable(error: unknown) {
  return HuvelaError.is(error) && ['no_access', 'no_permission', 'unsupported', 'not_found'].includes(error.code);
}

function cellValue(evaluations: readonly Evaluation[], target: Extract<AlertTarget, { threshold: number }>): number | null {
  const pick = (cells: Evaluation['cells'] | undefined) => {
    const cell = cells?.find(item => Object.entries(target.coordinates ?? {}).every(([key, value]) => item.coordinates[key] === value));
    return cell?.state === 'value' && !cell.provisional ? cell.value : null;
  };
  const evaluation = evaluations[0];
  const value = pick(evaluation?.cells);
  if (value === null || target.comparison !== 'change') return value;
  const previous = pick(evaluation?.compare?.cells);
  return previous === null ? null : Math.abs(value - previous);
}

function queriesFor(saved: Saved, row: Schedule): EvaluateQuery[] {
  const { metrics, display: _display, period: _period, granularity: _granularity, ...query } = saved.query;
  return metrics.map(metric => ({ ...query, metric, version: saved.definitions[metric], granularity: 'total',
    period: { from: periodStart(row.periodEnd, row.cadence), to: row.periodEnd },
    compare: row.alert && 'comparison' in row.alert && row.alert.comparison === 'change' ? 'previous_period' : row.kind === 'delivery' && typeof query.compare === 'string' ? query.compare : null }));
}

const hasOpenPeriods = (sets: readonly Evaluation[]) => sets.some(item =>
  [...item.cells, ...(item.compare?.cells ?? [])].some(cell => cell.provisional));

async function firing(ctx: CommandContext, row: Schedule, userId: string, resultId: Id, snoozed: boolean) {
  const [saved] = await ctx.tx.insert(insightsAlertFiring).values({ organizationId: ctx.organization.id, ruleId: row.id, recipientUserId: userId, periodEnd: row.periodEnd, resultId }).returning();
  await recordAuditEvent(ctx, { action: 'insights.alert.fired', subject: { kind: alertFiringKind, id: saved!.id },
    changes: [{ table: insightsAlertFiring, id: saved!.id, fields: [insightsAlertFiring.ruleId, insightsAlertFiring.resultId] }] });
  await publish(ctx, alertFired, { subject: subject(row.id), data: { ruleId: row.id, firingId: saved!.id, periodEnd: row.periodEnd } });
  if (!snoozed) await emit(ctx, { type: alertNotice, recipients: [{ userId }], subject: subject(row.id), params: {}, key: `alert:${row.id}:${row.periodEnd}:${userId}` });
}

async function openReviewTask(ctx: CommandContext, owner: CommandContext, row: Schedule) {
  const { personId } = await accessContext(owner);
  if (!personId) return;
  const assignee = { kind: 'person', personId } as const;
  const titleKey = 'huvela.insights.alerts.review_task';
  await openChecklist(ctx, {
    origin: { area: 'insights', ref: `${row.id}:${row.periodEnd}` }, subject: subject(row.id),
    anchors: { fired_on: today(ctx.clock, UTC) },
    definition: {
      key: 'insights.alert_review', name: 'Review an Insights alert', nameKey: titleKey, fallback: assignee,
      items: [{ key: 'alert_review', title: 'Review an Insights alert', titleKey, owner: assignee, evidence: { kind: 'confirmation' } }],
    },
  });
}

export async function runSchedule(ctx: CommandContext, input: { id: Id; period: LocalDate }, kind: Schedule['kind']): Promise<void> {
  const [row] = await ctx.tx.select().from(insightsSchedule).where(and(tenant(ctx), eq(insightsSchedule.id, input.id))).for('update');
  if (!row || row.kind !== kind || row.state !== 'active' || row.periodEnd !== input.period) return;
  const owner = await asScheduleUser(ctx, row.owner);
  if (!owner || !owner.can(kind === 'alert' ? ALERT_MANAGE : EXPLORE) || await signatureOf(owner) !== row.ownerSignature) {
    await pause(ctx, row, 'access_changed');
    return;
  }
  let saved: Saved | null = null;
  if (row.viewId) {
    try {
      saved = await scheduledView(owner, row.viewId);
    }
    catch (error) { if (!isUnavailable(error)) throw error; }
    if (!saved || !saved.owned || saved.state !== 'ok' || shape(saved) !== row.viewShape) {
      await pause(ctx, row, 'definition_changed');
      return;
    }
  }
  const queries = saved ? queriesFor(saved, row) : [];
  const target = row.alert;
  const recipients = new Map<string, { ctx: CommandContext | null; prior: ScheduleRecipient; signature: string | null }>();
  for (const userId of row.recipientUserIds) {
    const recipient = await asScheduleUser(ctx, userId);
    const signature = recipient ? await signatureOf(recipient) : null;
    const prior = Object.hasOwn(row.recipients, userId) ? row.recipients[userId] ?? { signature: null } : { signature: null };
    if (kind === 'delivery' && (!signature || (prior.signature !== null && prior.signature !== signature))) {
      await pause(ctx, row, 'access_changed');
      return;
    }
    recipients.set(userId, { ctx: recipient, prior, signature });
  }

  // Check closure and the owner's access before anything is retained or sent to recipients.
  try {
    if (target && 'figure' in target) await officialFigure(owner, { ...target.figure, date: row.periodEnd });
    else {
      const { evaluations } = await evaluateScheduled(owner, queries, kind, () => false);
      if (hasOpenPeriods(evaluations)) {
        await queue(ctx, await updateSchedule(ctx, row, {}, 'waiting'), true);
        return;
      }
    }
  }
  catch (error) {
    if (!isUnavailable(error)) throw error;
    await pause(ctx, row, 'access_changed');
    return;
  }

  const next = new Map<string, ScheduleRecipient>();
  const shared = new Map<string, Id | null>();
  let taskNeeded = false;
  for (const [userId, { ctx: recipient, prior, signature }] of recipients) {
    if (kind === 'delivery') {
      let resultId = shared.get(signature!);
      if (resultId === undefined && recipient) {
        try {
          const evaluated = await evaluateScheduled(recipient, queries, 'delivery', sets => !hasOpenPeriods(sets) && sets.some(item => item.cells.some(cell => cell.state === 'value')));
          resultId = evaluated.result?.id ?? null;
        }
        catch (error) {
          if (!isUnavailable(error)) throw error;
          resultId = null;
        }
        shared.set(signature!, resultId);
      }
      await emit(ctx, { type: deliveryNotice, recipients: [{ userId }], subject: resultId ? { kind: analyticsResultKind, id: resultId } : subject(row.id),
        params: {}, key: `delivery:${row.id}:${row.periodEnd}:${userId}` });
      next.set(userId, { signature, ...(resultId ? { resultId } : {}) });
      continue;
    }
    let value: number | null = null;
    let resultId: Id | undefined;
    const tripped = (v: number) => target && 'threshold' in target ? target.comparison === 'below' ? v < target.threshold : v > target.threshold : v > 0;
    const shouldFire = (v: number) => tripped(v) && prior.lastKnown !== 'firing';
    if (recipient && signature && target) {
      try {
        if ('figure' in target) {
          const input = { ...target.figure, date: row.periodEnd };
          const { memory } = await officialFigure(recipient, input);
          value = memory.status === 'available' ? memory.deficit ?? null : null;
          if (value !== null && shouldFire(value)) resultId = (await freezeOfficialFigure(recipient, input)).id;
        }
        else {
          const stored = await evaluateScheduled(recipient, queries, 'alert', (sets) => {
            value = hasOpenPeriods(sets) ? null : cellValue(sets, target);
            return value !== null && shouldFire(value);
          });
          resultId = stored.result?.id;
        }
      }
      catch (error) {
        if (!isUnavailable(error)) throw error;
        value = null;
      }
    }
    const condition = value === null || (shouldFire(value) && !resultId) ? 'unavailable' : tripped(value) ? 'firing' : 'ok';
    const snoozed = prior.snoozedThrough !== undefined && prior.snoozedThrough >= row.periodEnd;
    if (resultId) {
      await firing(ctx, row, userId, resultId, snoozed);
      taskNeeded ||= target?.openTask === true && !snoozed;
    }
    next.set(userId, { signature, condition, lastKnown: condition === 'unavailable' ? prior.lastKnown : condition,
      handling: snoozed ? 'snoozed' : resultId || prior.handling !== 'acknowledged' ? 'unacknowledged' : 'acknowledged',
      ...(snoozed ? { snoozedThrough: prior.snoozedThrough } : {}), ...(resultId ? { resultId } : prior.resultId ? { resultId: prior.resultId } : {}) });
  }
  if (taskNeeded) await openReviewTask(ctx, owner, row);
  const updated = await updateSchedule(ctx, row, {
    lastRun: row.periodEnd, periodEnd: periodEnd(LocalDate.addDays(row.periodEnd, 1), row.cadence), definitions: saved?.definitions ?? row.definitions,
    recipients: Object.fromEntries(next),
  }, 'ran');
  await queue(ctx, updated);
}
