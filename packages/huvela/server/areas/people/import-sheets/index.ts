/**
 * Operation group `import-sheets` of the `people` area, server side: the migration of a company's
 * people into Huvela (ADR 0018), re-exported by the area's entry point.
 *
 * - Sheets registered with the `import` kernel, in dependency order after the structure's and the
 *   organisation's: `people.external_parties`, `people.persons` (civil identity, Identifiers,
 *   contact, address; by primary Identifier), `people.relationships` (current facts; by Legal
 *   Entity and Registration Number), the second pass `people.managers` and `people.unit_heads`, and
 *   `people.dependants`. Each is planned only from the area's own commands.
 * - The Opening State of an imported relationship: status from the real admission date, every other
 *   fact group from the cutover date or a "since" date the customer vouches for, each row with the
 *   Import Run as origin and no Movement; before it, the group reads `unknown`. The Registration
 *   Number is the imported one and the series continues above it. Ended relationships keep their
 *   dates, end reason, last unit and Job and predecessor.
 * - The commands the plans are made of and the undo commands a revert runs stay inside the group:
 *   they check no Host Permission, because the commit runs as the import kernel's job, which
 *   checked `huvela.import.commit` when it was asked for.
 * - `openingPlan` and `pastRetention`: the pure rules of the Opening State and of the retention
 *   warning.
 *
 * Hidden: one row to several commands; the second pass; what is written as Opening State and what
 * as a real date; the series continuation; references to records an earlier sheet of the run
 * creates; that an import bypasses Movements, approvals, documents, notifications to the person
 * and statutory events. Never exposed: a synthetic hire, facts back-dated to the admission, a
 * password or Host User column, a second way to change Timeline facts after go-live (every sheet
 * accepts `initial_load` runs only), an import of protected records.
 */
export { registerPeopleImportSheets } from './registration';
export { openingPlan, pastRetention } from './domain/opening-state';
export type { OpeningGroup, OpeningPlan, OpeningProblem } from './domain/opening-state';
