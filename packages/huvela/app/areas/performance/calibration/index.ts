/**
 * Operation group `calibration` of the `performance` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/performance/index.ts`). Never
 * imports `server/`.
 */
import { registerRecordTab } from '../../people';
import TalentTab from './TalentTab.vue';

registerRecordTab({ id: 'performance.talent', labelKey: 'huvela.performance.nav.talent', order: 65, component: TalentTab });

export { useCalibrationCommands, useCalibrationSessions, useTalentDefinitions } from './queries';
export { default as CalibrationBoard } from './CalibrationBoard.vue';
export { default as TalentPanel } from './TalentPanel.vue';
