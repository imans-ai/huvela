/**
 * The group's due work, each a no-op when the state has moved and each with a read-time twin on the
 * leaves page (`leaveCases` computes the same conditions when read, so a stalled tick still shows
 * them):
 *
 * - `time-off.benefitRequestDue` (the log's `time_off.benefit_request_due`; the scheduler refuses an
 *   underscore): day 16 of a sickness or accident; while the Benefit Case is still `to_request` it
 *   records that the request is due.
 * - `time-off.expectedReturn` (`time_off.expected_return`): the day after the expected end; while
 *   no return is recorded it records that a return or an extension is to be recorded. It changes
 *   nothing on the absence.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type DueWork, defineWorkKind } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';
import { timeOffAbsence } from '../absences/schema';
import { absenceKind } from '../absences/kinds';
import { benefitCaseKind } from './kinds';
import { timeOffBenefitCase } from './schema';

export const benefitRequestDueWork = defineWorkKind('time-off.benefitRequestDue', z.object({ benefitCaseId: Id.schema }));
export const expectedReturnWork = defineWorkKind('time-off.expectedReturn', z.object({ absenceId: Id.schema, expectedReturn: LocalDate.schema }));

export async function onBenefitRequestDue(ctx: CommandContext, work: DueWork<{ benefitCaseId: Id }>): Promise<void> {
  const [row] = await ctx.tx.select().from(timeOffBenefitCase)
    .where(and(eq(timeOffBenefitCase.organizationId, ctx.organization.id), eq(timeOffBenefitCase.id, work.payload.benefitCaseId)));
  if (!row || row.state !== 'to_request') return;
  await recordAuditEvent(ctx, {
    action: 'time-off.benefit_case.request_due',
    subject: { kind: benefitCaseKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
  });
}

export async function onExpectedReturn(ctx: CommandContext, work: DueWork<{ absenceId: Id; expectedReturn: LocalDate }>): Promise<void> {
  const [row] = await ctx.tx.select().from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, work.payload.absenceId)));
  if (!row || row.actualReturnOn !== null || (row.state !== 'reported' && row.state !== 'confirmed')) return;
  const last = row.endsOn ?? row.expectedEnd;
  if (last === null || LocalDate.addDays(last, 1) !== work.payload.expectedReturn) return;
  await recordAuditEvent(ctx, {
    action: 'time-off.absence.return_due',
    subject: { kind: absenceKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
  });
}
