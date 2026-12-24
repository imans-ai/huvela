/**
 * Sickness and work accident as a case: one Absence, split by the pack into an employer-paid and a
 * provisional benefit-pending stretch, with a Benefit Case once the absence reaches the benefit.
 *
 * - `sicknessFactsOf`: what the pack is told about one absence (dates, the employer-paid days a
 *   linked spell already used, the Benefit Case as it stands).
 * - `syncSicknessCase`: run after every write to a sickness or accident absence (the group reacts
 *   to the absence events, and its own commands call it). It opens the Benefit Case when the
 *   absence reaches the benefit (or marks it not required when the absence was shortened back
 *   inside the employer's days), keeps its due date, schedules the benefit-request and
 *   expected-return reminders, and makes the segments match the pack's split with the benefit facts
 *   (a Correction, only when they differ). Idempotent.
 *
 * On the `generic` pack nothing statutory happens: the absence keeps the treatment the core gave it.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { cancel, schedule } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';
import { type LeaveContext, REASONS, isSickness, lastDayOf, retreatAbsence } from './core';
import { absenceKind } from '../absences/kinds';
import { benefitCaseUpdated } from './events';
import { benefitCaseKind } from './kinds';
import { leavesOf } from './pack';
import type { SicknessCategory, SicknessFacts, SicknessSplit } from './ports';
import { type BenefitCaseRow, timeOffBenefitCase } from './schema';
import { benefitRequestDueWork, expectedReturnWork } from './work';

export async function benefitCaseOf(ctx: OperationContext, absenceId: Id, options: { lock?: boolean } = {}): Promise<BenefitCaseRow | null> {
  const query = ctx.tx.select().from(timeOffBenefitCase)
    .where(and(eq(timeOffBenefitCase.organizationId, ctx.organization.id), eq(timeOffBenefitCase.absenceId, absenceId)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** What the pack is told about a sickness or accident absence, with its Benefit Case as it stands. */
export function sicknessFactsOf(context: LeaveContext, benefit: BenefitCaseRow | null): SicknessFacts {
  const { absence } = context;
  return {
    category: absence.category as SicknessCategory,
    startsOn: absence.startsOn,
    endsOn: lastDayOf(absence),
    employerPaidDaysUsed: absence.employerPaidDaysUsed,
    benefit: benefit
      ? { state: benefit.state, grantedFrom: benefit.grantedFrom, ceasedOn: benefit.ceasedOn, denialOutcome: benefit.denialOutcome }
      : null,
  };
}

/** The pack's split of a sickness or accident absence now, or `null` on a pack without leave rules. */
export function splitOf(context: LeaveContext, benefit: BenefitCaseRow | null): SicknessSplit | null {
  if (!isSickness(context.absence.category)) return null;
  const leaves = leavesOf(context.entity, context.absence.startsOn);
  return leaves ? leaves.sicknessSplit(sicknessFactsOf(context, benefit)) : null;
}

const subjectOf = (row: BenefitCaseRow) => ({
  kind: benefitCaseKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

const benefitDueKey = (absenceId: Id) => `benefit-request:${absenceId}`;
const returnKey = (absenceId: Id) => `expected-return:${absenceId}`;

/** Publishes that a Benefit Case changed: payroll and the formalities re-read the absence. */
export async function announceBenefitCase(ctx: CommandContext, row: BenefitCaseRow): Promise<void> {
  await publish(ctx, benefitCaseUpdated, {
    subject: { kind: benefitCaseKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { benefitCaseId: row.id, absenceId: row.absenceId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
  });
}

/** Keeps the reminders of a sickness or accident absence on its current dates. */
async function scheduleReminders(ctx: CommandContext, context: LeaveContext, benefit: BenefitCaseRow | null): Promise<void> {
  const { absence } = context;
  if (benefit && benefit.state === 'to_request' && benefit.dueFrom !== null) {
    await schedule(ctx, benefitRequestDueWork, {
      subject: { kind: benefitCaseKind, id: benefit.id },
      key: benefitDueKey(absence.id),
      due: { date: benefit.dueFrom, timeZone: context.entity.timeZone },
      payload: { benefitCaseId: benefit.id },
    });
  }
  else {
    await cancel(ctx, benefitRequestDueWork, { key: benefitDueKey(absence.id) });
  }
  const last = lastDayOf(absence);
  if (absence.state !== 'cancelled' && absence.state !== 'dismissed' && last !== null && absence.actualReturnOn === null) {
    await schedule(ctx, expectedReturnWork, {
      subject: { kind: absenceKind, id: absence.id },
      key: returnKey(absence.id),
      due: { date: LocalDate.addDays(last, 1), timeZone: context.entity.timeZone },
      payload: { absenceId: absence.id, expectedReturn: LocalDate.addDays(last, 1) },
    });
  }
  else {
    await cancel(ctx, expectedReturnWork, { key: returnKey(absence.id) });
  }
}

/**
 * Brings a sickness or accident absence's Benefit Case, reminders and segments in line with its
 * dates and the benefit facts. Does nothing for other categories or on a pack without leave rules.
 */
export async function syncSicknessCase(ctx: CommandContext, context: LeaveContext): Promise<void> {
  const { absence } = context;
  if (!isSickness(absence.category)) return;
  let benefit = await benefitCaseOf(ctx, absence.id, { lock: true });
  const live = absence.state === 'reported' || absence.state === 'confirmed';
  const split = live ? splitOf(context, benefit) : null;

  if (split && split.benefitFrom !== null && split.benefitKind !== null) {
    if (!benefit) {
      const [created] = await ctx.tx.insert(timeOffBenefitCase).values({
        organizationId: ctx.organization.id,
        personId: absence.personId,
        relationshipId: absence.relationshipId,
        legalEntityId: absence.legalEntityId,
        absenceId: absence.id,
        benefitKind: split.benefitKind,
        state: 'to_request',
        dueFrom: split.benefitFrom,
      }).returning();
      benefit = created!;
      await recordAuditEvent(ctx, {
        action: 'time-off.benefit_case.opened',
        subject: subjectOf(benefit),
        changes: [{ table: timeOffBenefitCase, id: benefit.id, fields: [timeOffBenefitCase.state, timeOffBenefitCase.dueFrom] }],
      });
      await announceBenefitCase(ctx, benefit);
    }
    else if (benefit.dueFrom !== split.benefitFrom || benefit.state === 'not_required') {
      const [updated] = await ctx.tx.update(timeOffBenefitCase).set({
        dueFrom: split.benefitFrom,
        ...(benefit.state === 'not_required' ? { state: 'to_request' as const } : {}),
        version: benefit.version + 1,
      }).where(eq(timeOffBenefitCase.id, benefit.id)).returning();
      benefit = updated!;
      await recordAuditEvent(ctx, {
        action: 'time-off.benefit_case.redated',
        subject: subjectOf(benefit),
        changes: [{ table: timeOffBenefitCase, id: benefit.id, fields: [timeOffBenefitCase.dueFrom, timeOffBenefitCase.state] }],
      });
      await announceBenefitCase(ctx, benefit);
    }
  }
  else if (benefit && benefit.state === 'to_request') {
    // Shortened back inside the employer's days, cancelled or dismissed: no benefit to ask for.
    const [updated] = await ctx.tx.update(timeOffBenefitCase).set({ state: 'not_required', version: benefit.version + 1 })
      .where(eq(timeOffBenefitCase.id, benefit.id)).returning();
    benefit = updated!;
    await recordAuditEvent(ctx, {
      action: 'time-off.benefit_case.not_required',
      subject: subjectOf(benefit),
      changes: [{ table: timeOffBenefitCase, id: benefit.id, fields: [timeOffBenefitCase.state] }],
    });
    await announceBenefitCase(ctx, benefit);
  }

  await scheduleReminders(ctx, context, benefit);
  if (split) await retreatAbsence(ctx, context, split.stretches, REASONS.benefitFacts);
}
