/**
 * What the group registers at boot, called from its composition file: the confirmation check of the
 * relationship core, the people list's worklist "incomplete records", the record badge, and the
 * reaction to the management group's `people.managerMissing` that opens HR's Task; the Requirement
 * Exemption's subject kind and its follow-up due work.
 */
import { subjectKinds } from '../../../../kernel/ids';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { registerPeopleListWorklist, registerRecordBadges } from '../../identity/persons/ports';
import { registerManagerMissingReaction } from '../../management/ports';
import { registerConfirmationCheck } from '../../relationships/core/ports';
import { confirmationCheck } from './completeness';
import { exemptionFollowUpWork, onExemptionFollowUp, requirementExemptionKind } from './exemptions';
import { completenessBadge, incompleteRecords } from './list';
import { managerMissingTask } from './manager-missing';

export function registerRequirementsCompleteness(): void {
  registerConfirmationCheck(confirmationCheck);
  registerPeopleListWorklist(incompleteRecords);
  registerRecordBadges(completenessBadge);
  registerManagerMissingReaction(managerMissingTask);
  subjectKinds.register(requirementExemptionKind, 'people');
  registerWorkHandler(exemptionFollowUpWork, onExemptionFollowUp);
}
