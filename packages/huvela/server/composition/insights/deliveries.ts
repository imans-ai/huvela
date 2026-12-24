/**
 * Composition registration of operation group `deliveries` of the `insights` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { alertNotice, definitionNotice, deliveryNotice, deliveryRunWork, pausedNotice, runDelivery, scheduleKind } from '../../areas/insights';
import { subjectKinds } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register(scheduleKind, 'insights');
  for (const notice of [alertNotice, definitionNotice, deliveryNotice, pausedNotice]) registerNotificationType(notice);
  registerWorkHandler(deliveryRunWork, (ctx, work) => runDelivery(ctx, work.payload));
}
