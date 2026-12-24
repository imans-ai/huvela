import {
  admitJourney, cancelJourneyOccurrences, closeJourneyWindow, exitTrigger, jobChangeTrigger, journeyAdmit,
  journeyClose, journeyMergeRepoint, journeyOccurrenceKind, onboardingTrigger, recordJourneyOccurrence,
  registerJourneyTrigger, retryJourneyOccurrences, returnTrigger,
} from '../../areas/climate';
import { offboardingCommunicated } from '../../areas/journeys';
import { trainingCompleted } from '../../areas/learning';
import { movementApplied, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import { absenceReturnRecorded } from '../../areas/time-off';
import { personUserLinked } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { people, registerMergeRepoint } from '../../kernel/people-port';
import { registerWorkHandler } from '../../kernel/scheduler';
import { Instant, TimeZone } from '../../kernel/time';

const trainingTrigger = {
  ...returnTrigger,
  key: 'learning.completed',
  labelKey: 'huvela.climate.journeys.triggers.training',
};

export function register(): void {
  subjectKinds.register(journeyOccurrenceKind, 'climate');
  registerMergeRepoint(journeyMergeRepoint);
  registerWorkHandler(journeyAdmit, (ctx, work) => admitJourney(ctx, work.payload.occurrenceId));
  registerWorkHandler(journeyClose, (ctx, work) => closeJourneyWindow(ctx, work.payload.windowId));
  for (const trigger of [onboardingTrigger, jobChangeTrigger, exitTrigger, returnTrigger, trainingTrigger]) registerJourneyTrigger(trigger);

  subscribe(relationshipConfirmed, { name: 'climate.onJourneyHire', async handle(ctx, { data }) {
    await recordJourneyOccurrence(ctx, { triggerKey: onboardingTrigger.key, occurrenceKey: data.relationshipId,
      personId: data.personId, relationshipId: data.relationshipId, anchorDate: data.startDate });
  } });
  subscribe(relationshipCancelled, { name: 'climate.onJourneyCancellation', handle: (ctx, { data }) => cancelJourneyOccurrences(ctx, data.relationshipId) });
  subscribe(movementApplied, { name: 'climate.onJourneyJobChange', async handle(ctx, { data }) {
    if (data.type !== 'job_change') return;
    await recordJourneyOccurrence(ctx, { triggerKey: jobChangeTrigger.key, occurrenceKey: data.movementId,
      personId: data.personId, relationshipId: data.relationshipId, anchorDate: data.effectiveDate });
  } });
  subscribe(offboardingCommunicated, { name: 'climate.onJourneyExit', async handle(ctx, { data }) {
    await recordJourneyOccurrence(ctx, { triggerKey: exitTrigger.key, occurrenceKey: data.caseId,
      personId: data.personId, relationshipId: data.relationshipId, anchorDate: data.terminationDate });
  } });
  subscribe(absenceReturnRecorded, { name: 'climate.onJourneyReturn', async handle(ctx, { data }) {
    const employment = await people(ctx).employment(ctx, { relationshipId: data.relationshipId });
    if (!employment) return;
    await recordJourneyOccurrence(ctx, { triggerKey: returnTrigger.key, occurrenceKey: data.absenceId,
      personId: employment.personId, relationshipId: data.relationshipId, anchorDate: data.returnedOn });
  } });
  subscribe(personUserLinked, { name: 'climate.onJourneyPersonLinked', handle: (ctx, { data }) => retryJourneyOccurrences(ctx, data.personId) });
  subscribe(trainingCompleted, { name: 'climate.onJourneyTraining', async handle(ctx, { data, occurredAt }) {
    const employment = await people(ctx).employment(ctx, { relationshipId: data.relationshipId });
    if (!employment) return;
    await recordJourneyOccurrence(ctx, { triggerKey: trainingTrigger.key, occurrenceKey: data.trainingRecordId,
      personId: employment.personId, relationshipId: data.relationshipId, anchorDate: Instant.inZone(occurredAt, TimeZone.utc).date });
  } });
}
