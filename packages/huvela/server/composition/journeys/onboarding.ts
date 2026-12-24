/**
 * Composition registration of operation group `onboarding` of the `journeys` area: its subject
 * kinds; the Journey Actions `journeys.first_day_brief`, `journeys.choose_buddy`,
 * `journeys.check_in` and `journeys.policy_acceptances`; the Request Type
 * `journeys.trial_decision`; the due work `journeys.checkInDue`, `journeys.trialReviewDue` and
 * `journeys.trialReviewEscalation`; its Notification types and the Catalog of attention topics; the
 * reactions that schedule a Trial Review (a relationship confirmed, a Movement applied, an
 * onboarding Journey opened); and the people area's answers to its two ports (the trial term of the
 * contract terms, and the `contract_change` Movement a decision drafts). Run at boot by
 * `server/composition/journeys.ts`, in the group order.
 */
import {
  attentionTopic, checkInDueWork, journeyOpened, onCheckInDue, onTrialReviewDue, onTrialReviewEscalation, onboardingActions, onboardingNotificationTypes,
  registerOnboarding, trialDecisionRequestType, trialReviewDueWork, trialReviewEscalationWork, watchTrial,
} from '../../areas/journeys';
import { registerJourneyAction, serveTrialMovements, serveTrialResults, serveTrialTerms } from '../../areas/journeys/ports';
import { RESULTS_READ, performanceResults } from '../../areas/performance';
import { type ContractTermsFact, facts, movementApplied, proposeMovement, relationshipConfirmed } from '../../areas/people';
import { registerRequestType } from '../../kernel/approvals';
import { registerCatalogKind } from '../../kernel/catalog';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { LocalDate } from '../../kernel/time';

const CONTRACT_TERMS = 'contract_terms';
/** The pack's subtype of a trial contract (the people area's term rules). */
const TRIAL_SUBTYPE = 'trial';

export function register(): void {
  registerOnboarding();
  serveTrialResults({
    async find(ctx, { relationshipId, termEnd, sequence }) {
      if (!ctx.can(RESULTS_READ)) return null;
      const rows = await performanceResults.releasedResults(ctx, { relationshipIds: [relationshipId], asOf: ctx.clock.now(), trial: { termEnd, sequence } });
      const result = rows.get(relationshipId);
      return result && !result.supersededBy ? { versionId: result.resultVersionId, reviewId: result.reviewId, contested: result.contested } : null;
    },
    async recordUse(ctx, { versionId, caseId }) {
      await performanceResults.recordUse(ctx, { resultVersionId: versionId, consumer: 'journeys', purpose: 'Trial Review recommendation', reference: { kind: 'approval_case', id: caseId } });
    },
  });
  for (const action of onboardingActions) registerJourneyAction(action);
  registerRequestType(trialDecisionRequestType);
  registerCatalogKind(attentionTopic);
  for (const type of onboardingNotificationTypes) registerNotificationType(type);
  registerWorkHandler(checkInDueWork, async (ctx, work) => onCheckInDue(ctx, work.payload.checkInId));
  registerWorkHandler(trialReviewDueWork, async (ctx, work) => onTrialReviewDue(ctx, work.payload));
  registerWorkHandler(trialReviewEscalationWork, async (ctx, work) => onTrialReviewEscalation(ctx, work.payload));
  subscribe(journeyOpened, {
    name: 'journeys.watchTrialOnOpen',
    handle: async (ctx, event) => {
      if (event.data.kind === 'onboarding') await watchTrial(ctx, { relationshipId: event.data.relationshipId });
    },
  });
  subscribe(relationshipConfirmed, {
    name: 'journeys.watchTrialOnConfirm',
    handle: async (ctx, event) => watchTrial(ctx, { relationshipId: event.data.relationshipId }),
  });
  subscribe(movementApplied, {
    name: 'journeys.watchTrialOnMovement',
    handle: async (ctx, event) => {
      if (event.data.factGroups.includes(CONTRACT_TERMS)) await watchTrial(ctx, { relationshipId: event.data.relationshipId });
    },
  });
  serveTrialTerms({
    async trialOn(ctx, input) {
      const view = await facts(ctx, { relationshipId: input.relationshipId, date: input.on, groups: [CONTRACT_TERMS] }).catch(() => null);
      const reading = view?.groups[CONTRACT_TERMS];
      if (!reading || reading.state === 'unknown') return 'unknown';
      if (reading.state === 'not_applicable') return null;
      const terms = reading.value as ContractTermsFact;
      if (terms.contractType !== 'fixed_term' || terms.contractSubtype !== TRIAL_SUBTYPE || terms.plannedEnd === null) return null;
      return { end: terms.plannedEnd, sequence: terms.extensions.length + 1 };
    },
  });
  serveTrialMovements({
    async draft(ctx, input) {
      // The new terms start the day after the term ends, for an extension as for the indefinite term.
      const effectiveDate = LocalDate.addDays(input.termEnd, 1);
      const view = await facts(ctx, { relationshipId: input.relationshipId, date: input.termEnd, groups: [CONTRACT_TERMS] });
      const reading = view.groups[CONTRACT_TERMS];
      const current = reading?.state === 'known' ? reading.value as ContractTermsFact : null;
      const kept = {
        category: current?.workerCategory ?? null,
        weeklyHours: current?.weeklyHours ?? null,
        fullTimeEquivalent: current?.fullTimeEquivalent ?? null,
        externalPartyId: current?.externalPartyId ?? null,
        supervisorPartyId: current?.supervisorPartyId ?? null,
        coordinatorRelationshipId: current?.coordinatorRelationshipId ?? null,
        serviceDescription: current?.serviceDescription ?? null,
      };
      const terms = input.outcome === 'extend'
        ? { ...kept, contractType: 'fixed_term' as const, contractSubtype: TRIAL_SUBTYPE, plannedEnd: input.extendTo }
        : { ...kept, contractType: 'indefinite' as const, contractSubtype: null, plannedEnd: null };
      const movement = await proposeMovement(ctx, {
        relationshipId: input.relationshipId,
        type: 'contract_change',
        effectiveDate,
        changes: { [CONTRACT_TERMS]: terms },
      });
      return movement.id;
    },
  });
}
