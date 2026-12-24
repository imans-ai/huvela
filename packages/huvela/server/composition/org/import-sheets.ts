/**
 * Composition registration of operation group `import-sheets` of the `org` area: its import sheets
 * (Cost Centres, units, Jobs) with the `import` kernel. Run at boot by `server/composition/org.ts`,
 * in the group order.
 */
import { registerOrgImportSheets } from '../../areas/org';

export function register(): void {
  registerOrgImportSheets();
}
