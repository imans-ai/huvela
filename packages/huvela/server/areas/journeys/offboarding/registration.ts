/**
 * What the offboarding group registers at boot, called from its composition file: the subject kinds
 * of its records and how the derived rules reach its capabilities. Every offboarding capability
 * works only through a Grant: no self or reporting-line rule reaches a case, its exit material or a
 * Rehire Note. The worker's and the manager's own parts (a request, the Work Hand-over) are decided
 * by the group from who they are.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import {
  EXIT_INTERVIEWS_READ, OFFBOARDING_MANAGE, OFFBOARDING_UNDISCLOSED, OFFBOARDING_VIEW, REHIRE_NOTES_MANAGE, REHIRE_NOTES_READ, assessmentKind, communicationKind,
  exitConversationKind, handoverItemKind, needToKnowKind, noticeKind, offboardingCaseKind, rehireNoteKind,
} from './kinds';

export function registerOffboarding(): void {
  for (const kind of [offboardingCaseKind, noticeKind, communicationKind, assessmentKind, needToKnowKind, handoverItemKind, exitConversationKind, rehireNoteKind]) {
    subjectKinds.register(kind, 'journeys');
  }
  for (const code of [OFFBOARDING_VIEW, OFFBOARDING_MANAGE, OFFBOARDING_UNDISCLOSED, EXIT_INTERVIEWS_READ, REHIRE_NOTES_READ, REHIRE_NOTES_MANAGE]) {
    registerCapability(code, { owner: 'journeys', self: 'none', manager: 'none' });
  }
}
