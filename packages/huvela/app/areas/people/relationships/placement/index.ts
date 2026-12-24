/**
 * Operation group `relationships/placement` of the `people` area, client side: where a relationship
 * sits. Re-exported by the area's client entry (`app/areas/people/index.ts`). Never imports
 * `server/`.
 *
 * - Contributions: the Movement-form steps of the four groups (work setting, assignment, Cost
 *   Allocation, Reporting Line), which the hire's draft form renders; the placement section of the
 *   Employment tab (each group with what holds, what is scheduled and what held); the people list's
 *   unit, Job, Establishment and Cost Centre filters and its unit, Job, Establishment and manager
 *   columns.
 * - `usePlacement(personId, on?)` for any screen that shows where someone sits, and `ManagerPicker`.
 * - The steps reuse `org`'s `UnitPicker`, `JobPicker` and `AllocationEditor` and the structure
 *   kernel's `StructurePicker`.
 */
import { registerEmploymentSection, registerMovementStep, registerPeopleFilter } from '../../frames';
import { registerPeopleColumn } from '../../identity/persons/columns';
import AssignmentStep from './AssignmentStep.vue';
import CostAllocationStep from './CostAllocationStep.vue';
import CostCentreFilter from './CostCentreFilter.vue';
import EstablishmentCell from './EstablishmentCell.vue';
import EstablishmentFilter from './EstablishmentFilter.vue';
import JobCell from './JobCell.vue';
import JobFilter from './JobFilter.vue';
import ManagerCell from './ManagerCell.vue';
import PlacementSection from './PlacementSection.vue';
import ReportingLineStep from './ReportingLineStep.vue';
import UnitCell from './UnitCell.vue';
import UnitFilter from './UnitFilter.vue';
import WorkSettingStep from './WorkSettingStep.vue';
import {
  ASSIGNMENT_STEP, COST_ALLOCATION_STEP, COST_CENTRE_FILTER, ESTABLISHMENT_COLUMN, ESTABLISHMENT_FILTER, JOB_COLUMN, JOB_FILTER, MANAGER_COLUMN, PLACEMENT_SECTION,
  REPORTING_LINE_STEP, UNIT_COLUMN, UNIT_FILTER, WORK_SETTING_STEP,
} from './types';

const KEY = 'huvela.people.relationships_placement';

registerMovementStep({ id: WORK_SETTING_STEP, labelKey: `${KEY}.groups.work_setting`, order: 30, component: WorkSettingStep });
registerMovementStep({ id: ASSIGNMENT_STEP, labelKey: `${KEY}.groups.assignment`, order: 40, component: AssignmentStep });
registerMovementStep({ id: COST_ALLOCATION_STEP, labelKey: `${KEY}.groups.cost_allocation`, order: 50, component: CostAllocationStep });
registerMovementStep({ id: REPORTING_LINE_STEP, labelKey: `${KEY}.groups.reporting_line`, order: 60, component: ReportingLineStep });
registerEmploymentSection({ id: PLACEMENT_SECTION, labelKey: `${KEY}.title`, order: 10, component: PlacementSection });
registerPeopleFilter({ id: UNIT_FILTER, labelKey: `${KEY}.list.unit_filter`, order: 30, component: UnitFilter });
registerPeopleFilter({ id: JOB_FILTER, labelKey: `${KEY}.list.job_filter`, order: 40, component: JobFilter });
registerPeopleFilter({ id: ESTABLISHMENT_FILTER, labelKey: `${KEY}.list.establishment_filter`, order: 50, component: EstablishmentFilter });
registerPeopleFilter({ id: COST_CENTRE_FILTER, labelKey: `${KEY}.list.cost_centre_filter`, order: 60, component: CostCentreFilter });
registerPeopleColumn({ id: UNIT_COLUMN, labelKey: `${KEY}.list.unit_column`, order: 30, component: UnitCell });
registerPeopleColumn({ id: JOB_COLUMN, labelKey: `${KEY}.list.job_column`, order: 40, component: JobCell });
registerPeopleColumn({ id: ESTABLISHMENT_COLUMN, labelKey: `${KEY}.list.establishment_column`, order: 50, component: EstablishmentCell });
registerPeopleColumn({ id: MANAGER_COLUMN, labelKey: `${KEY}.list.manager_column`, order: 60, component: ManagerCell });

export { default as ManagerPicker } from './ManagerPicker.vue';
export { PlacementSection };
export { useManagerCandidates, usePlacement } from './queries';
export { placementCellsOf, refLabel, sharePercent } from './types';
export type {
  AssignmentValue, CostAllocationValue, ManagerCandidate, Placement, PlacementCell, PlacementEntry, PlacementGroupView, PlacementRef, PlacementRelationship,
  ReportingLineValue, WorkArrangement, WorkSettingValue,
} from './types';
