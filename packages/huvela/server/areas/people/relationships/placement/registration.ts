/**
 * What the group registers at boot, called from its composition file: its four fact groups (from
 * then on a hire requires them) and the people list's filters and columns. The `org.usage` answer
 * is registered by the composition file itself (`registerOrgUsage`).
 */
import { registerPeopleListColumn, registerPeopleListFilter } from '../../identity/persons/ports';
import { registerFactGroup } from '../core/ports';
import { assignmentGroup, costAllocationGroup, reportingLineGroup, workSettingGroup } from './fact-groups';
import {
  costCentreFilter, establishmentColumn, establishmentFilter, jobColumn, jobFilter, managerColumn, unitColumn, unitFilter,
} from './list';

export function registerRelationshipsPlacement(): void {
  registerFactGroup(workSettingGroup);
  registerFactGroup(assignmentGroup);
  registerFactGroup(costAllocationGroup);
  registerFactGroup(reportingLineGroup);
  registerPeopleListFilter(unitFilter);
  registerPeopleListFilter(jobFilter);
  registerPeopleListFilter(establishmentFilter);
  registerPeopleListFilter(costCentreFilter);
  registerPeopleListColumn(unitColumn);
  registerPeopleListColumn(jobColumn);
  registerPeopleListColumn(establishmentColumn);
  registerPeopleListColumn(managerColumn);
}
