/**
 * Processing Registry declarations of operation group `engine` of the `journeys` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `journeys.journeys`: Journeys, their items and Journey Roles; class `employment`; basis the
 *   contract. The log's default is two years after the Journey ends, pending validation; until a
 *   pack lists a rule of this group's own, they are kept with the personnel record under the pack's
 *   `labour.records` rule (the longer period). The export returns the Person's Journeys with their
 *   items and the roles they held on others' Journeys, without who opened or bound them; the erase
 *   handler removes the Journeys of the Person's relationships with one Legal Entity, and the roles
 *   the Person held on that Legal Entity's Journeys. Journey Templates hold no personal data.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { journeysJourney, journeysJourneyItem, journeysJourneyRole } from './schema';

async function journeysOfPerson(ctx: OperationContext, personId: Id, legalEntityId?: Id) {
  return ctx.tx.select().from(journeysJourney)
    .where(and(
      eq(journeysJourney.organizationId, ctx.organization.id),
      eq(journeysJourney.personId, personId),
      ...(legalEntityId ? [eq(journeysJourney.legalEntityId, legalEntityId)] : []),
    ));
}

async function exportJourneys(ctx: OperationContext, personId: Id) {
  const rows = await journeysOfPerson(ctx, personId);
  const ids = rows.map(row => row.id);
  const items = ids.length === 0
    ? []
    : await ctx.tx.select().from(journeysJourneyItem).where(and(eq(journeysJourneyItem.organizationId, ctx.organization.id), inArray(journeysJourneyItem.journeyId, ids)));
  const held = await ctx.tx.select().from(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.holderPersonId, personId)));
  return {
    journeys: rows.map(row => ({
      id: row.id,
      kind: row.kind,
      state: row.state,
      referenceDates: row.referenceDates,
      openedAt: row.openedAt,
      completedAt: row.completedAt,
      cancelledAt: row.cancelledAt,
      items: items.filter(item => item.journeyId === row.id).map(item => ({
        key: item.key, title: item.title, state: item.taskState, dueOn: item.dueOn, waiverReasonClass: item.waiverReasonClass, waiverNote: item.waiverNote,
      })),
    })),
    rolesHeld: held.map(role => ({ journeyId: role.journeyId, role: role.role, boundAt: role.boundAt, endedAt: role.endedAt })),
  };
}

async function eraseJourneys(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const ids = (await journeysOfPerson(ctx, personId, scope.legalEntityId)).map(row => row.id);
  if (ids.length > 0) {
    await ctx.tx.delete(journeysJourneyItem).where(and(eq(journeysJourneyItem.organizationId, of), inArray(journeysJourneyItem.journeyId, ids)));
    await ctx.tx.delete(journeysJourneyRole).where(and(eq(journeysJourneyRole.organizationId, of), inArray(journeysJourneyRole.journeyId, ids)));
    await ctx.tx.delete(journeysJourney).where(and(eq(journeysJourney.organizationId, of), inArray(journeysJourney.id, ids)));
  }
  const ofEntity = ctx.tx.select({ id: journeysJourney.id }).from(journeysJourney)
    .where(and(eq(journeysJourney.organizationId, of), eq(journeysJourney.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, of), eq(journeysJourneyRole.holderPersonId, personId), inArray(journeysJourneyRole.journeyId, ofEntity)));
}

export const privacy = [
  {
    activity: 'journeys.journeys',
    purposeKey: 'huvela.journeys.engine.privacy.journeys',
    dataClasses: ['employment'],
    tables: [journeysJourney, journeysJourneyItem, journeysJourneyRole],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportJourneys,
    erase: eraseJourneys,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
