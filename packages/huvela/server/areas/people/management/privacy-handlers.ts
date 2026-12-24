/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, for one Legal Entity's record): the
 * appointments the Person's relationships held, and their rows of the derived projection. Who
 * appointed is a Host User id, left out of the export as `relationships/core` leaves out who asked.
 */
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { peopleRelationship } from '../relationships/core/schema';
import { peopleManagementAppointment, peopleReportingEdge } from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

async function relationshipIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** The Person's appointments (held, or covering them) and who managed their relationships over time. */
export async function exportManagement(ctx: OperationContext, personId: Id) {
  const ids = await relationshipIds(ctx, personId);
  if (ids.length === 0) return [];
  const of = ctx.organization.id;
  const appointments = await ctx.tx.select().from(peopleManagementAppointment)
    .where(and(eq(peopleManagementAppointment.organizationId, of), or(inArray(peopleManagementAppointment.relationshipId, ids), inArray(peopleManagementAppointment.coveredRelationshipId, ids))))
    .orderBy(asc(peopleManagementAppointment.fromDate));
  const lines = await ctx.tx.select().from(peopleReportingEdge)
    .where(and(eq(peopleReportingEdge.organizationId, of), inArray(peopleReportingEdge.reportRelationshipId, ids)))
    .orderBy(asc(peopleReportingEdge.validFrom));
  return [
    ...appointments.map(row => ({ kind: 'appointment', ...without(row, ['organizationId', 'appointedBy', 'endedBy']) })),
    ...lines.map(row => ({ kind: 'reporting', ...without(row, ['organizationId']) })),
  ];
}

/** Deletes the appointments held by the Person's relationships with one Legal Entity, and their projection rows. */
export async function eraseManagement(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length === 0) return;
  const of = ctx.organization.id;
  await ctx.tx.delete(peopleManagementAppointment).where(and(eq(peopleManagementAppointment.organizationId, of), inArray(peopleManagementAppointment.relationshipId, ids)));
  await ctx.tx.delete(peopleReportingEdge).where(and(eq(peopleReportingEdge.organizationId, of), inArray(peopleReportingEdge.reportRelationshipId, ids)));
}
