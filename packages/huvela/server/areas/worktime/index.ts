/**
 * Server entry point of the `worktime` area: the treatment program (ADR 0041 to ADR 0044):
 * arrangements, rosters, treatment, results, the hour bank, closing, the Time Statement and the
 * payroll hand-off. It reads punches through the `timeclock` entry point; `timeclock` never imports
 * it (lint).
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './arrangements';
export * from './rosters';
export * from './treatment';
export * from './results';
export * from './bank';
export * from './closing';
export * from './handoff';
export * from './registration';
