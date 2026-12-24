/**
 * Operation group `tax` of the `pay` area, server side: Tax Profiles and Pay Declarations, typed by
 * the pack. Re-exported by the area's entry point.
 *
 * - `saveTaxProfile` (a Timeline from a day), `saveDeclaration` (one kind, one Pay Period).
 * - Stable reads (no access projection): `taxProfile`, `declarations`. Screens: `taxOf`, `myTax`.
 * - `taxRecords`: the pack's descriptions a form is drawn from. The pack port `pay.records` (in
 *   `ports.ts`) is read by the `employer` group too.
 *
 * Hidden: which pack serves, the check of a part against its description, records only.
 */
export { declarations, myTax, saveDeclaration, saveTaxProfile, taxOf, taxProfile, taxProfileTimeline, taxRecords } from './tax';
export type { DeclarationEntry, DeclarationReading, SaveDeclarationInput, TaxProfileEntry, TaxProfileReading, TaxRecordsView, TaxView } from './tax';
export { declarationKind, taxProfileKind } from './kinds';
export { registerPayTax } from './registration';
export { RECORD_KINDS, checkPart } from './domain/records';
export * as payTaxInputs from './inputs';
