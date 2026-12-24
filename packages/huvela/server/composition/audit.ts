/**
 * Composition registration of the `audit` kernel module: installs the commit check that refuses
 * a command without an audit event and chains the events recorded, and says that a merge of two
 * Persons leaves its evidence as it was. Run once at boot by the composition root, in a fixed order.
 */
import { auditMergeRepoint, requireAuditEvents } from '../kernel/audit';
import { registerMergeRepoint } from '../kernel/people-port';

export function register(): void {
  requireAuditEvents();
  registerMergeRepoint(auditMergeRepoint);
}
