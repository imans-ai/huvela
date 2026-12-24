/**
 * Composition registration of operation group `alerts` of the `insights` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { ALERT_MANAGE, alertEvaluateWork, alertFiringKind, evaluateAlert } from '../../areas/insights';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  registerCapability(ALERT_MANAGE, { owner: 'insights', self: 'none', manager: 'none' });
  subjectKinds.register(alertFiringKind, 'insights');
  registerWorkHandler(alertEvaluateWork, (ctx, work) => evaluateAlert(ctx, work.payload));
}
