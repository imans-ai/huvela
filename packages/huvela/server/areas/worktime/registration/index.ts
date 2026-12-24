/**
 * Operation group `registration` of the `worktime` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/worktime/index.ts`), which lists one line
 * per group.
 */
export { generateStatutoryFile, inspectionExport, inspectionOptions, registerStatutorySigner } from './statutory';
export type { InspectionFile, StatutoryArtifact, StatutoryInput } from './statutory';
