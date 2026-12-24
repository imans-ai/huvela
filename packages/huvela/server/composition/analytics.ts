import { prepareWorkforceComposition, readStoredComposition } from '../areas/people';
import { analyticsResultKind, captureCompositionRelease, captureWorkforceBaseline, compositionReleaseKind, compositionReleaseWork, discoverCompositionRelease, discoverWorkforceBaseline, expireAnalytics, registerCompositionReleasePort, workforceBaselineWork } from '../kernel/analytics';
import { subjectKinds } from '../kernel/ids';
import { registerHourlyWork, registerWorkHandler } from '../kernel/scheduler';

export function register(): void {
  subjectKinds.register(analyticsResultKind, 'analytics');
  subjectKinds.register(compositionReleaseKind, 'analytics');
  registerCompositionReleasePort({ read: readStoredComposition, prepare: prepareWorkforceComposition });
  registerHourlyWork(compositionReleaseWork.name, ctx => discoverCompositionRelease(ctx, undefined));
  registerWorkHandler(compositionReleaseWork, (ctx, work) => captureCompositionRelease(ctx, work.payload.period));
  registerHourlyWork(workforceBaselineWork.name, ctx => discoverWorkforceBaseline(ctx, undefined));
  registerHourlyWork('analytics.expire', ctx => expireAnalytics(ctx, undefined));
  registerWorkHandler(workforceBaselineWork, (ctx, work) => captureWorkforceBaseline(ctx, work.payload.monthEnd));
}
