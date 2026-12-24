/**
 * Client entry point of the `occupational-health` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './exams';
export * from './fitness';
export * from './adaptation';
export * from './quota';
export { default as HealthQueue } from './HealthQueue.vue';
export { default as HealthQueueFooter } from './HealthQueueFooter.vue';
export { default as HealthEvidenceQueue } from './HealthEvidenceQueue.vue';
