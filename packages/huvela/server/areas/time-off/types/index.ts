/**
 * Operation group `types` of the `time-off` area, server side (ADR 0032): Absence Types,
 * re-exported by the area's entry point.
 *
 * - `resolveAbsenceType(ctx, { code, legalEntityId, on })`: one type as the rest of the area uses
 *   it (attributes, effects, legal source, official code, the dataset pin).
 * - `absenceTypes(ctx, { legalEntityId, on?, includeInactive? })`: the types offered.
 * - `saveAbsenceType(ctx, input)`: an Organization type, or a pack type's manager visibility.
 *
 * Hidden: which pack answers; the visibility floor of health categories; the Catalog item behind
 * an Organization type; the Timeline of a type's attributes.
 */
export { absenceTypes, resolveAbsenceType, saveAbsenceType } from './types';
export { effectiveVisibility } from './domain/visibility';
export type { AbsenceTypesView, ResolvedAbsenceType, SaveAbsenceTypeInput, SavedAbsenceType } from './types';
export { absenceTypeKind } from './kinds';
export { registerTimeOffTypes } from './registration';
export * as typesInputs from './inputs';
