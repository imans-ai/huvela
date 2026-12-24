/**
 * The retention of medical certificates: a certificate
 * file follows the retention of the absence it justifies, under the rule `time-off.certificates`,
 * not the twenty years of a medical record.
 *
 * The certificates and clinical record of one Absence are one record instance of the activity
 * `time-off.certificates` (ADR 0072): its purpose ends on the absence's last day, once that day has
 * passed; the privacy module counts the pack's period from it (the `br` pack proposes five years,
 * awaiting validation) and its disposal path deletes that absence's certificates, clinical record
 * and files, and nothing else. A later write that moves the end, reopens the end or cancels the
 * absence moves the clock. The certificate of a work accident goes with the Accident Report, so its
 * clock is not started here; a sickness corrected to an accident resumes it.
 *
 * Hidden: the instance, the day after the end on the scheduler, resuming a restricted record.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { declarations, endPurpose, resumePurpose, retentionStateOf } from '../../../kernel/privacy';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { absenceKind, todayIn } from '../absences/kinds';
import { timeOffAbsence } from '../absences/schema';
import { timeOffCertificate } from './schema';

/** The activity and retention rule of certificates (`./privacy.ts`). */
export const CERTIFICATES_ACTIVITY = 'time-off.certificates';

/** The day after an absence's last day: its certificates' purpose ends then. */
export const certificateRetentionWork = defineWorkKind('time-off.certificateRetention', z.object({ absenceId: Id.schema }));

const registered = () => declarations().some(entry => entry.declaration.activity === CERTIFICATES_ACTIVITY);

/**
 * Brings the retention of one absence's certificates in line with the absence: restricted from its
 * last day once that day has passed, active while it runs or has no end, scheduled for the day after
 * the end otherwise. A no-op for an absence without certificates. Idempotent.
 */
export async function syncCertificateRetention(ctx: CommandContext, absenceId: Id): Promise<void> {
  if (!registered()) return;
  const [absence] = await ctx.tx.select().from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, absenceId)));
  if (!absence) return;
  const [held] = await ctx.tx.select({ id: timeOffCertificate.id }).from(timeOffCertificate)
    .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.absenceId, absence.id)))
    .limit(1);
  if (!held) return;
  const record = { activity: CERTIFICATES_ACTIVITY, legalEntityId: absence.legalEntityId, personId: absence.personId, instance: { kind: absenceKind, id: absence.id } };
  const current = await retentionStateOf(ctx, record);
  if (current.state === 'disposed') return;
  const closed = absence.state === 'cancelled' || absence.state === 'dismissed';
  const end = absence.category === 'work_accident' ? null : absence.endsOn ?? (closed ? absence.startsOn : null);
  const entity = await getLegalEntity(ctx, { id: absence.legalEntityId });
  const today = todayIn(ctx, entity.timeZone);
  if (end !== null && end < today) {
    await cancel(ctx, certificateRetentionWork, { key: absence.id });
    if (current.state !== 'retained_restricted' || current.anchor !== end) await endPurpose(ctx, { ...record, anchor: end });
    return;
  }
  if (current.state === 'retained_restricted') await resumePurpose(ctx, record);
  if (end === null) {
    await cancel(ctx, certificateRetentionWork, { key: absence.id });
    return;
  }
  await schedule(ctx, certificateRetentionWork, {
    subject: { kind: absenceKind, id: absence.id },
    key: absence.id,
    due: { date: LocalDate.addDays(end, 1), timeZone: entity.timeZone },
    payload: { absenceId: absence.id },
  });
}

export async function onCertificateRetention(ctx: CommandContext, work: DueWork<{ absenceId: Id }>): Promise<void> {
  await syncCertificateRetention(ctx, work.payload.absenceId);
}
