/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * people list's worklist of Classification Reviews due and its External Party filter, the due-work
 * handler, and the reaction that schedules the first review of a newly confirmed contractor or
 * external worker. No capability is registered under the self or reporting-line rule for
 * `huvela.classification_review.manage`: only HR Grants reach a review.
 */
import { subjectKinds } from '../../../../kernel/ids';
import { subscribe } from '../../../../kernel/outbox';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { getLegalEntity } from '../../../../kernel/structure';
import { registerPeopleListFilter, registerPeopleListWorklist } from '../../identity/persons/ports';
import { relationshipConfirmed } from '../core/events';
import { isNonEmployeeKind } from './domain/guardrails';
import { classificationReviewKind, externalPartyKind } from './kinds';
import { externalPartyFilter, reviewsDue } from './list';
import { classificationReviewDueWork, onClassificationReviewDue, watchReview } from './work';

export function registerRelationshipsExternal(): void {
  subjectKinds.register(externalPartyKind, 'people');
  subjectKinds.register(classificationReviewKind, 'people');
  registerPeopleListWorklist(reviewsDue);
  registerPeopleListFilter(externalPartyFilter);
  registerWorkHandler(classificationReviewDueWork, onClassificationReviewDue);
  subscribe(relationshipConfirmed, {
    name: 'people.firstClassificationReview',
    async handle(ctx, event) {
      if (!isNonEmployeeKind(event.data.kind)) return;
      const entity = await getLegalEntity(ctx, { id: event.data.legalEntityId });
      await watchReview(ctx, { relationshipId: event.data.relationshipId, due: event.data.startDate, timeZone: entity.timeZone });
    },
  });
}
