import { registerJourneyAction } from '../../areas/journeys/ports';
import { assignmentKind, auditDeliveryRun, deliveryRunKind, enrolmentKind, expireLearningOffers, holdingChanged, learningJourneyActions, learningRequestPermission, learningRequestType, learningTeam, reconcileDeliveryEvidence, reconcileLearningRules, requestKind, requestThresholdKind, ruleKind, trainingCompleted } from '../../areas/learning';
import { movementApplied, movementCancelled, relationshipConfirmed } from '../../areas/people';
import { registerCapability } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { defineCommand } from '../../kernel/http';
import { cancel, registerHourlyWork, defineWorkKind, registerWorkHandler, schedule } from '../../kernel/scheduler';
import { Instant, LocalDate, LocalTime, TimeZone, today } from '../../kernel/time';
import { z } from 'zod';

const utc = TimeZone.parse('UTC');
const due = defineWorkKind('learning.reconcileRules', z.object({ on: LocalDate.schema }));
const discoverEvidence = defineCommand('learning.reconcileEvidence', async (ctx) => {
  await reconcileDeliveryEvidence(ctx);
  await auditDeliveryRun(ctx, 'learning.delivery.reconciled');
});

export function register(): void {
  for (const action of learningJourneyActions) registerJourneyAction(action);
  for (const kind of [assignmentKind, deliveryRunKind, enrolmentKind, requestKind, requestThresholdKind, ruleKind]) subjectKinds.register(kind, 'learning');
  registerCapability(learningTeam, { owner: 'learning', self: 'none', manager: 'write', release: { manager: ['development'] } });
  registerCapability(learningRequestPermission, { owner: 'learning', self: 'write', manager: 'write', release: { self: ['development'], manager: ['development'] } });
  registerRequestType(learningRequestType);
  registerHourlyWork('learning.delivery', async (ctx) => {
    await reconcileLearningRules(ctx, {});
    await expireLearningOffers(ctx, undefined);
    await discoverEvidence(ctx, undefined);
  });
  registerWorkHandler(due, async (ctx, work) => {
    await reconcileLearningRules(ctx, work.payload);
  });
  subscribe(trainingCompleted, {
    name: 'learning.fulfilFromRecord',
    async handle(ctx, { data }) {
      await reconcileDeliveryEvidence(ctx, data.relationshipId);
    },
  });
  subscribe(holdingChanged, {
    name: 'learning.fulfilFromHolding',
    async handle(ctx, { data }) {
      await reconcileDeliveryEvidence(ctx, data.relationshipId);
    },
  });
  subscribe(movementApplied, { name: 'learning.reconcileAfterMovement', async handle(ctx, { data }) {
    if (data.effectiveDate <= today(ctx.clock, utc)) await reconcileLearningRules(ctx, { on: data.effectiveDate });
    else await schedule(ctx, due, { subject: { kind: subjectKinds.parse('employment_relationship'), id: data.relationshipId }, key: `learning:${data.movementId}`,
      due: Instant.fromLocal(data.effectiveDate, LocalTime.parse('00:00'), utc), payload: { on: data.effectiveDate } });
  } });
  subscribe(movementCancelled, { name: 'learning.reconcileAfterCancellation', async handle(ctx, { data }) {
    await cancel(ctx, due, { key: `learning:${data.movementId}` });
    await reconcileLearningRules(ctx, {});
  } });
  subscribe(relationshipConfirmed, {
    name: 'learning.reconcileAfterConfirmation',
    async handle(ctx) {
      await reconcileLearningRules(ctx, {});
    },
  });
}
