/**
 * Client entry point of the `payroll` area. Never imports `server/` (ADR 0010). One re-export line
 * per operation group (`./<group>/index.ts`), so that each group fills its own part without
 * touching this file. A group with no such part is not listed.
 */
export * from './engagements';
export * from './runs';
export * from './inputs';
export * from './findings';
export * from './handoff';
export * from './results';
export * from './statements';
export * from './late-inputs';
