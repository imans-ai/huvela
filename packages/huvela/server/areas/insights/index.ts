/**
 * Server entry point of the `insights` area: Saved Views, Pinboards, Scheduled Deliveries, Alert
 * Rules and their firings, the Workforce Bridge and the capacity answer, the Official Figures page,
 * insights' Action Plans and the shared view, the cross-area Metrics, the manager lens and the
 * Executive, HR and My team boards. It imports only `people` and `org`, and nothing imports it.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './boards';
export * from './explorer';
export * from './deliveries';
export * from './alerts';
export * from './workforce';
export * from './figures';
export * from './plans';
export * from './catalogue';
