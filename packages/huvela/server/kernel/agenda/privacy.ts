/**
 * The personal data the `agenda` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * The agenda stores no item about a person: items are computed from their owners when read. It
 * holds who answers for each obligation family (a named Person, or an external party named in
 * text), who entered or removed an Organization item and its note, and who marked an item done or
 * waived with the note or reason given. The purpose is the organisation of the personnel
 * department's deadlines; the basis is legitimate interest; the default retention is five years
 * (the code `agenda.records`, which the pack may set and an Organization may extend; pending
 * validation). Nothing here is exported per person beyond the cells and marks that name them, and
 * nothing is erased apart from the Organization's records: there is no erase handler, so nothing is
 * proposed for disposal. Not legal advice.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { agendaMark, agendaOrganizationItem, agendaResponsibility, agendaResponsibilityVersion } from './schema';

/** A Person's part in the agenda, for an access request: the cells of the matrix that name them. */
async function exportAgenda(ctx: OperationContext, personId: Id): Promise<unknown> {
  const cells = await ctx.tx.select({
    legalEntityId: agendaResponsibility.legalEntityId,
    family: agendaResponsibility.family,
    from: agendaResponsibilityVersion.validFrom,
    to: agendaResponsibilityVersion.validTo,
  })
    .from(agendaResponsibilityVersion)
    .innerJoin(agendaResponsibility, and(eq(agendaResponsibility.organizationId, agendaResponsibilityVersion.organizationId), eq(agendaResponsibility.id, agendaResponsibilityVersion.subjectId)))
    .where(and(
      eq(agendaResponsibilityVersion.organizationId, ctx.organization.id),
      sql`${agendaResponsibilityVersion.holder} @> ${JSON.stringify({ kind: 'person', personId })}::jsonb`,
    ));
  const items = await ctx.tx.select({ id: agendaOrganizationItem.id, title: agendaOrganizationItem.title, legalEntityId: agendaOrganizationItem.legalEntityId })
    .from(agendaOrganizationItem)
    .where(and(
      eq(agendaOrganizationItem.organizationId, ctx.organization.id),
      sql`${agendaOrganizationItem.responsible} @> ${JSON.stringify({ kind: 'person', personId })}::jsonb`,
    ));
  return { responsibilities: cells, organizationItems: items };
}

export const privacy = [
  {
    activity: 'agenda.records',
    purposeKey: 'huvela.agenda.privacy.records',
    dataClasses: ['directory'],
    tables: [agendaOrganizationItem, agendaResponsibilityVersion, agendaMark],
    legalBasis: 'legitimate_interest',
    retention: 'agenda.records',
    export: exportAgenda,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
