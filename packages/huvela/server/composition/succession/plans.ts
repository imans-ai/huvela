/**
 * Composition registration of operation group `plans` of the `succession` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/succession.ts`, in the group order.
 */
import { criticality, exitReasons, readiness } from '../../areas/succession/plans/ports';
import { membershipClock, nominationClock, planClock, planKind, proposalKind, proposerRule, reviewClock, sendSuccessionReminder, successionReminder, successionReminderKind, successionReminderWork } from '../../areas/succession';
import { registerCapability, registerInvolvementRule } from '../../kernel/access';
import { registerCatalogKind } from '../../kernel/catalog';
import { subjectKinds } from '../../kernel/ids';
import { registerItemClock } from '../../kernel/privacy';
import { registerNotificationType } from '../../kernel/notifications';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  for (const kind of [planKind, proposalKind, successionReminderKind]) subjectKinds.register(kind, 'succession');
  for (const kind of [criticality, readiness, exitReasons]) registerCatalogKind(kind);
  for (const capability of ['huvela.succession.propose', 'huvela.succession.read', 'huvela.succession.manage', 'huvela.succession.export']) {
    registerCapability(capability, { owner: 'succession', self: 'none', manager: 'none' });
  }
  registerInvolvementRule(proposerRule);
  for (const clock of [planClock, nominationClock, membershipClock, reviewClock]) registerItemClock(clock);
  registerNotificationType(successionReminder);
  registerWorkHandler(successionReminderWork, (ctx, work) => sendSuccessionReminder(ctx, work.payload));
}
