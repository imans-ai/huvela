/**
 * Processing Registry declarations of operation group `appointments` of the `services` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq, gte } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { viewOf } from './lifecycle';
import { type AppointmentRow, servicesAppointment as appointments, servicesAppointmentSlotClaim, servicesAvailabilityBlock, servicesAvailabilityWindow } from './schema';
import { COPY } from './terms';
import { appointmentKind } from './store';

export const appointmentRetention = defineItemClock({
  key: 'services.appointment_retention', activity: 'services.appointments', itemKind: appointmentKind,
  triggers: [{ field: 'disposableOn', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const org = ctx.organization.id;
    const claims = servicesAppointmentSlotClaim;
    const removed = await ctx.tx.delete(claims).where(and(eq(claims.organizationId, org), eq(claims.appointmentId, item.id))).returning({ id: claims.id });
    const rows = await ctx.tx.delete(appointments).where(and(eq(appointments.organizationId, org), eq(appointments.id, item.id))).returning({ id: appointments.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'services.appointment.disposed', subject: item, changes: [
      { table: appointments, id: item.id, fields: [appointments.id] },
      ...removed.map(({ id }) => ({ table: claims, id, fields: [claims.appointmentId] })),
    ] });
  },
});

export async function trackAppointmentRetention(ctx: CommandContext, row: AppointmentRow) {
  const due = LocalDate.addYears(Instant.inZone(row.start, row.zone).date, 1);
  await trackItem(ctx, { clock: appointmentRetention, item: { kind: appointmentKind, id: row.id },
    legalEntityId: row.legalEntityId, personIds: [row.personId], fields: { disposableOn: due } });
  if (!row.retentionTracked) {
    await ctx.tx.update(appointments).set({ retentionTracked: true }).where(and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.id, row.id)));
    await recordAuditEvent(ctx, { action: 'services.appointment.retention_tracked', subject: { kind: appointmentKind, id: row.id },
      changes: [{ table: appointments, id: row.id, fields: [appointments.retentionTracked] }] });
  }
}

export const privacy = [{
  activity: 'services.appointments', purposeKey: `${COPY}.privacy`, dataClasses: ['employment', 'health_occupational'],
  tables: [appointments, servicesAppointmentSlotClaim, servicesAvailabilityBlock, servicesAvailabilityWindow],
  legalBasis: 'contract', retention: 'services.appointments',
  export: async (ctx, personId) => {
    const cutoff = Instant.startOfDay(LocalDate.addYears(Instant.inZone(ctx.clock.now(), TimeZone.utc).date, -1), TimeZone.utc);
    const rows = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.personId, personId), gte(appointments.start, cutoff)));
    return rows.map(row => viewOf(row));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
