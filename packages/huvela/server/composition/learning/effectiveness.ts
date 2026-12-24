import { effectivenessKinds, followupDue, inviteReaction, openDueFollowup, planFollowup, recordSuperseded, trainingCompleted } from '../../areas/learning';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerAnalytics();
  for (const kind of effectivenessKinds) subjectKinds.register(kind, 'learning');
  registerWorkHandler(followupDue, async (ctx, work) => {
    await openDueFollowup(ctx, work.payload);
  });
  subscribe(trainingCompleted, { name: 'learning.followupAfterCompletion', async handle(ctx, { data }) {
    await planFollowup(ctx, data);
    await inviteReaction(ctx, data);
  } });
  subscribe(recordSuperseded, { name: 'learning.followupAfterCorrection', async handle(ctx, { data }) {
    await planFollowup(ctx, data);
    await inviteReaction(ctx, data);
  } });
}
