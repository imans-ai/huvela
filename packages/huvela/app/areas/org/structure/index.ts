/**
 * Operation group `structure` of the `org` area, client side: the organisation structure screens
 * (ADR 0016). Re-exported by the area's client entry (`app/areas/org/index.ts`). Never imports
 * `server/`; the response types in `./model` mirror the routes under `/api/huvela/ui/org/`.
 *
 * - Page bodies: `UnitsScreen` (the tree as of a date beside the unit's detail and history),
 *   `JobsScreen` (the catalogue beside the Job's detail and history), `CostCentresScreen`, and
 *   `JobFamiliesScreen` (with the ladder generator) and `JobLevelsScreen`.
 * - `JobFamiliesScreen` opens on the Job Matrix (`JobMatrix`, pure rules in `./matrix`): families by
 *   levels in Career Track bands, the Jobs as chips that open their detail, "Add a Job here" opening
 *   `JobForm` with the family and level filled in (its `preset`), and the comparable rank as a guide
 *   that is display only; one family at a time as a list by level on a phone.
 * - Pickers for any screen: `UnitPicker` (the tree as of a date), `JobPicker` (`function-only` for a
 *   Function), `CostCentrePicker`, and `AllocationEditor` (centres and shares adding up to 100%).
 * - Forms: `UnitForm`, `JobForm`, `CostCentreForm`.
 * - Reads: `useUnitTree`, `useUnit`, `useJobs`, `useJob`, `useJobAttributeSchemas`, `useCostCentres`,
 *   `useOrgChoices`.
 * - The unit page's panel registry: `registerUnitPanel` / `unitPanels`, so that `people` adds the
 *   unit's head and members without `org` importing it; and the unit summary registry
 *   (`registerUnitSummary`), through which `people` tells the chart's boxes who heads each unit and
 *   how many people it has.
 * - `UnitsScreen` draws the units as a chart (`GraphCanvas`) beside the unit's detail, read as of a
 *   date with `AsOfScrubber`; the unit tree list is its twin. A unit dropped on another, or "Move
 *   to…" in its menu, opens the dated move form (`UnitForm` with `mode="move"`) and never writes.
 */
export {
  useCostCentres, useJob, useJobArchitecture, useJobAttributeSchemas, useJobFamilies, useJobLevels, useJobs, useOrgChoices, useUnit, useUnitTree,
} from './queries';
export { registerUnitPanel, registerUnitSummary, unitPanels, unitSummarySources } from './panels';
export type { UnitPanel, UnitSummarySource } from './panels';
export type { UnitPerson, UnitSummary } from './graph';
export { allocationStatus, subtreeOf, treeOptions } from './model';
export { CAREER_TRACKS } from './model';
export type {
  AllocationRow, CareerTrack, CostCentreRow, JobArchitectureView, JobAttributeSchemas, JobDetail, JobFamilyRow, JobLevelRow, JobRequirements, JobRow,
  OrgChoices, TreeChange, UnitDetail, UnitHistoryRow, UnitNode, UnitTree, UpcomingChange,
} from './model';
export { default as AllocationEditor } from './AllocationEditor.vue';
export { default as CostCentreForm } from './CostCentreForm.vue';
export { default as CostCentrePicker } from './CostCentrePicker.vue';
export { default as CostCentresScreen } from './CostCentresScreen.vue';
export { default as JobFamiliesScreen } from './JobFamiliesScreen.vue';
export { default as JobForm } from './JobForm.vue';
export { default as JobLevelsScreen } from './JobLevelsScreen.vue';
export { default as JobPicker } from './JobPicker.vue';
export { default as JobsScreen } from './JobsScreen.vue';
export { default as UnitForm } from './UnitForm.vue';
export { default as UnitPicker } from './UnitPicker.vue';
export { default as UnitsScreen } from './UnitsScreen.vue';
