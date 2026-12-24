/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * Dependants tab's rule, the people list's worklists, the Request Types of the person's own
 * proposals, the evidence due-work handler and the demonstration purpose (usable on demo
 * Organizations only). A person proposes their own Dependants under `huvela.self.use`, whose self
 * write the access kernel registers.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { subjectKinds } from '../../../../kernel/ids';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { type RecordTabRule, registerPeopleListWorklist, registerRecordTabRule } from '../persons/ports';
import { dependantKind, designationKind } from './kinds';
import { disposalProposed, evidenceDue } from './list';
import { registerDesignationPurpose } from './ports';
import { dependantProposalType, designationProposalType } from './proposals';
import { demoPurpose } from './purposes';
import { designationEvidenceDueWork, onEvidenceDue } from './work';

/** The Dependants tab of the Person Record. */
export const DEPENDANTS_TAB = 'identity-dependants.dependants';

const dependantsTab: RecordTabRule = {
  id: DEPENDANTS_TAB,
  visible: (_ctx, viewer) => viewer.classes.includes('personal_identity'),
};

export function registerDependants(): void {
  subjectKinds.register(dependantKind, 'people');
  subjectKinds.register(designationKind, 'people');
  registerRecordTabRule(dependantsTab);
  registerPeopleListWorklist(evidenceDue);
  registerPeopleListWorklist(disposalProposed);
  registerRequestType(dependantProposalType);
  registerRequestType(designationProposalType);
  registerWorkHandler(designationEvidenceDueWork, onEvidenceDue);
  registerDesignationPurpose(demoPurpose);
}
