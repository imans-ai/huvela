/**
 * Operation group `identity/dependants` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Dependants tab of the Person Record; the people list's worklists "evidence
 *   due" and "proposed for disposal"; `MyDependantsSection`, embedded on "For me › My record".
 * - `useDependants(personId)`, `useMyDependants()` and the commands; `DependantsPanel`, the list
 *   with its forms, for any screen that shows a Person's Dependants.
 */
import { registerPeopleWorklist, registerRecordTab } from '../../frames';
import DependantsTab from './DependantsTab.vue';
import MyDependantsSection from './MyDependantsSection.vue';
import { DEPENDANTS_TAB, DISPOSAL_PROPOSED, EVIDENCE_DUE } from './types';

registerRecordTab({ id: DEPENDANTS_TAB, labelKey: 'huvela.people.identity_dependants.tab', order: 50, component: DependantsTab });
registerPeopleWorklist({ id: EVIDENCE_DUE, labelKey: 'huvela.people.identity_dependants.worklists.evidence_due', order: 50 });
registerPeopleWorklist({ id: DISPOSAL_PROPOSED, labelKey: 'huvela.people.identity_dependants.worklists.disposal', order: 60 });

export { default as DependantsPanel } from './DependantsPanel.vue';
export { DependantsTab, MyDependantsSection };
export {
  useCancelDesignation, useDependants, useDesignate, useDisposeDependant, useEndDesignation, useMyDependants, useProposeDependant, useProposeDesignation,
  useSaveDependant, useWithdrawDependant, useWithdrawDesignation,
} from './queries';
export type { DependantResultPayload, DesignationPayload } from './payloads';
export { DEPENDANTS_TAB, DISPOSAL_PROPOSED as DEPENDANTS_DISPOSAL_WORKLIST, EVIDENCE_DUE as DESIGNATION_EVIDENCE_WORKLIST } from './types';
export type {
  Dependant, DependantAction, Dependants, DependantsMode, Designation, DesignationResult, DesignationWarning, PurposeOption, ScopeOption,
} from './types';
