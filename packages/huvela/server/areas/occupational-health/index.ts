/**
 * Server entry point of the `occupational-health` area: Monitoring Protocols, Occupational Exams,
 * appointments, Referrals, exemptions and Fitness Determinations, Work Restrictions and Adaptation
 * Plans, Quota Assessments and the custody of medical records. It may import `safety`, `time-off`,
 * `people` and `org`; `safety` reads the medical clearance through a port wired in
 * `server/composition/`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './exams';
export * from './fitness';
export * from './adaptation';
export * from './quota';
export * from './custody';
export { registerOccupationalHealthMerge } from './registration';
