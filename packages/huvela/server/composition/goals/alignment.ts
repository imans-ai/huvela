/**
 * Composition registration of operation group `alignment` of the `goals` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/goals.ts`, in the group order.
 */
import { linkNotice } from '../../areas/goals';
import { registerNotificationType } from '../../kernel/notifications';

export function register(): void {
  registerNotificationType(linkNotice);
}
