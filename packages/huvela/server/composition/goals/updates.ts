/**
 * Composition registration of operation group `updates` of the `goals` area: the subject kind of
 * Goal Updates, the notification types, the handler of the slot reminder (`goals.updateSlot`), the
 * Involvement Rule `goals.handover` through which a previous manager reads the goals they may leave
 * a hand-over note on, and the Home cards `goals.mine` and `goals.team`. Run at boot by
 * `server/composition/goals.ts`, in the group order.
 */
import {
  GOALS_USE, HANDOVER_ROLES, goalKind, handoverMembers, hasSomething, mineCardData, recordedForYouType, registerUpdates, remindSlot, teamCardData,
  updateSlotWork, updatesDueType,
} from '../../areas/goals';
import { registerInvolvementRule } from '../../kernel/access';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { registerNotificationType } from '../../kernel/notifications';
import { registerWorkHandler } from '../../kernel/scheduler';

const mine = defineHomeCard({
  id: 'goals.mine',
  order: 70,
  permission: GOALS_USE,
  visible: async ctx => hasSomething(await mineCardData(ctx)),
  data: async ctx => ({ ...await mineCardData(ctx) }),
});

const team = defineHomeCard({
  id: 'goals.team',
  order: 71,
  permission: 'huvela.team.use',
  visible: async ctx => hasSomething(await teamCardData(ctx)),
  data: async ctx => ({ ...await teamCardData(ctx) }),
});

export function register(): void {
  registerUpdates();
  registerNotificationType(updatesDueType);
  registerNotificationType(recordedForYouType);
  registerWorkHandler(updateSlotWork, remindSlot);
  registerInvolvementRule({
    id: 'goals.handover',
    subjectKind: goalKind,
    roles: HANDOVER_ROLES,
    capabilities: [GOALS_USE],
    members: handoverMembers,
  });
  registerHomeCard(mine);
  registerHomeCard(team);
}
