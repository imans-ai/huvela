/**
 * Operation group `compliance` of the `learning` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/learning/index.ts`), which lists one line
 * per group.
 */
export { certificationStatus, compliance, complianceMatrix, qualifiedFor, trainingStartCheck } from './reads';
export { registerRequirementSource, type RequirementSource } from './ports';
export { exempt, saveRequirement } from './requirements';
export { discoverTrainingReminders, sendTrainingReminder, trainingAgenda, trainingEscalation, trainingReminder, trainingReminderWork } from './deadlines';
