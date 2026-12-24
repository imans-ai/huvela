/**
 * Operation group `import-sheets` of the `org` area, server side: the employer structure's and the
 * organisation's import sheets (ADR 0018), re-exported by the area's entry point.
 *
 * - Sheets `structure.legal_entities` (by country and tax identifier) and
 *   `structure.establishments` (by Legal Entity and registration number), planned from the
 *   `structure` kernel module's natural-key commands; `org.cost_centres` (by code), `org.units` (by
 *   path from the root) and `org.jobs` (by code), planned from the `structure` group's own commands.
 *   A Legal Entity restriction names the entity by country and tax identifier.
 * - The commands the plans are made of and the undo commands a revert runs stay inside the group.
 * - `orgReferences(ctx, { on })` with `unitPathKey` and `codeKey`: the records by the names a file
 *   gives them, for the `people` area's relationships sheet.
 *
 * Hidden: matching by natural key, the parent of a unit by its path, the cutover date as the start
 * of what the file does not date, references to records an earlier sheet of the run creates.
 */
export { registerOrgImportSheets } from './registration';
export { codeKey, orgReferences, unitPathKey } from './references';
export type { OrgReferences } from './references';
