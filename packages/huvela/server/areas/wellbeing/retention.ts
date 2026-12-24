import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../kernel/audit';
import { Id } from '../../kernel/ids';
import { type WorkHandler, defineWorkKind } from '../../kernel/scheduler';
import { LocalDate } from '../../kernel/time';
import { programmeKind, wellbeingToday } from './model';
import { findProgramme } from './programmes';
import { wellbeingEnrolment } from './schema';

// Product retention for the ordinary roster, not a statutory retention period.
export const ROSTER_DAYS = 90;
export const disposalDate = (end: LocalDate) => LocalDate.addDays(end, ROSTER_DAYS);
export const rosterDisposal = defineWorkKind('wellbeing.rosterDisposal', z.object({ programmeId: Id.schema }));

export const disposeRoster: WorkHandler<{ programmeId: Id }> = async (ctx, work) => {
  const row = await findProgramme(ctx, work.payload.programmeId, true);
  if (row.kind !== 'enrolment' || wellbeingToday(ctx) < disposalDate(row.endsOn)) return;
  const erased = await ctx.tx.delete(wellbeingEnrolment)
    .where(and(eq(wellbeingEnrolment.organizationId, ctx.organization.id), eq(wellbeingEnrolment.programmeId, row.id)))
    .returning({ id: wellbeingEnrolment.id });
  if (erased.length > 0) await recordAuditEvent(ctx, { action: 'wellbeing.roster.disposed', subject: { kind: programmeKind, id: row.id } });
};
