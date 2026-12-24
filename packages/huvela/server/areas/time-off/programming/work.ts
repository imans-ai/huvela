/**
 * The vacation-at-risk alerts: one due work per lot, `time-off.vacationRisk`, falling due at the
 * lot's next alert date (the first lead, two thirds and one third of it before the latest notice).
 * When it runs it reads the lot again, notifies at the lead it reached (HR in scope always; the
 * line manager at the first lead, to propose dates; the worker with the date their vacation must
 * start by) and schedules the next lead. A lot that was programmed, sold or closed meanwhile makes
 * it a no-op. The read-time twin is `vacationRisks`.
 */
import { z } from 'zod';
import { profileHolders } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { cancel, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { alertDates, riskOf } from './domain/risk';
import { alertLeadDays, managerPersonOf, programmingParameters, todayFor, vacationRulesFor } from './facts';
import { lotKind } from '../entitlements/kinds';
import { regimeLots } from './links';
import { vacationMustStartType, vacationRiskHrType, vacationRiskManagerType } from './notices';

export const vacationRiskWork = defineWorkKind('time-off.vacationRisk', z.object({
  relationshipId: Id.schema,
  lotId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
}));

const keyOf = (lotId: Id) => `vacation-risk:${lotId}`;

/** (Re)schedules the next alert of every lot of a relationship; called after anything that moves a lot. */
export async function scheduleRiskAlerts(ctx: CommandContext, input: { relationshipId: Id; personId: Id; legalEntityId: Id }): Promise<void> {
  const asOf = await todayFor(ctx, input.legalEntityId);
  const rules = await vacationRulesFor(ctx, input.legalEntityId, asOf);
  if (!rules) return;
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const parameters = await programmingParameters(ctx, input.relationshipId, asOf);
  const lead = await alertLeadDays(ctx, input.relationshipId, asOf);
  for (const lot of await regimeLots(ctx, { relationshipId: input.relationshipId, asOf })) {
    if (!rules.regimes.includes(lot.regimeCode)) continue;
    const windows = rules.windows({ regimeCode: lot.regimeCode, earnTo: lot.earnTo, entitledDays: lot.earned, on: asOf });
    const noticeDays = Math.max(parameters.noticeDays, 'status' in windows ? 0 : windows.noticeDays);
    const risk = riskOf({ asOf, state: lot.state, useBy: lot.useBy, unprogrammedDays: lot.available, noticeDays, leadDays: lead, cashOutRequestBy: null, cashOutAsked: true });
    if (!risk.nextAlertOn) {
      await cancel(ctx, vacationRiskWork, { key: keyOf(lot.id) });
      continue;
    }
    await schedule(ctx, vacationRiskWork, {
      subject: { kind: lotKind, id: lot.id },
      key: keyOf(lot.id),
      due: { date: risk.nextAlertOn, timeZone: entity.timeZone },
      payload: { relationshipId: input.relationshipId, lotId: lot.id, personId: input.personId, legalEntityId: input.legalEntityId },
    });
  }
}

/** The same, from a relationship id alone (a reaction to a recomputed lot). */
export async function scheduleRiskAlertsFor(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return;
  const asOf = await todayFor(ctx, employment.legalEntityId);
  if (employment.end !== null && employment.end < asOf) {
    for (const lot of await regimeLots(ctx, { relationshipId, asOf })) {
      await cancel(ctx, vacationRiskWork, { key: keyOf(lot.id) });
    }
    return;
  }
  await scheduleRiskAlerts(ctx, { relationshipId, personId: employment.personId, legalEntityId: employment.legalEntityId });
}

/** The handler: notify at the lead reached, then schedule the next one. */
export async function runVacationRisk(ctx: CommandContext, payload: z.infer<typeof vacationRiskWork.payload>): Promise<void> {
  const asOf = await todayFor(ctx, payload.legalEntityId);
  const rules = await vacationRulesFor(ctx, payload.legalEntityId, asOf);
  const lot = (await regimeLots(ctx, { relationshipId: payload.relationshipId, asOf })).find(item => item.id === payload.lotId);
  if (!rules || !lot) return;
  const windows = rules.windows({ regimeCode: lot.regimeCode, earnTo: lot.earnTo, entitledDays: lot.earned, on: asOf });
  const parameters = await programmingParameters(ctx, payload.relationshipId, asOf);
  const noticeDays = Math.max(parameters.noticeDays, 'status' in windows ? 0 : windows.noticeDays);
  const lead = await alertLeadDays(ctx, payload.relationshipId, asOf);
  const risk = riskOf({ asOf, state: lot.state, useBy: lot.useBy, unprogrammedDays: lot.available, noticeDays, leadDays: lead, cashOutRequestBy: null, cashOutAsked: true });
  if (risk.bucket && risk.latestNotice && risk.latestStart && lot.useBy) {
    const subject = { kind: lotKind, id: lot.id, personId: payload.personId, relationshipId: payload.relationshipId, legalEntityId: payload.legalEntityId };
    const alerts = alertDates(risk.latestNotice, lead);
    const reached = alerts.filter(date => LocalDate.compare(date, asOf) <= 0).length;
    const occurrence = `${lot.id}:${reached}`;
    const hr = await profileHolders(ctx, { profile: 'hr_generalist', subjects: [{ legalEntityId: payload.legalEntityId, relationshipId: payload.relationshipId }], dataClass: 'time' });
    if (hr.length > 0) {
      await emit(ctx, {
        type: vacationRiskHrType,
        recipients: hr.map(holder => ({ userId: holder.userId })),
        subject,
        params: { latestNoticeOn: risk.latestNotice, useByOn: lot.useBy },
        key: `vacation-risk-hr:${occurrence}`,
      });
    }
    if (reached <= 1) {
      const manager = await managerPersonOf(ctx, payload.relationshipId, asOf);
      if (manager) await emit(ctx, { type: vacationRiskManagerType, recipients: [{ personId: manager }], subject, params: { latestNoticeOn: risk.latestNotice }, key: `vacation-risk-manager:${occurrence}` });
    }
    await emit(ctx, { type: vacationMustStartType, recipients: [{ personId: payload.personId }], subject, params: { latestStartOn: risk.latestStart }, key: `vacation-must-start:${occurrence}` });
  }
  await scheduleRiskAlerts(ctx, { relationshipId: payload.relationshipId, personId: payload.personId, legalEntityId: payload.legalEntityId });
}
