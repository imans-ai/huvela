/**
 * Reportable leaves for the obligations area: time off never builds or sends a filing.
 * `reportableLeaves(ctx, { legalEntityId, from, to })` returns, for every absence of the Legal
 * Entity that overlaps the range, the stretches the pack says may have to be reported, each with
 * its status, motive code and dataset pin, expected and actual end, and the fingerprint of what
 * would be reported. The obligations area decides inclusion, rectification or exclusion against
 * what it sent; the filing Formality's fingerprint lets time off reopen it when the facts move.
 *
 * Read under `huvela.time_off.view` with `health_occupational` (the motive tells a medical leave);
 * absences whose type the reader may not see are left out.
 */
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { readAbsences } from '../absences/access';
import { type AbsenceRow, segmentsOf } from '../absences/rows';
import { timeOffAbsence } from '../absences/schema';
import type { LeaveContext } from './core';
import { VIEW } from './kinds';
import { reportingOf } from './pack';
import type { ReportableStretch } from './ports';

/** The day before the return, when the return is recorded. */
const actualEndOf = (absence: Pick<AbsenceRow, 'actualReturnOn'>): LocalDate | null => (absence.actualReturnOn ? LocalDate.addDays(absence.actualReturnOn, -1) : null);

/** The pack's reportable stretches of one absence, or none on a pack without reporting rules. */
export async function reportableOf(ctx: OperationContext, context: Pick<LeaveContext, 'absence' | 'entity'>): Promise<readonly ReportableStretch[]> {
  const { absence } = context;
  if (absence.state === 'cancelled' || absence.state === 'dismissed' || absence.evidenceOnly) return [];
  const port = reportingOf(context.entity, absence.startsOn);
  if (!port) return [];
  const segments = await segmentsOf(ctx, [absence.id]);
  return port.reportableLeaves({
    absenceId: absence.id,
    category: absence.category,
    typeCode: absence.typeCode,
    startsOn: absence.startsOn,
    expectedEnd: absence.expectedEnd ?? absence.endsOn,
    actualEnd: actualEndOf(absence),
    stretches: segments.map(segment => ({ kind: segment.kind, startsOn: segment.startsOn, endsOn: segment.endsOn, payer: segment.treatment.payer })),
  });
}

export interface ReportableLeave {
  readonly absenceId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly stretches: readonly ReportableStretch[];
}

/** Internal producer read scoped to the exact Absence and Legal Entity named by an outbox event. */
export async function reportableLeaveForObligations(ctx: OperationContext, input: { legalEntityId: Id; absenceId: Id }): Promise<ReportableLeave | null> {
  const [absence] = await ctx.tx.select().from(timeOffAbsence).where(and(eq(timeOffAbsence.organizationId, ctx.organization.id),
    eq(timeOffAbsence.legalEntityId, input.legalEntityId), eq(timeOffAbsence.id, input.absenceId)));
  if (!absence) return null;
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const stretches = await reportableOf(ctx, { absence, entity: { id: entity.id, country: entity.country, timeZone: entity.timeZone, packData: entity.packData } });
  return { absenceId: absence.id, personId: absence.personId, relationshipId: absence.relationshipId, stretches };
}

export interface ReportableLeavesInput {
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** The reportable stretches of the absences of a Legal Entity that overlap a range. */
export const reportableLeaves = defineQuery('time-off.reportableLeaves', async (ctx, input: ReportableLeavesInput): Promise<readonly ReportableLeave[]> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const rows = await readAbsences<AbsenceRow>(ctx, {
    capability: VIEW,
    tables: timeOffAbsence,
    describe: { legalEntityId: input.legalEntityId, from, to },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(timeOffAbsence), ...select }).from(timeOffAbsence).where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.legalEntityId, input.legalEntityId),
      sql`${timeOffAbsence.state} in ('reported', 'confirmed')`,
      sql`${timeOffAbsence.startsOn} <= ${to}`,
      sql`coalesce(${timeOffAbsence.endsOn}, ${timeOffAbsence.expectedEnd}, ${to}) >= ${from}`,
      where,
    )) as unknown as Promise<AbsenceRow[]>,
  });
  const result: ReportableLeave[] = [];
  for (const row of rows) {
    if (row.accessHidden.includes('typeCode') || row.accessHidden.includes('category')) continue;
    const absence = row as unknown as AbsenceRow;
    const stretches = await reportableOf(ctx, { absence, entity: { id: entity.id, country: entity.country, timeZone: entity.timeZone, packData: entity.packData } });
    if (stretches.length > 0) result.push({ absenceId: absence.id, relationshipId: absence.relationshipId, personId: absence.personId, stretches });
  }
  return result;
});
