/**
 * Client entry point of the `benefits` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './enrolments';
export * from './entitlements';
export * from './providers';
export * from './continuation';
export { default as TransportDeclarationForm } from './transport/TransportDeclarationForm.vue';
export { default as BenefitOperations } from './BenefitOperations.vue';
export { default as BenefitSettings } from './plans/BenefitSettings.vue';
