/**
 * Composition registration of the `approvals` kernel module: its subject kinds, Notification types,
 * due-work handlers, its subscriptions to management changes (`people.management.changed.v1`) and
 * Grant changes, and the demo Request Types (usable on demo Organizations only). Run once at boot by
 * the composition root.
 */
import { registerApprovals } from '../kernel/approvals';

export function register(): void {
  registerApprovals();
}
