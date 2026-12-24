/**
 * Operation group `catalogue` of the `learning` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/learning/index.ts`), which lists one line
 * per group.
 */
export { catalogue, item, publishItemVersion, retireItem, saveInstructor, saveItem } from './items';
export { cancelSession, changeSession, scheduleSession, sessions, sessionsITeach } from './sessions';
export { instructorKind, itemKind, learningMyRecords, learningTeach, sessionKind, teachingMembers, trainingRecordKind } from './access';
export { changeSessionInput, saveInstructorInput, saveItemInput, scheduleSessionInput } from './model';
