/**
 * Processing Registry declarations of operation group `spaces` of the `intranet` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { intranetBoardRemoval, intranetRepresentativeAppointment, intranetRepresentativeBoard, intranetSpace, intranetSpaceLevel, intranetSpaceMembership, intranetSpaceRequest, intranetSpaceRole } from './schema';

export const privacy = [{
  activity: 'intranet.community_membership',
  purposeKey: 'huvela.intranet.communities.privacy',
  dataClasses: ['intranet_activity'],
  tables: [intranetSpaceMembership, intranetSpaceRole, intranetSpaceLevel, intranetSpaceRequest],
  legalBasis: 'legitimate_interest',
  retention: 'intranet.community_membership',
  async export(ctx, personId) {
    const memberships = await ctx.tx.select({ spaceId: intranetSpaceMembership.spaceId, state: intranetSpaceMembership.state, since: intranetSpaceMembership.since, endedAt: intranetSpaceMembership.endedAt }).from(intranetSpaceMembership)
      .where(and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.personId, personId)));
    return { memberships };
  },
  async erase(ctx, personId) {
    const org = ctx.organization.id;
    const ended = await ctx.tx.delete(intranetSpaceRole).where(and(eq(intranetSpaceRole.organizationId, org), eq(intranetSpaceRole.personId, personId))).returning({ spaceId: intranetSpaceRole.spaceId });
    await ctx.tx.delete(intranetSpaceMembership).where(and(eq(intranetSpaceMembership.organizationId, org), eq(intranetSpaceMembership.personId, personId)));
    await ctx.tx.delete(intranetSpaceLevel).where(and(eq(intranetSpaceLevel.organizationId, org), eq(intranetSpaceLevel.personId, personId)));
    await ctx.tx.delete(intranetSpaceRequest).where(and(eq(intranetSpaceRequest.organizationId, org), eq(intranetSpaceRequest.personId, personId)));
    const { communityRoles } = await import('./membership');
    for (const id of new Set(ended.map(({ spaceId }) => spaceId))) {
      const key = and(eq(intranetSpace.organizationId, org), eq(intranetSpace.id, id));
      const [row] = await ctx.tx.select().from(intranetSpace).where(key).for('update');
      if (row?.state === 'active' && !(await communityRoles(ctx, row)).some(role => role.role === 'owner')) {
        await ctx.tx.update(intranetSpace).set({ state: 'orphaned', version: row.version + 1 }).where(key);
      }
    }
  },
}, {
  activity: 'intranet.representatives_board',
  purposeKey: 'huvela.intranet.boards.privacy',
  dataClasses: ['internal_content', 'intranet_activity'],
  tables: [intranetRepresentativeBoard, intranetRepresentativeAppointment, intranetBoardRemoval],
  legalBasis: 'legal_obligation',
  retention: 'intranet.community_membership',
  async export(ctx, personId) {
    const table = intranetRepresentativeAppointment;
    return { appointments: await ctx.tx.select({ spaceId: table.spaceId, startsOn: table.startsOn, endsOn: table.endsOn }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId))) };
  },
  async erase(ctx, personId) {
    const table = intranetRepresentativeAppointment;
    await ctx.tx.delete(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
