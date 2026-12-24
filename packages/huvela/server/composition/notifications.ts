/**
 * Composition registration of the `notifications` kernel module: its subject kinds, the delivery
 * of external channels, the Notifications the access module's events cause (break-glass reviewers,
 * Grants), Huvela's single Host activity source, and the packs' Contact Window policies
 * (`notifications.contactWindow`, `br` and `generic`). The working-window port is answered by the
 * time-tracking area once it is wired (`registerWorkingWindowPort`); until then no schedule is
 * known. Run once at boot by the composition root.
 */
import { expectedDays } from '../areas/worktime';
import { registerPortImplementation } from '../kernel/country';
import { registerNotifications } from '../kernel/notifications';
import { registerWorkingWindowPort } from '../kernel/notifications/ports';
import { people } from '../kernel/people-port';
import { brContactWindow } from '../packs/br/notifications';
import { genericContactWindow } from '../packs/generic/notifications';

export function register(): void {
  registerNotifications();
  registerWorkingWindowPort({
    async workingWindow(ctx, { personId, day }) {
      const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: day });
      const days = await expectedDays(ctx, { relationshipIds: relationships.map(({ relationshipId }) => relationshipId), from: day, to: day });
      return days.flatMap((expected) => {
        if (expected.state !== 'known' || expected.kind === 'open') return [];
        return [{ relationshipId: expected.relationshipId, windows: expected.segments.flatMap(({ kind, from, to }) => kind === 'work' ? [{ from, to }] : []) }];
      });
    },
  });
  registerPortImplementation(brContactWindow, genericContactWindow);
}
