/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * reconciliation's due-work handler, the opening-balance sheet, the "balance changed" notification
 * type, the nominal-workday Rule Parameter, and the people area's events it follows (a confirmed
 * relationship and an applied Movement are reconciled, which re-resolves the policy assignment;
 * reconciling is idempotent, so a handler that runs twice posts nothing twice).
 */
import { registerSheet } from '../../../kernel/import';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { subscribe } from '../../../kernel/outbox';
import { registerRuleParameter } from '../../../kernel/rules';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { today } from '../../../kernel/time';
import { movementApplied, relationshipConfirmed } from '../../people';
import { assignmentSlotKind } from './assignments';
import { lotKind, policyKind } from './kinds';
import { balanceChangedType } from './notices';
import { openingBalancesSheet } from './opening';
import { nominalWorkdayParameter } from './ports';
import { onReconcile, reconcileRelationship } from './reconcile';
import { reconcileWork } from './work';

export function registerEntitlements(): void {
  subjectKinds.register(lotKind, 'time-off');
  subjectKinds.register(policyKind, 'time-off');
  subjectKinds.register(assignmentSlotKind, 'time-off');
  registerWorkHandler(reconcileWork, onReconcile);
  registerSheet(openingBalancesSheet);
  registerNotificationType(balanceChangedType);
  registerRuleParameter(nominalWorkdayParameter);
  subscribe(relationshipConfirmed, {
    name: 'time-off.reconcileConfirmed',
    async handle(ctx, event) {
      const entity = await getLegalEntity(ctx, { id: event.data.legalEntityId });
      await reconcileRelationship(ctx, event.data.relationshipId, today(ctx.clock, entity.timeZone));
    },
  });
  subscribe(movementApplied, {
    name: 'time-off.reconcileMovement',
    async handle(ctx, event) {
      const entity = await getLegalEntity(ctx, { id: event.data.legalEntityId });
      await reconcileRelationship(ctx, event.data.relationshipId, today(ctx.clock, entity.timeZone));
    },
  });
}
