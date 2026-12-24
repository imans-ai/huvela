/**
 * Boot registration of operation group `import-sheets` of the `org` area: its sheets with the
 * `import` kernel (Legal Entities and Establishments, Cost Centres, units, Jobs). Called from the
 * group's composition file.
 */
import { registerSheet } from '../../../kernel/import';
import { orgSheets } from './sheets';
import { structureSheets } from './structure-sheets';

/** Registers the group's sheets. Returns the unregistration, for tests. */
export function registerOrgImportSheets(): () => void {
  const off = [...structureSheets, ...orgSheets].map(sheet => registerSheet(sheet));
  return () => off.forEach(unregister => unregister());
}
