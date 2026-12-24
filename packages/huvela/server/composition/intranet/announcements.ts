/**
 * Composition registration of operation group `announcements` of the `intranet` area: the Read
 * Confirmation's subject kinds, notification types, due work, Inbox source and capability rules;
 * both packs' `intranet.conduct`; the Home card "Needs your confirmation" (first on a phone); and
 * the people events after which a person is asked again (a late entrant) or released (a leaver or
 * a transfer out of the Audience). Run at boot by `server/composition/intranet.ts`, in the group
 * order.
 */
import { type ConfirmationCardLine, confirmationCard, onPersonChanged, registerAnnouncements } from '../../areas/intranet';
import { movementApplied, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import { registerPortImplementation } from '../../kernel/country';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { subscribe } from '../../kernel/outbox';
import { brConduct } from '../../packs/br/intranet';
import { genericConduct } from '../../packs/generic/intranet';
import { register as registerAnalytics } from './analytics';

const line = (item: ConfirmationCardLine) => ({ id: item.id, title: item.title, issuer: item.issuer, dueOn: item.dueOn, shared: item.shared, policyLinked: item.policyLinked });

export function register(): void {
  registerAnnouncements();
  registerAnalytics();
  registerPortImplementation(brConduct, genericConduct);
  registerHomeCard(defineHomeCard({
    id: 'intranet.needs-confirmation',
    order: 5,
    permission: 'huvela.intranet.view',
    visible: async ctx => (await confirmationCard(ctx, {})).total > 0,
    data: async (ctx) => {
      const card = await confirmationCard(ctx, {});
      return { items: card.items.map(line), total: card.total };
    },
  }));
  subscribe(movementApplied, {
    name: 'intranet.confirmationsAfterMovement',
    handle: async (ctx, event) => {
      await onPersonChanged(ctx, { personId: event.data.personId, effectiveDate: event.data.effectiveDate });
    },
  });
  subscribe(relationshipConfirmed, {
    name: 'intranet.confirmationsAfterHire',
    handle: async (ctx, event) => {
      await onPersonChanged(ctx, { personId: event.data.personId, effectiveDate: event.data.startDate });
    },
  });
  subscribe(relationshipCancelled, {
    name: 'intranet.confirmationsAfterCancellation',
    handle: async (ctx, event) => {
      await onPersonChanged(ctx, { personId: event.data.personId, effectiveDate: event.data.startDate });
    },
  });
}
