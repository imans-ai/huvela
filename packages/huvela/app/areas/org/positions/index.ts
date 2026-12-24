/**
 * Operation group `positions` of the `org` area, client side (ADR 0017): the Positions screens.
 * Re-exported by the area's client entry (`app/areas/org/index.ts`). Never imports `server/`; the
 * response types in `./model` mirror the routes under `/api/huvela/ui/org/positions`.
 *
 * - Page body: `PositionsScreen` (the Positions as of a date as seat cards grouped by unit or as a
 *   table, each one's detail in a slideover, or the "position management is off" state).
 * - `PositionForm` and `PositionPicker` (the Assignment's Position, for the Movement form).
 * - Contribution: the Positions panel of the unit page (`registerUnitPanel`), with the unit's
 *   Positions and, for HR and managers, its vacancies.
 * - Reads and the switch: `usePositions`, `usePosition`, `usePositionChoices`, `useOrgSettings`,
 *   `useEnablePositions`.
 */
import { registerUnitPanel } from '../structure';
import UnitPositionsPanel from './UnitPositionsPanel.vue';

export { useEnablePositions, useOrgSettings, usePosition, usePositionChoices, usePositions } from './queries';
export { POSITION_STATES, fillPercent, groupByUnit, occupancyColor, positionChanges, stateColor, stateOutline } from './model';
export type {
  BackfillResult, Occupancy, OrgSettings, PositionChoice, PositionChoices, PositionDetail, PositionHistoryRow, PositionList, PositionRow, PositionState,
} from './model';
export { default as PositionForm } from './PositionForm.vue';
export { default as PositionPicker } from './PositionPicker.vue';
export { default as PositionsScreen } from './PositionsScreen.vue';

registerUnitPanel({ id: 'positions.positions', labelKey: 'huvela.org.positions.unit_panel.title', order: 20, component: UnitPositionsPanel });
