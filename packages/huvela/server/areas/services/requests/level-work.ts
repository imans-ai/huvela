import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { addBusinessDays } from '../../../kernel/calendar';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { defineWorkKind, schedule, type DueWork } from '../../../kernel/scheduler';
import { Instant, type LocalDate } from '../../../kernel/time';
import { findDesk } from '../desk/desks';
import { servicesDeskService } from '../offer/schema';
import { requestClocks, reopenCutoff, TARGETS, type Target } from './clocks';
import { auditSubject, updateRequest, writeEvent } from './common';
import { afterDay } from './domain/levels';
import { requestClosed } from './events';
import { eligibleAgents } from './keys';
import { deskRequestPage, requestKind } from './kinds';
import { trackRequestRetention } from './privacy';
import { type RequestRow, servicesRequest, servicesRequestEvent } from './schema';

const request = z.object({ id: Id.schema, revision: z.number().int() });
const targetPayload = request.extend({ target: z.enum(TARGETS) });
const targetDue = defineWorkKind('services.targetDue', targetPayload);
const targetMissed = defineWorkKind('services.targetMissed', targetPayload);
const escalate = defineWorkKind('services.escalate', targetPayload);
export const autoClose = defineWorkKind('services.autoClose', request);

export const targetWork = { due: targetDue, missed: targetMissed, escalate } as const;
type Phase = keyof typeof targetWork;
type Clocks = NonNullable<Awaited<ReturnType<typeof requestClocks>>>;

function notice(key: 'target_due' | 'target_missed' | 'target_escalated') {
  const copy = `huvela.services.levels.notices.${key}`;
  return defineNotificationType({ key: `services.${key}`, labelKey: `${copy}.title`, titleKey: `${copy}.title`, bodyKey: `${copy}.body`,
    descriptionKey: `${copy}.body`, categoryKey: 'huvela.services.requests.notifications.category', channels: ['in_app'],
    sensitivity: 'normal', mandatory: false, params: { protocol: null }, link: ({ subject }) => deskRequestPage(subject.id),
  });
}

export const levelNotices = { due: notice('target_due'), missed: notice('target_missed'), escalate: notice('target_escalated') };

async function dueAt(ctx: CommandContext, phase: Phase, date: LocalDate, clocks: Clocks): Promise<Instant | null> {
  const { calendar, settings } = clocks;
  if (phase === 'due') return Instant.startOfDay(date, calendar.timeZone);
  if (phase === 'missed') return afterDay(date, calendar.timeZone);
  if (!settings.escalationPersonId || settings.escalationDays === null) return null;
  const escalation = await addBusinessDays(ctx, { calendar, from: date, days: settings.escalationDays, dayKind: 'labour' });
  return escalation.status === 'found' ? afterDay(escalation.date, calendar.timeZone) : null;
}

async function scheduleTarget(ctx: CommandContext, row: RequestRow, clocks: Clocks, target: Target, phase: Phase) {
  const date = clocks[target];
  if (!date) return;
  const due = await dueAt(ctx, phase, date, clocks);
  if (!due) return;
  await schedule(ctx, targetWork[phase], { subject: { kind: requestKind, id: row.id }, key: `${row.id}:${row.version}:${target}:${due}`,
    due, payload: { id: row.id, revision: row.version, target },
  });
}

/** Update the date cache and replace work by revision, after the command has appended its event. */
export async function refreshLevels(ctx: CommandContext, row: RequestRow) {
  await trackRequestRetention(ctx, row);
  const clocks = await requestClocks(ctx, row);
  const cutoff = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
  const values = { firstResponseDueOn: clocks?.firstResponse ?? null, resolutionDueOn: clocks?.resolution ?? null,
    pausedSince: clocks?.pausedSince ?? null, reopenUntil: cutoff,
  };
  if (values.firstResponseDueOn !== row.firstResponseDueOn || values.resolutionDueOn !== row.resolutionDueOn
    || values.pausedSince !== row.pausedSince || values.reopenUntil !== row.reopenUntil) {
    await ctx.tx.update(servicesRequest).set(values)
      .where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, row.id)));
  }
  if (cutoff) await schedule(ctx, autoClose, { subject: { kind: requestKind, id: row.id }, key: `${row.id}:${row.version}`,
    due: cutoff, payload: { id: row.id, revision: row.version },
  });
  if (clocks) for (const target of TARGETS) for (const phase of ['due', 'missed', 'escalate'] as const) {
    await scheduleTarget(ctx, row, clocks, target, phase);
  }
  return { ...row, ...values };
}

async function current(ctx: CommandContext, { id, revision }: z.infer<typeof request>) {
  const [row] = await ctx.tx.select().from(servicesRequest)
    .where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, id))).for('update');
  return row?.version === revision ? row : null;
}

export async function requestEventData(ctx: CommandContext, row: RequestRow) {
  const [service] = row.restricted
    ? []
    : await ctx.tx.select({ key: servicesDeskService.key }).from(servicesDeskService)
        .where(and(eq(servicesDeskService.organizationId, ctx.organization.id), eq(servicesDeskService.id, row.serviceId)));
  return { requestId: row.id, deskId: row.deskId, legalEntityId: row.legalEntityId, serviceKey: service?.key ?? null };
}

export async function closeRequest(ctx: CommandContext, row: RequestRow, at: Instant) {
  const closed = await updateRequest(ctx, row, { state: 'closed', closedAt: at, reopenUntil: null }, {
    action: 'services.request.closed', fields: ['state', 'closedAt', 'reopenUntil'],
  });
  await writeEvent(ctx, { requestId: row.id, kind: 'closed', actorPersonId: null, fromState: 'resolved', toState: 'closed' });
  await trackRequestRetention(ctx, closed);
  await publish(ctx, requestClosed, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: await requestEventData(ctx, row) });
  return closed;
}

export async function onAutoClose(ctx: CommandContext, work: DueWork<z.infer<typeof request>>) {
  const row = await current(ctx, work.payload);
  if (row?.state !== 'resolved') return;
  const cutoff = await reopenCutoff(ctx, row);
  if (cutoff && ctx.clock.now() >= cutoff) await closeRequest(ctx, row, cutoff);
}

export async function onTarget(ctx: CommandContext, work: DueWork<z.infer<typeof targetPayload>>, phase: Phase) {
  const row = await current(ctx, work.payload);
  if (!row) return;
  const clocks = await requestClocks(ctx, row);
  const { target } = work.payload;
  const date = clocks?.[target];
  if (!clocks?.enabled || !date) return;
  const due = await dueAt(ctx, phase, date, clocks);
  if (!due) return;
  const now = ctx.clock.now();
  if (due !== work.dueAt) await scheduleTarget(ctx, row, clocks, target, phase);
  if (now < due || (phase === 'due' && now >= afterDay(date, clocks.calendar.timeZone))) return;
  const desk = await findDesk(ctx, row.deskId);
  const eligible = await eligibleAgents(ctx, row, desk);
  const assignee = eligible.find(({ personId }) => personId === row.assigneePersonId);
  const recipients = phase === 'escalate'
    ? eligible.filter(({ personId }) => personId === clocks.settings.escalationPersonId)
    : phase === 'due' && assignee
      ? [assignee]
      : eligible.filter(({ personId }) => personId === assignee?.personId || desk.leadPersonIds.includes(personId));
  const key = `${row.id}:${row.deskId}:${target}:${date}`;
  if (phase === 'missed') {
    const occurrences = await ctx.tx.select({ detail: servicesRequestEvent.detail }).from(servicesRequestEvent)
      .where(and(eq(servicesRequestEvent.organizationId, ctx.organization.id), eq(servicesRequestEvent.requestId, row.id), eq(servicesRequestEvent.kind, 'target_missed')));
    if (!occurrences.some(({ detail }) => detail.key === key)) {
      const id = await writeEvent(ctx, { requestId: row.id, kind: 'target_missed', actorPersonId: null, fromState: row.state, toState: row.state,
        detail: { key, target, date, deskId: desk.id },
      });
      await recordAuditEvent(ctx, { action: 'services.request.target_missed', subject: auditSubject(row), changes: [
        { table: servicesRequestEvent, id, fields: [servicesRequestEvent.kind, servicesRequestEvent.detail] },
      ] });
    }
  }
  if (recipients.length > 0) await emit(ctx, { type: levelNotices[phase], recipients, subject: { kind: requestKind, id: row.id },
    params: { protocol: row.protocol }, key: `services:${phase}:${key}`,
  });
}
