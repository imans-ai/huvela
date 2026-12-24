/**
 * Server entry point of the `performance` area: review templates and Rating Scales, review cycles
 * and programmes, reviews with their forms, Conclusion and release, calibration, feedback, 1:1
 * meetings and Development Plans. It may import `competencies`, `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './templates';
export * from './cycles';
export * from './reviews';
export * from './calibration';
export * from './feedback';
export * from './meetings';
export * from './development';
export { meetingDefaults, performanceSettings } from './settings';
export { performanceSettingsInput, savePerformanceSettings } from './settings-store';
