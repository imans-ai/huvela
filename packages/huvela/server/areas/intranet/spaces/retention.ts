import { and, eq } from 'drizzle-orm';
import { defineSubjectKind } from '../../../kernel/ids';
import { defineItemClock } from '../../../kernel/privacy';
import { intranetSpaceMembership, intranetSpaceRole } from './schema';

const activity = 'intranet.community_membership';
export const membershipKind = defineSubjectKind('intranet_space_membership');
export const roleKind = defineSubjectKind('intranet_space_role');

export const membershipClock = defineItemClock({
  key: 'intranet.membership_retention', activity, itemKind: membershipKind, triggers: [{ field: 'endedOn', afterDays: 365 }],
  async dispose(ctx, { item }) {
    await ctx.tx.delete(intranetSpaceMembership).where(and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.id, item.id), eq(intranetSpaceMembership.state, 'removed')));
  },
});

export const roleClock = defineItemClock({
  key: 'intranet.space_role_retention', activity, itemKind: roleKind, triggers: [{ field: 'endedOn', afterDays: 365 }],
  async dispose(ctx, { item }) {
    await ctx.tx.delete(intranetSpaceRole).where(and(eq(intranetSpaceRole.organizationId, ctx.organization.id), eq(intranetSpaceRole.id, item.id)));
  },
});
