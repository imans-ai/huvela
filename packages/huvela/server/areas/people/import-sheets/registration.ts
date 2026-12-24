/**
 * Boot registration of operation group `import-sheets` of the `people` area: its sheets with the
 * `import` kernel, in the order a template lists them. Called from the group's composition file.
 */
import { registerSheet } from '../../../kernel/import';
import { dependantsSheet } from './dependants-sheet';
import { managersSheet, unitHeadsSheet } from './managers-sheet';
import { partiesSheet } from './parties-sheet';
import { personsSheet } from './persons-sheet';
import { relationshipsSheet } from './relationships-sheet';

/** The group's sheets: External Parties, Persons, relationships, managers, Unit Heads, Dependants. */
export const PEOPLE_SHEETS = [partiesSheet, personsSheet, relationshipsSheet, managersSheet, unitHeadsSheet, dependantsSheet] as const;

/** Registers the group's sheets. Returns the unregistration, for tests. */
export function registerPeopleImportSheets(): () => void {
  const off = PEOPLE_SHEETS.map(sheet => registerSheet(sheet));
  return () => off.forEach(unregister => unregister());
}
