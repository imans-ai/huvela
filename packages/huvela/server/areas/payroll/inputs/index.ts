/**
 * Operation group `inputs` of the `payroll` area, server side: the Input Source registry
 * (`defineInputSource`, `registerInputSource`, composition only), the per-Legal-Entity Input
 * Mapping, entries, and the Input Set. Re-exported by the area's entry point.
 */
export { addEntry, removeEntry } from './entries';
export type { AddEntryInput } from './entries';
export { inputMappings, mappingOf, saveInputMapping } from './mapping';
export type { MappingView } from './mapping';
export { DEFAULT_MAPPING, defineInputSource, factTypes, inputSources, registerInputSource } from './ports';
export type { Collected, FactType, InputFactDraft, InputSource, Readiness, RunScope } from './ports';
export * as payrollInputsInputs from './inputs';
