import { subjectKinds } from '../../../kernel/ids';
import { registerItemClock } from '../../../kernel/privacy';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { communityReconcile, reconcileCommunityMemberships } from './communities';
import { membershipClock, membershipKind, roleClock, roleKind } from './retention';

export function registerCommunityWork() {
  subjectKinds.register(membershipKind, 'intranet');
  subjectKinds.register(roleKind, 'intranet');
  registerItemClock(membershipClock);
  registerItemClock(roleClock);
  registerWorkHandler(communityReconcile, async (ctx, work) => {
    await reconcileCommunityMemberships(ctx, work.payload.personId);
  });
}
