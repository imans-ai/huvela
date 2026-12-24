import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import {
  servicesAppointment, servicesArticleFeedback, servicesContactPreference, servicesDeskLevelSettings, servicesMessage,
  servicesMessageDelivery, servicesOpinionRequest, servicesRequest, servicesRequestDraft, servicesRequestEvent,
} from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'services',
  moves: [
    servicesAppointment.personId, servicesContactPreference.personId, servicesDeskLevelSettings.escalationPersonId,
    servicesOpinionRequest.askedPersonId, servicesRequest.assigneePersonId, servicesRequest.dataSubjectPersonId,
    servicesRequest.requesterPersonId, servicesRequest.subjectPersonId, servicesRequestDraft.personId,
  ],
  // Keep the feedback author, opener and stream actors as recorded.
  keeps: [
    servicesArticleFeedback.personId, servicesMessage.authorPersonId, servicesMessage.onBehalfByPersonId,
    servicesMessageDelivery.recordedByPersonId, servicesRequest.openedByPersonId, servicesRequestEvent.actorPersonId,
  ],
});

export function registerServicesMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
