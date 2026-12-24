/**
 * Operation group `relationships/positions` of the `people` area, client side (ADR 0017).
 * Re-exported by the area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contribution: the Positions section of People settings (the position-management switch, which
 *   runs the backfill).
 * - The Position picker of the Assignment step is `org`'s `PositionPicker`, rendered by the
 *   placement group's step while position management is on.
 */
import { registerPeopleSettingsSection } from '../../frames';
import PositionManagementSection from './PositionManagementSection.vue';

export const POSITION_MANAGEMENT_SECTION = 'relationships-positions.position_management';

registerPeopleSettingsSection({
  id: POSITION_MANAGEMENT_SECTION,
  labelKey: 'huvela.people.relationships_positions.settings.title',
  order: 35,
  component: PositionManagementSection,
});
