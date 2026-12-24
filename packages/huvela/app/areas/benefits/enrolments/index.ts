/**
 * Operation group `enrolments` of the `benefits` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/benefits/index.ts`). Never imports `server/`.
 */
export { useContinuationAnswer, useMyBenefits } from './mine';
export { myBenefitsSections, registerMyBenefitsSection } from './my-benefits-sections';
export { default as RequestMyEnrolmentForm } from './RequestMyEnrolmentForm.vue';
