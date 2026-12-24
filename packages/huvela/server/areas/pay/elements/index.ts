/**
 * Operation group `elements` of the `pay` area, server side: the Pay Element catalogue and its
 * classifications per Legal Entity, and the four closed Calculation Kinds. Re-exported by the
 * area's entry point.
 *
 * - Elements: `saveElement`, `installStarterElements` (the core starter set and the pack's, whose
 *   classifications always land `proposed`), `payElements`, `payElementDetail`.
 * - Classifications: `proposeClassification` (checked by the pack against its Statutory Datasets
 *   on the version's date, the pins kept), `submitClassification` (a starter version into its
 *   Approval Case), the Request Type `pay.classification` (`classificationRequestType`), whose effect
 *   is `decideClassification`; `pendingClassifications`. Every write reports itself to the Watched
 *   Stream `pay.element_classification` (subject: the Legal Entity).
 * - Stable reads for `payroll`: `elementsForPayroll` (elements with their classification on a date
 *   and whether the pack requires one), `elementByCode`.
 * - `valueInputLine`: values one input line with one of `fixed_amount`, `rate_of_base`,
 *   `quantity_times_unit`, `table_lookup`, keeping its derivation. Never a tax, charge or net figure.
 *
 * Hidden: classification versioning by Pay Period, which pack serves and what a records-only country
 * allows, the datasets a classification is checked against, the starter sets.
 */
export {
  classificationWorklist, decideClassification, elementByCode, elementsForPayroll, elementsPortFor, installStarterElements, payElementDetail, payElements, pendingClassifications,
  proposeClassification, saveElement, submitClassification,
} from './elements';
export type { ClassificationView, PayElementDetail, PayElementView, ProposeClassificationInput, SaveElementInput } from './elements';
export { classificationRequestType, registerPayElements } from './registration';
export { classificationDecided, classificationStream, elementSaved } from './events';
export { CLASSIFICATION_REQUEST, PAYROLL_APPROVER_PROFILE, payClassificationKind, payElementKind } from './kinds';
export {
  CALCULATION_KINDS, CHANGE_CHANNELS, CLASSIFICATION_STATES, ELEMENT_KINDS, INPUT_UNITS, RECURRENCES, nameIn, valueInputLine,
} from './domain/elements';
export type {
  CalculationKind, CalculationOperands, ChangeChannel, ClassificationState, Derivation, ElementKind, InputUnit, Recurrence, ValuationResult,
} from './domain/elements';
export * as payElementsInputs from './inputs';
export { processorRubricSheet } from './import-sheet';
