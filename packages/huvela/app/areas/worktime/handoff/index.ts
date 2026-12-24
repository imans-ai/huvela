/**
 * Operation group `handoff` of the `worktime` area, client side: revisions, acceptance and the CSV
 * export. Never imports `server/`.
 */
export { useAcceptHandoff, useExportHandoff, useHandoffs } from './queries';
export type { HandoffView } from './types';
