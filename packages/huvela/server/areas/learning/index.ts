/**
 * Server entry point of the `learning` area: the learning catalogue, Training Sessions and their
 * delivery, Training Records and certificates, Certifications, holdings and Training Recognitions,
 * requirements and compliance, Learning Paths, effectiveness and mentoring (the only store of
 * Training Records and Certifications). It may import `competencies`, `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './catalogue';
export * from './delivery';
export * from './records';
export * from './certifications';
export * from './compliance';
export * from './paths';
export * from './effectiveness';
export * from './mentoring';
export { registerLearningMerge } from './registration';
export { learningWorklists } from './worklists';
